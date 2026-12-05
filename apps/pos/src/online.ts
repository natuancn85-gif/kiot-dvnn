/**
 * Trạng thái mạng: navigator.onLine + hỏi /health mỗi 15 giây (mạng có nhưng máy chủ không tới được = Offline).
 * TM1 (máy chủ đặt ở cửa hàng, hay bị tắt): phân biệt "Mất mạng" (máy bán không có mạng) với "Không tới được máy chủ"
 * (máy chủ tắt / mất điện / modem cửa hàng chính tắt), nhớ mốc bắt đầu mất kết nối qua cả lần tải lại trang, và đọc
 * kết quả kiểm giờ máy chủ (`/health` → `clock`).
 */
import { useEffect, useState } from 'react'

export type NetReason = 'NO_NETWORK' | 'SERVER_DOWN'
export interface ServerClock {
  ok: boolean | null
  offsetMs: number | null
}
export interface NetStatus {
  online: boolean
  reason: NetReason | null
  /** Mốc bắt đầu mất kết nối (ms) — null khi đang có kết nối. */
  since: number | null
  /** Kết quả kiểm giờ máy chủ lần gần nhất (null = máy chủ chưa báo). */
  serverClock: ServerClock | null
}

const SINCE_KEY = 'kiot.pos.offlineSince'

/** Mốc mất kết nối mới: giữ mốc cũ khi vẫn mất, xóa khi có lại. */
export function nextSince(prev: number | null, online: boolean, now: number): number | null {
  if (online) return null
  return prev ?? now
}

/** Chia lấy phần nguyên (số ≥ 0 — thời gian, không phải tiền). */
const idiv = (a: number, b: number) => (a - (a % b)) / b

/** "25 phút", "2 giờ 5 phút", "3 ngày 4 giờ" (dưới 1 phút → "vừa xong"). */
export function durationText(ms: number): string {
  const m = idiv(Math.max(0, ms), 60_000)
  if (m < 1) return 'vừa xong'
  if (m < 60) return `${m} phút`
  const h = idiv(m, 60)
  if (h < 24) return m % 60 ? `${h} giờ ${m % 60} phút` : `${h} giờ`
  const d = idiv(h, 24)
  return h % 24 ? `${d} ngày ${h % 24} giờ` : `${d} ngày`
}

/** Chữ trên thanh trạng thái máy bán. */
export function netLabel(s: Pick<NetStatus, 'online' | 'reason'>): string {
  if (s.online) return 'Có mạng'
  return s.reason === 'SERVER_DOWN' ? 'Không tới được máy chủ' : 'Mất mạng'
}

/** Thời gian đã mất kết nối (hiện cạnh trạng thái); null khi đang có kết nối / chưa biết mốc. */
export function netSinceText(s: Pick<NetStatus, 'online' | 'since'>, now: number): string | null {
  if (s.online || s.since === null) return null
  return durationText(Math.max(0, now - s.since))
}

/** Giờ máy chủ sai (máy chủ tự kiểm với Internet) → câu cảnh báo; null = không có gì để báo. */
export function serverClockWarning(c: ServerClock | null): string | null {
  if (!c || c.ok !== false || c.offsetMs === null) return null
  const mins = idiv(Math.abs(c.offsetMs) + 30_000, 60_000)
  return `Giờ máy chủ đang ${c.offsetMs > 0 ? 'chậm' : 'nhanh'} ${durationText(mins * 60_000)} — báo quản lý chỉnh lại giờ máy chủ (hóa đơn sẽ ghi sai giờ)`
}

const readSince = (): number | null => {
  try {
    const v = localStorage.getItem(SINCE_KEY)
    const n = v ? Number.parseInt(v, 10) : Number.NaN
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}
const writeSince = (v: number | null) => {
  try {
    if (v === null) localStorage.removeItem(SINCE_KEY)
    else localStorage.setItem(SINCE_KEY, String(v))
  } catch {
    /* hết chỗ / chế độ riêng tư — bỏ qua */
  }
}

export function useNetStatus(intervalMs = 15_000): NetStatus {
  const [st, setSt] = useState<NetStatus>(() => {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine
    return {
      online,
      reason: online ? null : 'NO_NETWORK',
      since: online ? null : readSince(),
      serverClock: null,
    }
  })
  useEffect(() => {
    let stop = false
    const set = (online: boolean, reason: NetReason | null, serverClock?: ServerClock | null) => {
      if (stop) return
      setSt((p) => {
        const since = nextSince(online ? null : (p.since ?? readSince()), online, Date.now())
        writeSince(since)
        return { online, reason, since, serverClock: serverClock === undefined ? p.serverClock : serverClock }
      })
    }
    const ping = async () => {
      if (!navigator.onLine) return set(false, 'NO_NETWORK')
      try {
        const r = await fetch('/health', { cache: 'no-store' })
        let clock: ServerClock | null | undefined
        try {
          const j = (await r.json()) as { clock?: ServerClock }
          clock = j.clock ?? null
        } catch {
          clock = undefined
        }
        set(r.ok, r.ok ? null : 'SERVER_DOWN', clock)
      } catch {
        set(false, 'SERVER_DOWN')
      }
    }
    const on = () => void ping()
    const off = () => set(false, 'NO_NETWORK')
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    void ping()
    const t = setInterval(ping, intervalMs)
    return () => {
      stop = true
      clearInterval(t)
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [intervalMs])
  return st
}

export function useOnline(intervalMs = 15_000): boolean {
  return useNetStatus(intervalMs).online
}
