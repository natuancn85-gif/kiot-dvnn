/**
 * Bán offline trên máy (S19 — 12 §6, QĐ-03, QĐ-08):
 * - đánh số HDO-<mã máy>-<số> theo `deviceSeq` tăng dần (không lùi kể cả khi máy bị xóa dữ liệu: lấy max với số máy chủ đã nhận),
 * - lưu hóa đơn vào hàng đợi IndexedDB kèm bản in + số trừ tồn đệm,
 * - tự gửi khi có mạng theo thứ tự (FIFO), mất mạng giữa chừng → thử lại giãn cách (5 giây → 5 phút),
 * - máy chủ từ chối (dữ liệu hỏng) → đánh dấu Lỗi (đã vào "Hóa đơn offline lỗi" cho quản lý), không chặn hóa đơn sau.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@kiot/api-client'
import { api } from './api'
import { db, getMeta, type QueuedInvoice, setMeta } from './db'

const SEQ = 'deviceSeq'
/** Hóa đơn chưa gửi quá lâu → nhắc đỏ "Kết nối mạng để gửi hóa đơn". */
export const UNSENT_REMIND_MS = 24 * 3600_000

/** Nâng số thứ tự máy lên ít nhất `n` (số máy chủ đã nhận). */
export async function bumpSeq(n: number): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const cur = Number.parseInt((await getMeta(SEQ)) ?? '0', 10)
    if (n > cur) await setMeta(SEQ, String(n))
  })
}

/** Lấy số thứ tự kế tiếp (giao dịch ghi → 2 tab cùng lúc không trùng số). */
export async function nextSeq(): Promise<number> {
  return db.transaction('rw', db.meta, db.queue, async () => {
    const cur = Number.parseInt((await getMeta(SEQ)) ?? '0', 10)
    const last = await db.queue.orderBy('deviceSeq').last()
    const n = Math.max(cur, last?.deviceSeq ?? 0) + 1
    await setMeta(SEQ, String(n))
    return n
  })
}

/** Trả lại số vừa lấy khi hóa đơn không lưu được (chỉ khi chưa ai lấy số sau đó và hàng đợi không có số này). */
export async function releaseSeq(n: number): Promise<void> {
  await db.transaction('rw', db.meta, db.queue, async () => {
    const cur = Number.parseInt((await getMeta(SEQ)) ?? '0', 10)
    const used = await db.queue.where('deviceSeq').equals(n).count()
    if (cur === n && !used) await setMeta(SEQ, String(n - 1))
  })
}

export const offlineCode = (deviceCode: string, seq: number) =>
  `HDO-${deviceCode}-${String(seq).padStart(6, '0')}`

export async function enqueue(q: Omit<QueuedInvoice, 'status' | 'createdAt' | 'attempts'>): Promise<void> {
  await db.queue.put({ ...q, status: 'PENDING', createdAt: new Date().toISOString(), attempts: 0 })
}

interface ResultItem {
  clientUuid: string
  status: 'ACCEPTED' | 'DUPLICATE' | 'ERROR'
  invoiceId?: string
  code: string
  warnings: { code: string; message: string }[]
  error?: { code: string; message: string }
}

export interface FlushResult {
  sent: number
  failed: number
  /** Lỗi mạng / máy chủ → thử lại sau. */
  retry: boolean
  warnings: string[]
}

let flushing: Promise<FlushResult> | null = null

/** Gửi hàng đợi 1 lượt (gọi chồng nhau → dùng chung lượt đang chạy). */
export function flushQueue(batch = 20): Promise<FlushResult> {
  flushing ??= runFlush(batch).finally(() => {
    flushing = null
  })
  return flushing
}

async function runFlush(batch: number): Promise<FlushResult> {
  const out: FlushResult = { sent: 0, failed: 0, retry: false, warnings: [] }
  for (;;) {
    const items = (await db.queue.where('status').anyOf('PENDING', 'SENDING').sortBy('deviceSeq')).slice(
      0,
      batch,
    )
    if (!items.length) return out
    let res: ResultItem[]
    try {
      res = await api.post<ResultItem[]>('/api/v1/sync/offline-invoices', { items: items.map((x) => x.body) })
    } catch (e) {
      // Mất mạng / máy chủ lỗi tạm thời → giữ nguyên hàng đợi, thử lại sau.
      for (const x of items) await db.queue.update(x.id, { attempts: (x.attempts ?? 0) + 1 })
      if (
        e instanceof ApiError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.code !== 'IDEMPOTENCY_IN_PROGRESS'
      ) {
        // Lệnh bị từ chối cả lô (vd. phiên không gắn máy) — báo lỗi, không lặp vô hạn trong lượt này.
        for (const x of items) await db.queue.update(x.id, { lastError: e.message })
      }
      out.retry = true
      return out
    }
    for (const r of res) {
      const x = items.find((i) => i.id === r.clientUuid)
      if (!x) continue
      if (r.status === 'ERROR') {
        out.failed++
        await db.queue.update(x.id, {
          status: 'ERROR',
          lastError: r.error?.message ?? 'Máy chủ từ chối hóa đơn',
        })
      } else {
        out.sent++
        const warnings = r.warnings.map((w) => w.message)
        out.warnings.push(...warnings.map((w) => `${x.code}: ${w}`))
        await db.queue.update(x.id, {
          status: 'SENT',
          invoiceId: r.invoiceId,
          sentAt: new Date().toISOString(),
          warnings,
          lastError: undefined,
        })
        // Khách tạm bị gộp vào khách có sẵn (trùng SĐT) → bỏ bản tạm trên máy.
        const tmp = (x.body as { tempCustomer?: { clientUuid: string } }).tempCustomer
        if (tmp && r.warnings.some((w) => w.code === 'CUSTOMER_MERGED'))
          await db.rows.delete(`customers|${tmp.clientUuid}`)
      }
    }
    // Máy chủ không trả kết quả cho hóa đơn nào đó (không nên xảy ra) → dừng để tránh lặp.
    if (res.length < items.length) return { ...out, retry: true }
  }
}

export interface QueueState {
  /** Chưa gửi được (chờ gửi). */
  pending: number
  /** Máy chủ từ chối. */
  errors: number
  /** Hóa đơn chờ gửi lâu nhất (ISO) — để nhắc sau 24 giờ. */
  oldestPendingAt: string | null
}

export async function queueState(): Promise<QueueState> {
  const pend = await db.queue.where('status').anyOf('PENDING', 'SENDING').sortBy('createdAt')
  const errors = await db.queue.where('status').equals('ERROR').count()
  return { pending: pend.length, errors, oldestPendingAt: pend[0]?.createdAt ?? null }
}

/**
 * Tự gửi hàng đợi: khi có mạng lại, sau mỗi hóa đơn mới, và định kỳ; lỗi mạng → giãn cách 5 giây × 2ⁿ (tối đa 5 phút).
 * `onSent` gọi sau mỗi lượt có hóa đơn được nhận (để đồng bộ lại danh mục / tồn).
 */
export function useOfflineQueue(online: boolean, onSent: (r: FlushResult) => void) {
  const [state, setState] = useState<QueueState>({ pending: 0, errors: 0, oldestPendingAt: null })
  const delay = useRef(5_000)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sentCb = useRef(onSent)
  sentCb.current = onSent
  const refresh = useCallback(async () => setState(await queueState()), [])
  const kick = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const st = await queueState()
    setState(st)
    if (!online || !st.pending) return
    const r = await flushQueue()
    setState(await queueState())
    if (r.sent || r.failed) sentCb.current(r)
    if (r.retry) {
      timer.current = setTimeout(() => void kick(), delay.current)
      delay.current = Math.min(delay.current * 2, 5 * 60_000)
    } else delay.current = 5_000
  }, [online])
  useEffect(() => {
    void kick()
    const t = setInterval(() => void kick(), 60_000)
    return () => {
      clearInterval(t)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [kick])
  return { ...state, kick, refresh }
}

/**
 * Trước khi đổi chi nhánh / đổi máy (KV01): hóa đơn offline chờ gửi phải gửi xong bằng phiên hiện tại
 * (chúng thuộc máy + chi nhánh cũ). Trả số còn chờ và chi nhánh của chúng (0 = đổi được).
 */
export async function flushBeforeSwitch(): Promise<{ pending: number; branchId: string | null }> {
  let pend = await db.queue.where('status').anyOf('PENDING', 'SENDING').toArray()
  if (pend.length) {
    try {
      await flushQueue()
    } catch {
      /* lỗi mạng → còn chờ */
    }
    pend = await db.queue.where('status').anyOf('PENDING', 'SENDING').toArray()
  }
  return { pending: pend.length, branchId: pend[0]?.branchId ?? null }
}
