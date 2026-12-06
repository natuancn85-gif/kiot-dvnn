/**
 * Ca làm việc + phiếu bàn giao ca KC (S16; 04 C5; 01-csdl-gd1 §6.3–6.5).
 *
 * - Mở ca: tiền đầu ca, cần mạng; mỗi người 1 ca mở / chi nhánh (UNIQUE shifts_open_uq). id ca = Idempotency-Key.
 * - Chứng từ gắn ca qua ShiftProvider của bộ ghi sổ (CR-012): phiếu thu/chi (cash_vouchers.shift_id), hóa đơn, phiếu trả.
 *   Online: ca đang mở của người lập (khóa FOR SHARE → đóng ca chờ chứng từ đang ghi). Offline: ca chứa giờ bán (S19).
 *   Hủy: phiếu đảo thuộc ca đang mở của NGƯỜI HỦY → ca cũ đã đóng không đổi.
 * - Đóng ca: chốt shift_totals + tiền mặt dự kiến / thực tế / chênh lệch → bất biến, không mở lại.
 *   Tiền mặt dự kiến = đầu ca + Σ thu tiền mặt − Σ chi tiền mặt của các phiếu thuộc ca.
 * - Quyền hủy của thu ngân (CancelPolicyProvider): chứng từ của mình trong CA ĐANG MỞ (thay luật tạm "cùng ngày" của S05).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, SHIFT_REASON_MIN, type ErrorCode } from '@kiot/contracts'
import { type Decimal, D, money, toD } from '@kiot/domain-core'
import {
  CashQuery,
  type CashVoucherView,
  type PostingEngine,
  type SavedDocRef,
  type ShiftProvider,
  type Tx,
} from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { SalesAlerts } from './sales-alerts'
import {
  type AuthContext,
  AuditService,
  PlatformCancelPolicy,
  PlatformShiftProvider,
  POSTING_ENGINE,
  SettingsService,
  decodeCursor,
  pageLimit,
  sameBusinessDayRule,
  toPage,
} from '../platform'

export type ShiftKind = 'SALE' | 'RECEIPT' | 'PAYMENT' | 'RETURN'
export interface ShiftTotalDto {
  kind: ShiftKind
  method: string
  amount: string
}
export interface ShiftDocNote {
  docType: string
  code: string
  at: string
}
export interface ShiftDto {
  id: string
  code: string
  branchId: string
  branchName: string
  userId: string
  userName: string
  deviceId: string | null
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  openingCash: string
  expectedCash: string
  actualCash: string | null
  difference: string | null
  differenceReason: string | null
  note: string | null
  confirmedBy: string | null
  confirmedByName: string | null
  /** Thu / chi theo loại + phương thức (số dương theo chiều của loại: bán = thu vào, trả hàng = chi ra). */
  totals: ShiftTotalDto[]
  cashIn: string
  cashOut: string
  invoiceCount: number
  invoiceTotal: string
  invoiceDebt: string
  returnCount: number
  returnTotal: string
  cashCounts: { denomination: number; count: number }[]
  /** Báo cáo ca: chứng từ của ca bị hủy SAU khi đóng ca (ca đã chốt không đổi — số âm nằm ở ca / ngày hủy). */
  cancelledAfterClose: ShiftDocNote[]
  /** Hóa đơn offline thuộc giờ của ca nhưng về máy chủ sau khi đóng ca (S19) — không cộng vào số đã chốt. */
  arrivedAfterClose: ShiftDocNote[]
  /** Chênh lệch vượt ngưỡng thiết lập shift_diff_threshold → quản lý xác nhận (lệch bất kỳ đã phải ghi lý do). */
  diffThreshold: string
}

export interface OpenShiftInput {
  openingCash: string
  note?: string | null
}
export interface CloseShiftInput {
  actualCash?: string | null
  cashCounts?: { denomination: number; count: number }[]
  note?: string | null
  differenceReason?: string | null
}

const vnd = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

const SALE_DOCS = new Set(['HD', 'HDO'])
const RETURN_DOCS = new Set(['TH'])

/** Ảnh hưởng của phiếu lên quỹ: thu +, chi −; phiếu đảo (hủy) ngược dấu. */
const cashEffect = (v: CashVoucherView): Decimal => {
  const signed = v.reversesVoucherId ? v.amount.neg() : toD(v.amount)
  return v.direction === 'IN' ? signed : signed.neg()
}

/** Gom phiếu thu/chi của ca → tổng theo loại + phương thức; thu / chi tiền mặt. HÀM THUẦN (test đơn vị). */
export function summarizeVouchers(vs: CashVoucherView[]): {
  totals: ShiftTotalDto[]
  cashIn: Decimal
  cashOut: Decimal
} {
  const m = new Map<string, Decimal>()
  let cashIn: Decimal = new D(0)
  let cashOut: Decimal = new D(0)
  for (const v of vs) {
    const eff = cashEffect(v)
    const kind: ShiftKind = SALE_DOCS.has(v.sourceDoc.type)
      ? 'SALE'
      : RETURN_DOCS.has(v.sourceDoc.type)
        ? 'RETURN'
        : v.direction === 'IN'
          ? 'RECEIPT'
          : 'PAYMENT'
    // Loại chi (trả hàng, phiếu chi) ghi số dương = tiền ra.
    const amt = kind === 'RETURN' || kind === 'PAYMENT' ? eff.neg() : eff
    const k = `${kind}|${v.method}`
    m.set(k, (m.get(k) ?? new D(0)).plus(amt))
    if (v.method === 'CASH') {
      const signed = v.reversesVoucherId ? v.amount.neg() : toD(v.amount)
      if (v.direction === 'IN') cashIn = cashIn.plus(signed)
      else cashOut = cashOut.plus(signed)
    }
  }
  const order: ShiftKind[] = ['SALE', 'RETURN', 'RECEIPT', 'PAYMENT']
  const totals = [...m.entries()]
    .map(([k, v]) => {
      const [kind, method] = k.split('|') as [ShiftKind, string]
      return { kind, method, amount: money(v).toString() }
    })
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.method.localeCompare(b.method))
  return { totals, cashIn, cashOut }
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
/** NUMERIC(18,2) đọc từ CSDL ('500000.00') → chuỗi tiền gọn như các API khác ('500000'). */
const m = (v: unknown): string | null => (v == null ? null : money(toD(v as string)).toString())
const fail = (code: ErrorCode, msg: string, details?: Record<string, unknown>): never => {
  throw new DomainError(code, msg, details)
}

@Injectable()
export class ShiftsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly shiftProvider: PlatformShiftProvider,
    private readonly cancelPolicy: PlatformCancelPolicy,
    private readonly alerts: SalesAlerts,
  ) {}

  onModuleInit(): void {
    this.shiftProvider.setResolver(this.resolver)
    this.cancelPolicy.setOwnDocRule((tx, actorId, doc, at) => this.ownDocInOpenShift(tx, actorId, doc, at))
  }

  /** Bản thật của ShiftProvider (CR-012). */
  readonly resolver: ShiftProvider = {
    resolve: async (tx, q) => {
      if (q.source === 'offline') {
        // Hóa đơn offline gắn ca theo giờ bán (S19): ca của người bán chứa giờ đó, kể cả ca đã đóng.
        const r = await tx.query<{ id: string }>(
          `SELECT id FROM shifts WHERE user_id = $1 AND branch_id = $2 AND opened_at <= $3
             AND (closed_at IS NULL OR closed_at >= $3) ORDER BY opened_at DESC LIMIT 1`,
          [q.actorId, q.branchId, q.at],
        )
        return r.rows[0]?.id ?? null
      }
      // FOR SHARE: lệnh đóng ca (FOR UPDATE) chờ chứng từ đang ghi commit xong mới chốt số.
      const r = await tx.query<{ id: string }>(
        `SELECT id FROM shifts WHERE user_id = $1 AND branch_id = $2 AND status = 'OPEN' FOR SHARE`,
        [q.actorId, q.branchId],
      )
      const id = r.rows[0]?.id ?? null
      if (!id && q.required)
        fail('SHIFT_NOT_OPEN', 'Chưa mở ca làm việc — mở ca (nhập tiền đầu ca) trước khi bán')
      return id
    },
  }

  /**
   * Luật "chứng từ của mình" cho thu ngân (thay luật tạm của S05): hóa đơn / phiếu trả có ca → phải thuộc ca đang mở
   * của chính người hủy; chứng từ không gắn ca (chi nhánh không bắt kết ca, chứng từ kho…) → cùng ngày kinh doanh như cũ.
   */
  async ownDocInOpenShift(tx: Tx, actorId: string, doc: SavedDocRef, at: Date): Promise<boolean> {
    const table = SALE_DOCS.has(doc.docType)
      ? 'invoices'
      : RETURN_DOCS.has(doc.docType)
        ? 'sales_returns'
        : null
    if (!table) return sameBusinessDayRule(tx, actorId, doc, at)
    const r = await tx.query<{ shift_id: string | null }>(`SELECT shift_id FROM ${table} WHERE id = $1`, [
      doc.docId,
    ])
    const shiftId = r.rows[0]?.shift_id ?? null
    if (!shiftId) return sameBusinessDayRule(tx, actorId, doc, at)
    const open = await tx.query<{ id: string }>(
      `SELECT id FROM shifts WHERE user_id = $1 AND branch_id = $2 AND status = 'OPEN'`,
      [actorId, doc.branchId],
    )
    return open.rows[0]?.id === shiftId
  }

  /** Máy bán (đăng nhập kèm mã máy) ở chi nhánh bật shift_required → bắt buộc có ca đang mở khi bán / trả. */
  async isRequired(a: AuthContext): Promise<boolean> {
    if (!a.deviceId || !a.branchId) return false
    return (await this.settings.get<boolean>('shift_required', a.branchId)) === true
  }

  // ───────────── Mở / xem / đóng ─────────────

  async current(a: AuthContext): Promise<{ required: boolean; shift: ShiftDto | null }> {
    const r = await this.pool.query<{ id: string }>(
      `SELECT id FROM shifts WHERE user_id = $1 AND branch_id = $2 AND status = 'OPEN'`,
      [a.userId, a.branchId],
    )
    return {
      required: await this.isRequired(a),
      shift: r.rows[0] ? await this.load(this.pool, r.rows[0].id) : null,
    }
  }

  async open(a: AuthContext, key: string, b: OpenShiftInput): Promise<ShiftDto> {
    const opening = toD(b.openingCash)
    if (opening.lt(0) || !opening.eq(money(opening)))
      fail('VALIDATION_FAILED', 'Tiền đầu ca phải là số nguyên đồng ≥ 0')
    let created: string | null = null
    const id = await withTx(this.pool, async (tx) => {
      const same = await tx.query<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM shifts WHERE id = $1`,
        [key],
      )
      if (same.rows[0]) {
        if (same.rows[0].user_id !== a.userId)
          fail('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key đã dùng cho một lệnh khác')
        return key // gửi lại → trả ca cũ
      }
      const cur = await tx.query<{ code: string }>(
        `SELECT code FROM shifts WHERE user_id = $1 AND branch_id = $2 AND status = 'OPEN'`,
        [a.userId, a.branchId],
      )
      if (cur.rows[0])
        fail('SHIFT_ALREADY_OPEN', `Bạn đang có ca ${cur.rows[0].code} chưa kết`, { code: cur.rows[0].code })
      const code = await this.engine.providers.codes.next(tx, 'KC', a.branchId!)
      try {
        await tx.query('SAVEPOINT open_shift')
        await tx.query(
          `INSERT INTO shifts(id, code, branch_id, user_id, device_id, status, opened_at, opening_cash, note)
           VALUES ($1,$2,$3,$4,$5,'OPEN',now(),$6,$7)`,
          [key, code, a.branchId, a.userId, a.deviceId ?? null, money(opening).toString(), b.note ?? null],
        )
      } catch (e) {
        if ((e as { code?: string }).code === '23505') {
          await tx.query('ROLLBACK TO SAVEPOINT open_shift')
          fail('SHIFT_ALREADY_OPEN', 'Bạn đang có ca chưa kết ở chi nhánh này')
        }
        throw e
      }
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'CREATE',
        entityType: 'shift',
        entityId: key,
        entityCode: code,
        after: { openingCash: money(opening).toString() },
      })
      created = code
      return key
    })
    // CR-058 (SH1): tiền đầu ca khác số tiền ca trước (cùng máy / cùng chi nhánh) đếm được lúc kết → báo Chủ cửa hàng.
    // Không chặn: tiền có thể đã nộp về quỹ giữa 2 ca — nhưng khai thấp đầu ca để cuối ca lấy phần chênh thì chủ thấy ngay.
    if (created) {
      const prev = await this.pool.query<{ code: string; actual_cash: string; name: string | null }>(
        `SELECT s.code, s.actual_cash::text, u.display_name AS name FROM shifts s JOIN users u ON u.id = s.user_id
         WHERE s.branch_id = $1 AND s.status = 'CLOSED' AND s.actual_cash IS NOT NULL AND s.id <> $2
           AND ($3::uuid IS NULL OR s.device_id = $3)
         ORDER BY s.closed_at DESC LIMIT 1`,
        [a.branchId, key, a.deviceId ?? null],
      )
      const p = prev.rows[0]
      if (p && !toD(p.actual_cash).eq(opening))
        await this.alerts.send('shift.opening_differs', a.branchId!, a.userId, {
          code: created,
          openingCash: money(opening).toString(),
          prevCode: p.code,
          prevCash: toD(p.actual_cash).toString(),
          prevBy: p.name,
        })
    }
    return this.load(this.pool, id)
  }

  async get(a: AuthContext, id: string): Promise<ShiftDto> {
    const s = await this.load(this.pool, id)
    this.assertCanView(a, s)
    return s
  }

  async close(a: AuthContext, id: string, b: CloseShiftInput): Promise<ShiftDto> {
    await withTx(this.pool, async (tx) => {
      // FOR UPDATE: chờ các chứng từ đang ghi (giữ FOR SHARE) commit xong rồi mới chốt.
      const r = await tx.query<{ user_id: string; status: string; branch_id: string; code: string }>(
        `SELECT user_id, status, branch_id, code FROM shifts WHERE id = $1 FOR UPDATE`,
        [id],
      )
      const row = r.rows[0] ?? fail('NOT_FOUND', 'Không tìm thấy ca')
      if (row.branch_id !== a.branchId) fail('BRANCH_SCOPE_DENIED', 'Ca thuộc chi nhánh khác')
      if (row.user_id !== a.userId && !a.isOwner && !a.permissions.has('sales.shift.view_others'))
        fail('PERMISSION_DENIED', 'Chỉ người mở ca (hoặc quản lý) được kết ca')
      if (row.status !== 'OPEN') fail('SHIFT_CLOSED', `Ca ${row.code} đã kết, không mở lại được`)

      const counts = (b.cashCounts ?? []).filter((c) => c.count > 0)
      const seen = new Set<number>()
      for (const c of counts) {
        if (
          !Number.isInteger(c.denomination) ||
          c.denomination <= 0 ||
          !Number.isInteger(c.count) ||
          c.count < 0
        )
          fail('VALIDATION_FAILED', 'Mệnh giá / số tờ không hợp lệ')
        if (seen.has(c.denomination)) fail('VALIDATION_FAILED', `Mệnh giá ${c.denomination} bị lặp`)
        seen.add(c.denomination)
      }
      const counted = counts.reduce((t, c) => t.plus(new D(c.denomination).times(c.count)), new D(0))
      const actual = b.actualCash != null && b.actualCash !== '' ? toD(b.actualCash) : counted
      if (counts.length && !actual.eq(counted))
        fail('VALIDATION_FAILED', 'Tiền thực tế khác tổng đếm theo mệnh giá', {
          counted: counted.toString(),
          actualCash: actual.toString(),
        })
      if (actual.lt(0) || !actual.eq(money(actual)))
        fail('VALIDATION_FAILED', 'Tiền thực tế phải là số nguyên đồng ≥ 0')

      const live = await this.load(tx, id)
      const expected = toD(live.expectedCash)
      const diff = actual.minus(expected)
      // Chủ dự án 05/12: lệch bao nhiêu cũng phải giải trình (ngưỡng chỉ còn dùng để quản lý xác nhận).
      if (!diff.isZero() && (b.differenceReason?.trim().length ?? 0) < SHIFT_REASON_MIN)
        fail(
          'VALIDATION_FAILED',
          `Tiền két ${diff.isNeg() ? 'thiếu' : 'thừa'} ${vnd(money(diff.abs()).toString())}đ — bắt buộc ghi lý do (ít nhất ${SHIFT_REASON_MIN} ký tự)`,
          {
            difference: diff.toString(),
          },
        )

      await tx.query(
        `UPDATE shifts SET status = 'CLOSED', closed_at = now(), expected_cash = $2, actual_cash = $3, difference = $4,
           difference_reason = $5, note = COALESCE($6, note), updated_at = now() WHERE id = $1`,
        [
          id,
          money(expected).toString(),
          money(actual).toString(),
          money(diff).toString(),
          b.differenceReason?.trim() || null,
          b.note ?? null,
        ],
      )
      for (const t of live.totals)
        await tx.query(`INSERT INTO shift_totals(shift_id, kind, method, amount) VALUES ($1,$2,$3,$4)`, [
          id,
          t.kind,
          t.method,
          t.amount,
        ])
      for (const c of counts)
        await tx.query(`INSERT INTO shift_cash_counts(shift_id, denomination, count) VALUES ($1,$2,$3)`, [
          id,
          c.denomination,
          c.count,
        ])
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'shift',
        entityId: id,
        entityCode: row.code,
        after: {
          close: true,
          expectedCash: money(expected).toString(),
          actualCash: money(actual).toString(),
          difference: money(diff).toString(),
        },
      })
    })
    return this.load(this.pool, id)
  }

  /** Quản lý xác nhận chênh lệch của phiếu bàn giao ca (chỉ ghi người xác nhận — số đã chốt không đổi). */
  async confirm(a: AuthContext, id: string): Promise<ShiftDto> {
    await withTx(this.pool, async (tx) => {
      const r = await tx.query<{
        status: string
        branch_id: string
        code: string
        confirmed_by: string | null
        user_id: string
      }>(`SELECT status, branch_id, code, confirmed_by, user_id FROM shifts WHERE id = $1 FOR UPDATE`, [id])
      const row = r.rows[0] ?? fail('NOT_FOUND', 'Không tìm thấy ca')
      if (row.branch_id !== a.branchId) fail('BRANCH_SCOPE_DENIED', 'Ca thuộc chi nhánh khác')
      if (row.status !== 'CLOSED') fail('DOC_STATUS_INVALID', 'Chỉ xác nhận được ca đã kết')
      if (row.confirmed_by) return
      // CR-058 (SH3): không tự xác nhận chênh lệch tiền của ca do chính mình đứng (trừ Chủ cửa hàng).
      if (row.user_id === a.userId && !a.isOwner)
        fail('PERMISSION_DENIED', 'Không tự xác nhận ca của chính mình — nhờ quản lý khác hoặc Chủ cửa hàng')
      await tx.query(`UPDATE shifts SET confirmed_by = $2, updated_at = now() WHERE id = $1`, [id, a.userId])
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'shift',
        entityId: id,
        entityCode: row.code,
        after: { confirmed: true },
      })
    })
    return this.load(this.pool, id)
  }

  async list(
    a: AuthContext,
    q: { userId?: string; from?: string; to?: string; status?: string; cursor?: string; limit?: number },
  ) {
    const others = a.isOwner || a.permissions.has('sales.shift.view_others')
    const userId = others ? (q.userId ?? null) : a.userId
    if (!others && q.userId && q.userId !== a.userId)
      fail('PERMISSION_DENIED', 'Không có quyền xem ca của nhân viên khác')
    const limit = pageLimit(q.limit)
    const c = decodeCursor<{ t: string; id: string }>(q.cursor)
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT s.id, s.code, s.user_id, u.display_name AS user_name, s.status, s.opened_at, s.closed_at, s.opening_cash::text,
              s.expected_cash::text, s.actual_cash::text, s.difference::text, s.confirmed_by
       FROM shifts s JOIN users u ON u.id = s.user_id
       WHERE s.branch_id = $1 AND ($2::uuid IS NULL OR s.user_id = $2)
         AND ($3::date IS NULL OR (s.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $3::date)
         AND ($4::date IS NULL OR (s.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $4::date)
         AND ($5::text IS NULL OR s.status = $5)
         AND ($6::timestamptz IS NULL OR (s.opened_at, s.id) < ($6, $7::uuid))
       ORDER BY s.opened_at DESC, s.id DESC LIMIT $8`,
      [
        a.branchId,
        userId,
        q.from ?? null,
        q.to ?? null,
        q.status ?? null,
        c?.t ?? null,
        c?.id ?? null,
        limit + 1,
      ],
    )
    return toPage(
      r.rows,
      limit,
      (x) => ({
        id: x.id as string,
        code: x.code as string,
        userId: x.user_id as string,
        userName: x.user_name as string,
        status: x.status as 'OPEN' | 'CLOSED',
        openedAt: (x.opened_at as Date).toISOString(),
        closedAt: iso(x.closed_at as Date | null),
        openingCash: m(x.opening_cash)!,
        expectedCash: m(x.expected_cash),
        actualCash: m(x.actual_cash),
        difference: m(x.difference),
        confirmed: !!x.confirmed_by,
      }),
      (x) => ({ t: (x.opened_at as Date).toISOString(), id: x.id }),
    )
  }

  /** Nhân viên của chi nhánh — chọn "người bán" trên máy bán (S12 hẹn làm cùng S16). */
  async sellers(a: AuthContext): Promise<{ id: string; name: string }[]> {
    const r = await this.pool.query<{ id: string; name: string }>(
      `SELECT u.id, u.display_name AS name FROM users u
       WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL
         AND (u.is_owner OR EXISTS (SELECT 1 FROM user_branch_roles r WHERE r.user_id = u.id AND r.branch_id = $1))
       ORDER BY u.display_name`,
      [a.branchId],
    )
    return r.rows
  }

  // ───────────── Đọc ─────────────

  private assertCanView(a: AuthContext, s: ShiftDto): void {
    if (s.branchId !== a.branchId) fail('BRANCH_SCOPE_DENIED', 'Ca thuộc chi nhánh khác')
    if (s.userId !== a.userId && !a.isOwner && !a.permissions.has('sales.shift.view_others'))
      fail('PERMISSION_DENIED', 'Không có quyền xem ca của nhân viên khác')
  }

  /**
   * Ca đang mở: tính trực tiếp từ phiếu thu/chi của ca. Ca đã đóng: số đã chốt (shift_totals, expected/actual) —
   * hủy chứng từ sau khi đóng không làm đổi, chỉ hiện trong ghi chú "cancelledAfterClose".
   */
  async load(db: DbPool | DbClient, id: string): Promise<ShiftDto> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT s.*, s.opening_cash::text AS opening_cash_t, s.expected_cash::text AS expected_cash_t,
              s.actual_cash::text AS actual_cash_t, s.difference::text AS difference_t,
              u.display_name AS user_name, b.name AS branch_name, c.display_name AS confirmed_by_name
       FROM shifts s JOIN users u ON u.id = s.user_id JOIN branches b ON b.id = s.branch_id
       LEFT JOIN users c ON c.id = s.confirmed_by WHERE s.id = $1`,
      [id],
    )
    const s = r.rows[0] ?? fail('NOT_FOUND', 'Không tìm thấy ca')
    const closed = s.status === 'CLOSED'
    const closedAt = (s.closed_at as Date | null) ?? null
    const asOf = closedAt ?? new Date(8.64e15)
    const threshold = toD(String(await this.settings.get<number>('shift_diff_threshold')))

    let totals: ShiftTotalDto[]
    let cashIn: Decimal
    let cashOut: Decimal
    let expected: Decimal
    const vouchers = await CashQuery.shiftVouchers(db, id)
    if (closed) {
      const t = await db.query<{ kind: ShiftKind; method: string; amount: string }>(
        `SELECT kind, method, amount::text FROM shift_totals WHERE shift_id = $1`,
        [id],
      )
      const order: ShiftKind[] = ['SALE', 'RETURN', 'RECEIPT', 'PAYMENT']
      totals = t.rows.sort(
        (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.method.localeCompare(b.method),
      )
      // Thu / chi tiền mặt của số đã chốt: chỉ phiếu ghi trước giờ đóng ca.
      const before = summarizeVouchers(vouchers.filter((v) => v.createdAt <= closedAt!))
      cashIn = before.cashIn
      cashOut = before.cashOut
      expected = toD(s.expected_cash_t as string)
    } else {
      const sum = summarizeVouchers(vouchers)
      totals = sum.totals
      cashIn = sum.cashIn
      cashOut = sum.cashOut
      expected = toD(s.opening_cash_t as string)
        .plus(cashIn)
        .minus(cashOut)
    }

    // Hóa đơn / phiếu trả của ca tính đến lúc đóng ca (hủy / về sau khi đóng không làm đổi số của ca).
    const inv = await db.query<{ n: number; total: string; debt: string }>(
      `SELECT count(*)::int AS n, COALESCE(SUM(total), 0)::text AS total, COALESCE(SUM(debt), 0)::text AS debt
       FROM invoices WHERE shift_id = $1 AND posted_at <= $2 AND (status <> 'CANCELLED' OR cancelled_at > $2)`,
      [id, asOf],
    )
    const ret = await db.query<{ n: number; total: string }>(
      `SELECT count(*)::int AS n, COALESCE(SUM(refund_amount), 0)::text AS total
       FROM sales_returns WHERE shift_id = $1 AND posted_at <= $2 AND (status <> 'CANCELLED' OR cancelled_at > $2)`,
      [id, asOf],
    )
    let cancelledAfterClose: ShiftDocNote[] = []
    let arrivedAfterClose: ShiftDocNote[] = []
    if (closed) {
      const c = await db.query<{ doc_type: string; code: string; at: Date }>(
        `SELECT 'HD' AS doc_type, code, cancelled_at AS at FROM invoices
           WHERE shift_id = $1 AND status = 'CANCELLED' AND cancelled_at > $2
         UNION ALL
         SELECT 'TH', code, cancelled_at FROM sales_returns
           WHERE shift_id = $1 AND status = 'CANCELLED' AND cancelled_at > $2
         ORDER BY at`,
        [id, closedAt],
      )
      const seen = new Set(c.rows.map((x) => x.code))
      // Phiếu thu/chi lập tay trong ca rồi bị hủy sau khi đóng ca.
      const manual = vouchers
        .filter(
          (v) =>
            !v.reversesVoucherId &&
            !SALE_DOCS.has(v.sourceDoc.type) &&
            !RETURN_DOCS.has(v.sourceDoc.type) &&
            v.cancelledAt &&
            v.cancelledAt > closedAt! &&
            !seen.has(v.sourceDoc.code),
        )
        .map((v) => ({ doc_type: v.sourceDoc.type, code: v.sourceDoc.code, at: v.cancelledAt! }))
      cancelledAfterClose = [...c.rows, ...manual].map((x) => ({
        docType: x.doc_type,
        code: x.code,
        at: x.at.toISOString(),
      }))
      const late = await db.query<{ code: string; at: Date }>(
        `SELECT code, posted_at AS at FROM invoices WHERE shift_id = $1 AND posted_at > $2 ORDER BY posted_at`,
        [id, closedAt],
      )
      arrivedAfterClose = late.rows.map((x) => ({ docType: 'HD', code: x.code, at: x.at.toISOString() }))
    }
    const counts = await db.query<{ denomination: number; count: number }>(
      `SELECT denomination, count FROM shift_cash_counts WHERE shift_id = $1 ORDER BY denomination DESC`,
      [id],
    )
    return {
      id: s.id as string,
      code: s.code as string,
      branchId: s.branch_id as string,
      branchName: s.branch_name as string,
      userId: s.user_id as string,
      userName: s.user_name as string,
      deviceId: (s.device_id as string) ?? null,
      status: s.status as 'OPEN' | 'CLOSED',
      openedAt: (s.opened_at as Date).toISOString(),
      closedAt: iso(closedAt),
      openingCash: m(s.opening_cash_t)!,
      expectedCash: money(expected).toString(),
      actualCash: m(s.actual_cash_t),
      difference: m(s.difference_t),
      differenceReason: (s.difference_reason as string) ?? null,
      note: (s.note as string) ?? null,
      confirmedBy: (s.confirmed_by as string) ?? null,
      confirmedByName: (s.confirmed_by_name as string) ?? null,
      totals,
      cashIn: money(cashIn).toString(),
      cashOut: money(cashOut).toString(),
      invoiceCount: inv.rows[0]!.n,
      invoiceTotal: money(inv.rows[0]!.total).toString(),
      invoiceDebt: money(inv.rows[0]!.debt).toString(),
      returnCount: ret.rows[0]!.n,
      returnTotal: money(ret.rows[0]!.total).toString(),
      cashCounts: counts.rows,
      cancelledAfterClose,
      arrivedAfterClose,
      diffThreshold: threshold.toString(),
    }
  }
}
