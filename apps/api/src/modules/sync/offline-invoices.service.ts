/**
 * Nhận hóa đơn offline từ máy bán (S19 — 12 §6, QĐ-03, QĐ-08).
 * - Chống trùng theo client_uuid (gửi lại → DUPLICATE + kết quả cũ).
 * - Ước tính giờ bán (12 §6.3): giờ máy + độ lệch đã đo; nghi sai giờ → dùng giờ nhận + cờ "nghi sai giờ máy".
 * - Số tiền máy đã tính được giữ nguyên; lệch danh mục / quyền → "cần xem" (12 §6.6) — không chặn.
 * - Hóa đơn hỏng → "Hóa đơn offline lỗi", hóa đơn sau vẫn được nhận. Lỗi hệ thống ở 1 hóa đơn (vd. tạo khách tạm lỗi)
 *   → bỏ qua hóa đơn đó (không trả kết quả → máy giữ lại, gửi lại sau), các hóa đơn khác trong lô vẫn được nhận.
 *   Cả lô đều lỗi hệ thống (mất kết nối CSDL…) → ném ra để máy gửi lại cả lô.
 * - Khách tạm: gộp theo SĐT trong chi nhánh (QĐ-09) hoặc tạo mới với id = client_uuid của máy.
 */
import { Inject, Injectable, Logger } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import type { PostResult, PostingEngine } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { CustomersService, normPhone } from '../partners'
import {
  type AuthContext,
  NotificationService,
  POSTING_ENGINE,
  type Page,
  decodeCursor,
  newId,
  pageLimit,
  toPage,
  validationExceptionFactory,
} from '../platform'
import {
  OfflineInvoiceBuilder,
  OfflineInvoiceDto,
  type ReviewReason,
  SalesAlerts,
  invoiceHandler,
} from '../sales'

/** Ngưỡng nghi sai giờ máy (12 §6.3). */
export const CLOCK_TOLERANCE_MS = 15 * 60_000
/** Đồng hồ máy bị chỉnh: giờ máy trôi khác đồng hồ đơn điệu quá ngưỡng này. */
export const CLOCK_JUMP_MS = 5 * 60_000
/** Rà bảo mật 04/12/2026: giờ bán cũ hơn mức này (máy mất mạng lâu bất thường / lùi ngày) → "cần xem", ghi giờ nhận. */
/** Lý do "cần xem" có thể là gian lận → báo ngay (CR-047). */
export const RISKY_REVIEW = new Set([
  'PRICE_EDIT_NO_PERMISSION',
  'BASE_PRICE_UNKNOWN',
  'DISCOUNT_OVER_LIMIT',
  'PRICE_BOOK_NOT_ALLOWED',
  'CASHIER_UNVERIFIED',
  'CASHIER_NOT_MEMBER',
  'NO_SHIFT',
  'DEBT_ON_MERGED_CUSTOMER',
  'SELLER_NOT_MEMBER',
  'FUND_NOT_ALLOWED',
  'SEQ_GAP',
  'DEBT_NO_PERMISSION',
  'PROMOTION_NOT_MATCHED',
  'FRACTION_QTY',
])
/** CR-058 (S6): giờ bán (máy khai) cách lúc gửi quá mức này → "cần xem" (máy mất mạng lâu bất thường hoặc lùi giờ). */
export const OFFLINE_OLD_SALE_MS = 24 * 60 * 60_000
export const OFFLINE_MAX_AGE_MS = 7 * 24 * 60 * 60_000

export interface OfflineResultItem {
  clientUuid: string
  status: 'ACCEPTED' | 'DUPLICATE' | 'ERROR'
  invoiceId?: string
  code: string
  txnTime?: string
  clockSuspect?: boolean
  warnings: { code: string; message: string }[]
  error?: { code: string; message: string }
}

export interface OfflineIssueDto {
  id: string
  kind: 'ERROR' | 'REVIEW' | 'CLOCK_SUSPECT' | 'CUSTOMER_MERGED'
  status: 'OPEN' | 'RESOLVED'
  reasons: string[]
  clientUuid: string
  invoiceId: string | null
  invoiceCode: string | null
  code: string | null
  deviceId: string
  deviceCode: string
  branchId: string
  soldAt: string | null
  txnTime: string | null
  payable: string | null
  cashierName: string | null
  payload: Record<string, unknown> | null
  createdAt: string
  resolvedAt: string | null
  resolvedByName: string | null
  note: string | null
}

interface Device {
  id: string
  code: string
  branch_id: string
  status: string
  created_at: Date
}

@Injectable()
export class OfflineInvoicesService {
  private readonly log = new Logger('OfflineInvoices')

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly builder: OfflineInvoiceBuilder,
    private readonly customers: CustomersService,
    private readonly notify: NotificationService,
    private readonly alerts: SalesAlerts,
  ) {}

  private async device(a: AuthContext): Promise<Device> {
    if (!a.deviceId)
      throw new DomainError('VALIDATION_FAILED', 'Chỉ máy bán đã đăng ký mới gửi hóa đơn offline')
    const r = await this.pool.query<Device>(
      `SELECT id, code, branch_id, status, created_at FROM devices WHERE id = $1`,
      [a.deviceId],
    )
    const d = r.rows[0]
    if (!d || d.status !== 'ACTIVE')
      throw new DomainError('UNAUTHENTICATED', 'Máy bán không hợp lệ hoặc đã bị thu hồi')
    if (a.branchId !== d.branch_id)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Máy bán thuộc chi nhánh khác')
    return d
  }

  /** Nhận lô hóa đơn theo device_seq tăng dần; trả kết quả từng hóa đơn. */
  async receive(a: AuthContext, items: unknown[]): Promise<OfflineResultItem[]> {
    const dev = await this.device(a)
    const out: OfflineResultItem[] = []
    const sorted = [...items].sort((x, y) => seqOf(x) - seqOf(y))
    let firstError: unknown = null
    for (const raw of sorted) {
      try {
        // Hóa đơn trước trong lô lỗi hệ thống (máy sẽ gửi lại) → số bị "thiếu" không phải do xóa: không báo nhảy cóc.
        out.push(await this.receiveOne(a, dev, raw, firstError === null))
      } catch (e) {
        // Lỗi hệ thống của riêng hóa đơn này (hoặc đang xử lý song song) → không trả kết quả: máy giữ lại, gửi lại
        // sau; không làm hỏng cả lô.
        firstError ??= e
        if (!(e instanceof DomainError))
          this.log.error(
            `Hóa đơn offline ${String((raw as { code?: unknown } | null)?.code ?? '?')} lỗi hệ thống`,
            e as Error,
          )
      }
    }
    if (!out.length && firstError) throw firstError
    return out
  }

  private async receiveOne(
    a: AuthContext,
    dev: Device,
    raw: unknown,
    checkGap = true,
  ): Promise<OfflineResultItem> {
    const syncedAt = new Date()
    const rawObj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const clientUuid = typeof rawObj.clientUuid === 'string' ? rawObj.clientUuid : ''
    const code = typeof rawObj.code === 'string' ? rawObj.code : ''
    try {
      // Hình dạng từng hóa đơn (không kiểm cả lô — 1 hóa đơn hỏng không chặn hóa đơn sau).
      const it = plainToInstance(OfflineInvoiceDto, rawObj)
      const errs = await validate(it, { whitelist: true, forbidNonWhitelisted: true })
      if (errs.length) throw validationExceptionFactory(errs)
      if (!it.code.startsWith(`HDO-${dev.code}-`))
        throw new DomainError('VALIDATION_FAILED', `Mã ${it.code} không đúng mã máy ${dev.code} (QĐ-08)`)

      const dup = await this.duplicate(it.clientUuid, dev.id, it.deviceSeq)
      if (dup) {
        await this.touchDevice(dev.id, it.deviceSeq, it.clockOffsetMs ?? null)
        return dup
      }

      const warnings: ReviewReason[] = []
      // Giờ bán (12 §6.3).
      const clock = await this.estimateTime(dev, it, syncedAt)
      // Rà bảo mật 04/12/2026: thu ngân máy gửi lên phải là người đang đăng nhập, hoặc người đã từng đăng nhập trên CHÍNH máy này
      // (đổi ca khi còn hóa đơn chờ gửi). Khác → không tin: xét quyền + ghi theo người đang đăng nhập, gắn "cần xem".
      const claimedCashier = it.cashierId ?? a.userId
      const cashierOk =
        claimedCashier === a.userId ||
        !!(
          await this.pool.query(`SELECT 1 FROM sessions WHERE user_id = $1 AND device_id = $2 LIMIT 1`, [
            claimedCashier,
            dev.id,
          ])
        ).rowCount
      const cashierId = cashierOk ? claimedCashier : a.userId
      // Khách tạm → khách thật (gộp theo SĐT hoặc tạo mới).
      let customerId = it.invoice.customerId ?? null
      let merged: { from: string; into: string; code: string } | null = null
      if (it.tempCustomer) {
        const t = await this.resolveTempCustomer(a, dev.branch_id, it.tempCustomer, cashierId)
        if (!customerId || customerId === it.tempCustomer.clientUuid) customerId = t.id
        if (t.merged) {
          merged = { from: it.tempCustomer.clientUuid, into: t.id, code: t.code }
          warnings.push({
            code: 'CUSTOMER_MERGED',
            message: `Khách tạm "${it.tempCustomer.name}" gộp vào khách ${t.code} (trùng SĐT)`,
          })
        }
      }

      const { doc, review } = await this.builder.build(
        a,
        it.clientUuid,
        { ...it.invoice, customerId },
        {
          cashierId,
          offline: {
            code: it.code,
            deviceSeq: it.deviceSeq,
            deviceSoldAt: it.deviceSoldAt,
            syncedAt: syncedAt.toISOString(),
            catalogTxid: it.catalogTxid ?? null,
            clockSuspect: clock.suspect,
          },
        },
      )
      // CR-058 (S5): khách tạm gộp vào khách thật theo SĐT mà hóa đơn lại GHI NỢ → nợ rơi vào khách thật chỉ bằng gõ số
      // điện thoại → báo ngay cho Chủ cửa hàng để hỏi lại khách.
      if (merged && /[1-9]/.test(doc.totals.debt) && !doc.totals.debt.startsWith('-'))
        review.push({
          code: 'DEBT_ON_MERGED_CUSTOMER',
          message: `Ghi nợ ${doc.totals.debt} đ vào khách ${merged.code} chỉ theo SĐT gõ lúc mất mạng — cần hỏi lại khách`,
        })
      // CR-054 (rà gian lận): số thứ tự hóa đơn offline của máy nhảy cóc → có hóa đơn đã bán (đã in) nhưng không gửi lên
      // (xóa trên máy / gỡ app). Máy chủ không chặn được (QĐ-03) nên báo ngay cho Chủ cửa hàng.
      const lastRow = await this.pool.query<{ s: string }>(
        `SELECT last_device_seq::text AS s FROM devices WHERE id = $1`,
        [dev.id],
      )
      const last = Number.parseInt(lastRow.rows[0]?.s ?? '0', 10)
      if (checkGap && it.deviceSeq > last + 1) {
        const from = last + 1
        const to = it.deviceSeq - 1
        review.push({
          code: 'SEQ_GAP',
          message: `Thiếu hóa đơn offline của máy ${dev.code}: số ${from === to ? from : `${from}–${to}`} chưa từng gửi lên (nghi bị xóa trên máy)`,
        })
      }
      if (!cashierOk)
        review.push({
          code: 'CASHIER_UNVERIFIED',
          message: 'Thu ngân trên hóa đơn chưa từng đăng nhập máy này — ghi theo người gửi hóa đơn',
        })
      const meta = {
        clientUuid: it.clientUuid,
        actorId: cashierId,
        branchId: dev.branch_id,
        deviceId: dev.id,
        deviceSeq: it.deviceSeq,
        source: 'offline' as const,
      }
      let r: PostResult
      let periodLocked = false
      try {
        r = await this.engine.post(invoiceHandler, doc, {
          ...meta,
          ...(clock.at ? { txnTime: clock.at } : {}),
        })
      } catch (e) {
        if (!(e instanceof DomainError) || e.code !== 'PERIOD_LOCKED' || !clock.at) throw e
        // Ngày bán đã khóa sổ → ghi vào lúc nhận + "cần xem" (không đổi số liệu kỳ đã khóa).
        periodLocked = true
        r = await this.engine.post(invoiceHandler, doc, meta)
      }
      if (periodLocked)
        review.push({
          code: 'PERIOD_LOCKED',
          message: `Ngày bán ${clock.at!.toISOString().slice(0, 10)} đã khóa sổ — hóa đơn ghi vào lúc đồng bộ`,
        })

      // CR-058 (S6 / SH2): giờ bán do máy khai. Bán từ hôm trước mới gửi → "cần xem"; hóa đơn tiền mặt của người đang dùng ca
      // mà giờ bán không rơi vào ca nào (tiền không vào ca → ca vẫn "khớp" dù thiếu tiền) → báo ngay cho Chủ cửa hàng.
      if (clock.at && syncedAt.getTime() - clock.at.getTime() > OFFLINE_OLD_SALE_MS)
        review.push({
          code: 'OLD_SALE_TIME',
          message: `Giờ bán máy khai (${clock.at.toISOString()}) cách lúc gửi hơn 24 giờ`,
        })
      if (doc.payments.some((p) => p.method === 'CASH')) {
        const sh = await this.pool.query<{ shift_id: string | null; uses: boolean }>(
          `SELECT i.shift_id,
             EXISTS (SELECT 1 FROM shifts s WHERE s.user_id = $2 AND s.branch_id = i.branch_id
                     AND s.opened_at > now() - interval '8 days') AS uses
           FROM invoices i WHERE i.id = $1`,
          [r.docId, cashierId],
        )
        if (sh.rows[0] && !sh.rows[0].shift_id && sh.rows[0].uses)
          review.push({
            code: 'NO_SHIFT',
            message:
              'Hóa đơn tiền mặt có giờ bán không nằm trong ca nào của thu ngân — tiền không tính vào ca',
          })
      }

      await withTx(this.pool, async (tx) => {
        const issue = (kind: string, reasons: string[], payload: Record<string, unknown>) =>
          tx.query(
            `INSERT INTO offline_invoice_issues(id, device_id, branch_id, client_uuid, invoice_id, kind, reasons, payload)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [newId(), dev.id, dev.branch_id, it.clientUuid, r.docId, kind, reasons, JSON.stringify(payload)],
          )
        if (review.length)
          await issue(
            'REVIEW',
            review.map((x) => x.message),
            { codes: review.map((x) => x.code) },
          )
        if (clock.suspect)
          await issue('CLOCK_SUSPECT', clock.reasons, {
            deviceSoldAt: it.deviceSoldAt,
            clockOffsetMs: it.clockOffsetMs ?? null,
            estimated: clock.estimate?.toISOString() ?? null,
            usedTime: r.txnTime,
          })
        if (merged) await issue('CUSTOMER_MERGED', [warnings[0]!.message], merged)
        // Hóa đơn này từng lỗi rồi gửi lại được → đóng lỗi cũ.
        await tx.query(
          `UPDATE offline_invoice_issues SET status = 'RESOLVED', resolved_at = now(), note = 'Gửi lại thành công'
           WHERE client_uuid = $1 AND kind = 'ERROR' AND status = 'OPEN'`,
          [it.clientUuid],
        )
      })
      await this.touchDevice(dev.id, it.deviceSeq, it.clockOffsetMs ?? null)
      // Rà bảo mật vòng 3 (CR-047): máy chủ không chặn được hóa đơn offline (QĐ-03) → lý do có thể là gian lận (sửa giá / giảm giá
      // vượt quyền, bảng giá không được dùng, thu ngân lạ) thì báo NGAY cho Chủ cửa hàng + người xử lý hóa đơn offline của chi nhánh.
      const risky = review.filter((x) => RISKY_REVIEW.has(x.code))
      if (risky.length) {
        const owners = (
          await this.pool.query<{ id: string }>(
            `SELECT id FROM users WHERE is_owner AND deleted_at IS NULL AND status = 'ACTIVE'`,
          )
        ).rows.map((x) => x.id)
        await this.notify
          .send(this.pool, {
            template: 'offline.risky',
            branchId: dev.branch_id,
            permission: 'sync.offline_issue.manage',
            userIds: owners,
            data: { code: r.code, invoiceId: r.docId, reasons: risky.map((x) => x.message) },
          })
          .catch((e: unknown) => this.log.error('Không gửi được thông báo hóa đơn offline', e as Error))
      } else await this.alerts.discount(doc.cashierId, doc, r, true)
      const all = [
        ...r.warnings.map((w) => ({ code: w.code, message: w.message })),
        ...review,
        ...warnings,
        ...(clock.suspect ? [{ code: 'CLOCK_SUSPECT', message: clock.reasons.join('; ') }] : []),
      ]
      return {
        clientUuid: it.clientUuid,
        status: 'ACCEPTED',
        invoiceId: r.docId,
        code: r.code,
        txnTime: r.txnTime,
        clockSuspect: clock.suspect,
        warnings: all,
      }
    } catch (e) {
      if (!(e instanceof DomainError)) throw e
      // Trùng đang xử lý song song → để máy gửi lại sau.
      if (e.code === 'IDEMPOTENCY_IN_PROGRESS') throw e
      if (e.code === 'IDEMPOTENCY_KEY_REUSED' && clientUuid) {
        const dup = await this.duplicate(clientUuid, dev.id, seqOf(raw))
        if (dup) return dup
      }
      await this.recordError(dev, clientUuid, rawObj, e)
      const sq = seqOf(raw)
      if (sq > 0 && sq < Number.MAX_SAFE_INTEGER) await this.touchDevice(dev.id, sq, null)
      return {
        clientUuid,
        status: 'ERROR',
        code,
        warnings: [],
        error: { code: e.code, message: e.message },
      }
    }
  }

  /** Đã nhận rồi (theo client_uuid; hoặc cùng máy + số thứ tự) → DUPLICATE. */
  private async duplicate(clientUuid: string, deviceId: string, deviceSeq: number) {
    if (!/^[0-9a-f-]{36}$/i.test(clientUuid)) return null
    const r = await this.pool.query<{
      id: string
      code: string
      txn_time: Date
      clock_suspect: boolean
      client_uuid: string | null
    }>(
      `SELECT id, code, txn_time, clock_suspect, client_uuid FROM invoices
       WHERE client_uuid = $1 OR (device_id = $2 AND device_seq = $3 AND doc_type = 'HDO')
       ORDER BY (client_uuid = $1) DESC LIMIT 1`,
      [clientUuid, deviceId, Number.isInteger(deviceSeq) ? deviceSeq : -1],
    )
    const x = r.rows[0]
    if (!x) return null
    if (x.client_uuid !== clientUuid)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Số thứ tự máy đã dùng cho hóa đơn ${x.code} — trùng số hóa đơn offline`,
      )
    return {
      clientUuid,
      status: 'DUPLICATE' as const,
      invoiceId: x.id,
      code: x.code,
      txnTime: x.txn_time.toISOString(),
      clockSuspect: x.clock_suspect,
      warnings: [],
    }
  }

  /**
   * Giờ bán ước tính = giờ máy lúc bán + độ lệch đồng hồ đo lần gần nhất (12 §6.3). Nghi sai giờ khi:
   * chưa đo độ lệch, máy lệch > 15 phút, đồng hồ máy bị chỉnh (lệch đồng hồ đơn điệu), giờ ở tương lai,
   * hoặc sớm hơn hóa đơn offline trước đó của cùng máy → dùng giờ nhận.
   */
  private async estimateTime(dev: Device, it: OfflineInvoiceDto, now: Date) {
    const deviceId = dev.id
    const reasons: string[] = []
    const sold = new Date(it.deviceSoldAt).getTime()
    const offset = it.clockOffsetMs ?? null
    if (offset === null) reasons.push('Máy chưa đo được giờ máy chủ')
    else if (Math.abs(offset) > CLOCK_TOLERANCE_MS)
      reasons.push(`Giờ máy lệch ${Math.trunc(offset / 60_000)} phút so với máy chủ`)
    if (it.clockSampledAt && it.monotonicElapsedMs !== null && it.monotonicElapsedMs !== undefined) {
      const wall = sold - new Date(it.clockSampledAt).getTime()
      if (Math.abs(wall - it.monotonicElapsedMs) > CLOCK_JUMP_MS)
        reasons.push('Giờ máy bị chỉnh trong lúc mất mạng')
    }
    const estimate = offset === null ? null : new Date(sold + offset)
    if (estimate && estimate.getTime() > now.getTime() + 60_000) reasons.push('Giờ bán ở tương lai')
    if (estimate && estimate.getTime() < dev.created_at.getTime() - 60_000)
      reasons.push('Giờ bán trước lúc máy được đăng ký')
    if (estimate && estimate.getTime() < now.getTime() - OFFLINE_MAX_AGE_MS)
      reasons.push('Giờ bán cũ hơn 7 ngày')
    if (estimate && !reasons.length) {
      const prev = await this.pool.query<{ txn_time: Date }>(
        `SELECT txn_time FROM invoices WHERE device_id = $1 AND doc_type = 'HDO' AND device_seq < $2 AND NOT clock_suspect
         ORDER BY device_seq DESC LIMIT 1`,
        [deviceId, it.deviceSeq],
      )
      const p = prev.rows[0]?.txn_time
      if (p && estimate.getTime() < p.getTime() - 60_000)
        reasons.push('Giờ bán sớm hơn hóa đơn trước đó của cùng máy')
    }
    if (reasons.length) return { suspect: true, at: null, estimate, reasons }
    // Lệch nhỏ về tương lai (< 1 phút) → lấy giờ nhận.
    const at = estimate!.getTime() > now.getTime() ? now : estimate!
    return { suspect: false, at, estimate, reasons }
  }

  private async resolveTempCustomer(
    a: AuthContext,
    branchId: string,
    t: { clientUuid: string; name: string; phone?: string | null },
    cashierId: string,
  ): Promise<{ id: string; code: string; merged: boolean }> {
    const byId = await this.pool.query<{ id: string; code: string }>(
      `SELECT id, code FROM customers WHERE id = $1 AND branch_id = $2`,
      [t.clientUuid, branchId],
    )
    if (byId.rows[0]) return { ...byId.rows[0], merged: false }
    const phone = normPhone(t.phone)
    if (phone) {
      const byPhone = await this.pool.query<{ id: string; code: string }>(
        `SELECT id, code FROM customers WHERE branch_id = $1 AND phone = $2 AND deleted_at IS NULL LIMIT 1`,
        [branchId, phone],
      )
      if (byPhone.rows[0]) return { ...byPhone.rows[0], merged: true }
    }
    return withTx(this.pool, async (tx) => {
      const id = await this.customers.create(
        tx,
        { ...a, userId: cashierId, branchId },
        branchId,
        { name: t.name, phone: phone ?? undefined, note: 'Khách tạo trên máy bán lúc mất mạng' },
        { id: t.clientUuid },
      )
      const c = await tx.query<{ code: string }>(`SELECT code FROM customers WHERE id = $1`, [id])
      return { id, code: c.rows[0]!.code, merged: false }
    })
  }

  private async recordError(dev: Device, clientUuid: string, raw: Record<string, unknown>, e: DomainError) {
    // client_uuid hỏng → vẫn ghi lỗi với id ngẫu nhiên để quản lý thấy.
    const cu = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientUuid)
      ? clientUuid
      : newId()
    const reason = `${e.code}: ${e.message}`
    await withTx(this.pool, async (tx) => {
      const upd = await tx.query(
        `UPDATE offline_invoice_issues SET reasons = $2, payload = $3
         WHERE client_uuid = $1 AND kind = 'ERROR' AND status = 'OPEN'`,
        [cu, [reason], JSON.stringify({ item: raw, details: e.details ?? null })],
      )
      if (!upd.rowCount)
        await tx.query(
          `INSERT INTO offline_invoice_issues(id, device_id, branch_id, client_uuid, kind, reasons, payload)
           VALUES ($1,$2,$3,$4,'ERROR',$5,$6)`,
          [
            newId(),
            dev.id,
            dev.branch_id,
            cu,
            [reason],
            JSON.stringify({ item: raw, details: e.details ?? null }),
          ],
        )
    })
  }

  private async touchDevice(deviceId: string, seq: number, offset: number | null) {
    await this.pool.query(
      `UPDATE devices SET last_device_seq = GREATEST(last_device_seq, $2), last_seen_at = now(),
         last_clock_offset_ms = COALESCE($3, last_clock_offset_ms) WHERE id = $1`,
      [deviceId, seq, offset],
    )
  }

  // ───────────── Danh sách "Hóa đơn offline lỗi / cần xem / nghi sai giờ" ─────────────

  async listIssues(
    a: AuthContext,
    q: { kind?: string; status?: string; cursor?: string; limit?: number },
  ): Promise<Page<OfflineIssueDto>> {
    const limit = pageLimit(q.limit)
    const cur = q.cursor ? decodeCursor<{ t: string; id: string }>(q.cursor) : null
    const r = await this.pool.query(
      `SELECT x.id, x.kind, x.status, x.reasons, x.client_uuid, x.invoice_id, i.code AS invoice_code,
              x.payload->'item'->>'code' AS item_code, x.device_id, d.code AS device_code, x.branch_id,
              COALESCE(i.device_sold_at::text, x.payload->'item'->>'deviceSoldAt') AS sold_at, i.txn_time,
              COALESCE(i.total::text, x.payload->'item'->'invoice'->'computed'->>'payable') AS payable,
              u.display_name AS cashier_name, x.payload, x.created_at, x.resolved_at, ru.display_name AS resolved_by_name, x.note
       FROM offline_invoice_issues x
       JOIN devices d ON d.id = x.device_id
       LEFT JOIN invoices i ON i.id = x.invoice_id
       LEFT JOIN users u ON u.id = i.cashier_id
       LEFT JOIN users ru ON ru.id = x.resolved_by
       WHERE x.branch_id = $1 AND ($2::text IS NULL OR x.kind = $2) AND ($3::text IS NULL OR x.status = $3)
         AND ($4::timestamptz IS NULL OR (x.created_at, x.id) < ($4, $5::uuid))
       ORDER BY x.created_at DESC, x.id DESC LIMIT $6`,
      [a.branchId, q.kind ?? null, q.status ?? null, cur?.t ?? null, cur?.id ?? null, limit + 1],
    )
    const map = (x: (typeof r.rows)[number]): OfflineIssueDto => ({
      id: x.id,
      kind: x.kind,
      status: x.status,
      reasons: x.reasons,
      clientUuid: x.client_uuid,
      invoiceId: x.invoice_id,
      invoiceCode: x.invoice_code,
      code: x.invoice_code ?? x.item_code,
      deviceId: x.device_id,
      deviceCode: x.device_code,
      branchId: x.branch_id,
      soldAt: x.sold_at ? new Date(x.sold_at).toISOString() : null,
      txnTime: x.txn_time ? (x.txn_time as Date).toISOString() : null,
      payable: x.payable,
      cashierName: x.cashier_name,
      payload: x.payload,
      createdAt: (x.created_at as Date).toISOString(),
      resolvedAt: x.resolved_at ? (x.resolved_at as Date).toISOString() : null,
      resolvedByName: x.resolved_by_name,
      note: x.note,
    })
    return toPage(r.rows, limit, map, (x) => ({ t: (x.created_at as Date).toISOString(), id: x.id }))
  }

  async resolveIssue(a: AuthContext, id: string, note: string) {
    const r = await this.pool.query(
      `UPDATE offline_invoice_issues SET status = 'RESOLVED', resolved_by = $3, resolved_at = now(), note = $4
       WHERE id = $1 AND branch_id = $2 AND status = 'OPEN'`,
      [id, a.branchId, a.userId, note],
    )
    if (!r.rowCount) {
      const x = await this.pool.query(`SELECT status, branch_id FROM offline_invoice_issues WHERE id = $1`, [
        id,
      ])
      if (!x.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy')
      if (x.rows[0].branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Thuộc chi nhánh khác')
      throw new DomainError('DOC_STATUS_INVALID', 'Đã xử lý rồi')
    }
    return { id, status: 'RESOLVED' }
  }
}

const seqOf = (x: unknown): number => {
  const v = (x as { deviceSeq?: unknown } | null)?.deviceSeq
  return typeof v === 'number' && Number.isInteger(v) ? v : Number.MAX_SAFE_INTEGER
}
