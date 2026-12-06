/**
 * Nhà cung cấp dịch vụ do module khác cài (hợp đồng mục 4.4). Bộ ghi sổ chỉ biết giao diện.
 * Có sẵn: bản đọc CSDL cho mã chứng từ + khóa sổ (dùng được ngay), và bản giả cho test.
 */
import { randomBytes } from 'node:crypto'
import { CODE_SEQUENCES, DomainError, formatCode } from '@kiot/contracts'
import { businessDate } from '@kiot/domain-core'
import type { DocSource } from '@kiot/contracts'
import type { SavedDocRef, Tx } from './types'

export interface PeriodLockProvider {
  /** Ném DomainError('PERIOD_LOCKED') nếu txnTime thuộc kỳ đã khóa sổ của chi nhánh. */
  assertOpen(tx: Tx, branchId: string, txnTime: Date): Promise<void>
}
export interface CancelPolicyProvider {
  /** Ném DomainError('CANCEL_NOT_ALLOWED_AGE' | 'PERMISSION_DENIED') nếu người này không được hủy. */
  check(tx: Tx, actorId: string, doc: SavedDocRef, at: Date, info?: CancelInfo): Promise<void>
}
/** CR-054: hủy hay sửa (sửa = hủy + tạo mới) + lý do — để bên cài đặt ghi / báo (vd. báo Chủ cửa hàng). */
export interface CancelInfo {
  action: 'CANCEL' | 'REPLACE'
  reason?: string | null
}
export interface CodeProvider {
  next(tx: Tx, docType: string, branchId: string): Promise<string>
}
export interface AuditEntry {
  userId: string
  branchId: string
  deviceId?: string
  module: string
  action: 'POST' | 'CANCEL' | 'REPLACE' | 'TIME_CHANGE'
  entityType: string
  entityId: string
  entityCode: string
  before?: unknown
  after?: unknown
}
export interface AuditSink {
  write(tx: Tx, entry: AuditEntry): Promise<void>
}
export interface FundResolver {
  cashFund(tx: Tx, branchId: string): Promise<string>
  fundFor(tx: Tx, method: string, accountId: string | undefined, branchId: string): Promise<string>
}

/**
 * Ca làm việc (S16, CR-012): ca chứa chứng từ — gắn vào phiếu thu/chi (cash_vouchers.shift_id) và bảng chứng từ của module.
 * Gọi SAU khi khóa sổ, trong cùng giao dịch. Bản thật (sales) khóa dòng ca FOR SHARE để lệnh đóng ca chờ chứng từ đang ghi.
 */
export interface ShiftQuery {
  actorId: string
  branchId: string
  /** Giờ ghi sổ (snap.txnTime) — hóa đơn offline gắn ca theo giờ bán. */
  at: Date
  source: DocSource
  /** true: không có ca đang mở → ném DomainError('SHIFT_NOT_OPEN'). */
  required: boolean
}
export interface ShiftProvider {
  resolve(tx: Tx, q: ShiftQuery): Promise<string | null>
}

/**
 * Thiết lập "Cho phép giao dịch khi hết tồn kho" (KV-070, CR-032): bật → chứng từ online được làm âm tồn như hóa đơn offline.
 * Đọc trong giao dịch, SAU khi khóa (snap.allowNegativeStock).
 */
export interface StockPolicyProvider {
  allowNegative(tx: Tx, branchId: string): Promise<boolean>
}

export interface EngineProviders {
  periodLock: PeriodLockProvider
  stockPolicy: StockPolicyProvider
  cancelPolicy: CancelPolicyProvider
  codes: CodeProvider
  audit: AuditSink
  shift: ShiftProvider
}

// ───────────── Bản dùng CSDL (mặc định) ─────────────

/** Khóa sổ theo branches.lock_date: ngày nghiệp vụ ≤ lock_date → khóa. */
export const dbPeriodLock: PeriodLockProvider = {
  async assertOpen(tx, branchId, txnTime) {
    const r = await tx.query<{ lock_date: string | null }>(
      `SELECT to_char(lock_date, 'YYYY-MM-DD') AS lock_date FROM branches WHERE id = $1`,
      [branchId],
    )
    const lock = r.rows[0]?.lock_date
    const day = businessDate(txnTime)
    if (lock && day <= lock)
      throw new DomainError('PERIOD_LOCKED', `Chi nhánh đã khóa sổ đến ngày ${lock}`, {
        lockDate: lock,
        date: day,
      })
  },
}

/** Sinh mã từ SEQUENCE (12 §3.2): không khóa, không trùng, có thể nhảy số. */
export const dbCodes: CodeProvider = {
  async next(tx, docType) {
    const seq = CODE_SEQUENCES[docType as keyof typeof CODE_SEQUENCES]
    if (!seq) throw new Error(`Chưa có sequence cho loại chứng từ ${docType}`)
    const r = await tx.query<{ n: string }>(`SELECT nextval($1::regclass)::text AS n`, [seq])
    return formatCode(docType, r.rows[0]!.n)
  },
}

/** Nhật ký thao tác ghi vào audit_logs trong cùng giao dịch. */
export const dbAudit: AuditSink = {
  async write(tx, e) {
    await tx.query(
      `INSERT INTO audit_logs(user_id, branch_id, device_id, module, action, entity_type, entity_id, entity_code, after, before)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        e.userId,
        e.branchId,
        e.deviceId ?? null,
        e.module,
        e.action,
        e.entityType,
        e.entityId,
        e.entityCode,
        e.after === undefined ? null : JSON.stringify(e.after),
        e.before === undefined ? null : JSON.stringify(e.before),
      ],
    )
  },
}

/** Đọc khóa thiết lập `allow_negative_stock` (SYSTEM; BRANCH nếu có thì thắng). Mặc định tắt (QĐ-03). */
export const dbStockPolicy: StockPolicyProvider = {
  async allowNegative(tx, branchId) {
    const r = await tx.query<{ value: unknown }>(
      `SELECT value FROM settings WHERE key = 'allow_negative_stock' AND (scope = 'SYSTEM' OR branch_id = $1)
       ORDER BY (scope = 'BRANCH') DESC LIMIT 1`,
      [branchId],
    )
    return r.rows[0]?.value === true
  },
}

export const allowAllCancelPolicy: CancelPolicyProvider = { async check() {} }

/** Mặc định: không gắn ca (module bán hàng cài bản thật). */
export const noShift: ShiftProvider = {
  async resolve(_tx, q) {
    if (q.required) throw new DomainError('SHIFT_NOT_OPEN', 'Chưa mở ca làm việc')
    return null
  },
}

export const defaultProviders = (): EngineProviders => ({
  periodLock: dbPeriodLock,
  stockPolicy: dbStockPolicy,
  cancelPolicy: allowAllCancelPolicy,
  codes: dbCodes,
  audit: dbAudit,
  shift: noShift,
})

// ───────────── Bản giả cho test ─────────────

/** Mã cho loại TEST_* (không có sequence): tiền tố + chuỗi ngẫu nhiên; loại thật → sequence. */
export const testCodes: CodeProvider = {
  async next(tx, docType, branchId) {
    if (docType.startsWith('TEST_')) return `${docType}-${randomBytes(4).toString('hex').toUpperCase()}`
    return dbCodes.next(tx, docType, branchId)
  },
}

export class FakeCancelPolicy implements CancelPolicyProvider {
  denied = new Set<string>()
  async check(_tx: Tx, actorId: string) {
    if (this.denied.has(actorId))
      throw new DomainError('CANCEL_NOT_ALLOWED_AGE', 'Không có quyền hủy chứng từ này')
  }
}

export class MemoryAudit implements AuditSink {
  entries: AuditEntry[] = []
  async write(_tx: Tx, e: AuditEntry) {
    this.entries.push(e)
  }
}

export class FakeFundResolver implements FundResolver {
  constructor(private readonly funds: { cash: Record<string, string>; byMethod?: Record<string, string> }) {}
  async cashFund(_tx: Tx, branchId: string) {
    const f = this.funds.cash[branchId]
    if (!f) throw new Error(`Chưa có quỹ tiền mặt cho chi nhánh ${branchId}`)
    return f
  }
  async fundFor(tx: Tx, method: string, _acc: string | undefined, branchId: string) {
    return method === 'CASH'
      ? this.cashFund(tx, branchId)
      : (this.funds.byMethod?.[method] ?? this.cashFund(tx, branchId))
  }
}
