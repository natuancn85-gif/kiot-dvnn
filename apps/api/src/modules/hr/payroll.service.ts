/**
 * Bảng lương + phiếu lương + trả lương (NV1 — CR-038, học theo KiotViet "Nhân viên → Bảng lương").
 * - Bảng lương = 1 chi nhánh × 1 kỳ làm việc; gồm phiếu lương của nhân viên có chi nhánh trả lương là chi nhánh đó.
 * - Trạng thái: DRAFT "Tạm tính" (tải lại được, sửa thưởng / giảm trừ khác) → LOCKED "Đã chốt lương" (trả lương) / CANCELLED.
 * - Tiền tính bằng `computePayslip` (domain-core) từ thiết lập lương, chấm công, doanh thu cá nhân (hóa đơn có người bán là
 *   tài khoản liên kết, trừ hàng trả; doanh thu trước thuế) và bảng hoa hồng.
 * - Trả lương = phiếu chi sổ quỹ (CashDocsService, loại "Chi trả lương nhân viên", related_doc_type 'PAYSLIP').
 *   Số đã trả = Σ phiếu chưa hủy → hủy phiếu chi ở Sổ quỹ là phiếu lương tự "còn phải trả" lại.
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import {
  type AttendanceEntry,
  type CommissionLine,
  type SalarySetup,
  computePayslip,
  toD,
} from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { CashDocsService, FundsService } from '../cashbook'
import { AuditService, type AuthContext, newId } from '../platform'
import { CommissionService } from './commission.service'
import { type Db, daysBetween, iso, moneyStr, requireDate } from './common'
import { type EmployeeDto, EmployeesService } from './employees.service'

export interface PaysheetDto {
  id: string
  code: string
  name: string
  branchId: string
  periodStart: string
  periodEnd: string
  status: 'DRAFT' | 'LOCKED' | 'CANCELLED'
  total: string
  paid: string
  remaining: string
  employeeCount: number
  note: string | null
  createdAt: string
  calculatedAt: string
  lockedAt: string | null
}
export interface PayslipDto {
  id: string
  code: string
  paysheetId: string
  paysheetCode: string
  paysheetStatus: string
  periodStart: string
  periodEnd: string
  employeeId: string
  employeeCode: string
  employeeName: string
  workShifts: number
  workDays: number
  workMinutes: number
  lateCount: number
  earlyCount: number
  overtimeMinutes: number
  revenue: string
  baseSalary: string
  overtimePay: string
  bonus: string
  commission: string
  allowance: string
  deduction: string
  extraBonus: string
  extraDeduction: string
  total: string
  paid: string
  remaining: string
  note: string | null
}
export interface PaysheetDetailDto extends PaysheetDto {
  payslips: PayslipDto[]
}
export interface PayInput {
  fundId: string
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
  note?: string | null
  items: { payslipId: string; amount: string }[]
}

const MAX_PERIOD_DAYS = 62
/** Chuỗi tiền từ CSDL ("600000.00") → dạng gọn ("600000"). */
const n = (v: string) => toD(v).toString()
const SLIP_SELECT = `SELECT p.*, p.revenue::text AS r_revenue, p.base_salary::text AS r_base, p.overtime_pay::text AS r_ot,
    p.bonus::text AS r_bonus, p.commission::text AS r_comm, p.allowance::text AS r_allow, p.deduction::text AS r_ded,
    p.extra_bonus::text AS r_xb, p.extra_deduction::text AS r_xd, p.total::text AS r_total,
    s.code AS sheet_code, s.status AS sheet_status, to_char(s.period_start, 'YYYY-MM-DD') AS ps, to_char(s.period_end, 'YYYY-MM-DD') AS pe,
    e.code AS emp_code, e.name AS emp_name
  FROM payslips p JOIN paysheets s ON s.id = p.paysheet_id JOIN employees e ON e.id = p.employee_id`

const vn = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
/** Tên mặc định: trọn 1 tháng → "Bảng lương tháng 12/2026", còn lại → "Bảng lương 01/12/2026 – 15/12/2026". */
export function defaultName(from: string, to: string): string {
  const next = new Date(`${to}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  const fullMonth = from.endsWith('-01') && from.slice(0, 7) === to.slice(0, 7) && next.getUTCDate() === 1
  return fullMonth
    ? `Bảng lương tháng ${from.slice(5, 7)}/${from.slice(0, 4)}`
    : `Bảng lương ${vn(from)} – ${vn(to)}`
}

/** Khóa con (UUID) suy từ Idempotency-Key + phiếu lương: trả nhiều phiếu một lệnh, gửi lại vẫn ra đúng phiếu chi cũ. */
export function derivedKey(key: string, part: string): string {
  const h = createHash('sha256').update(`${key}:${part}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

@Injectable()
export class PayrollService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
    private readonly commission: CommissionService,
    private readonly cash: CashDocsService,
    private readonly funds: FundsService,
  ) {}

  // ───────────── Đọc ─────────────
  /* eslint-disable @typescript-eslint/no-explicit-any -- dòng CSDL */
  private toSlip(x: any, paid: string): PayslipDto {
    const remaining = toD(x.r_total).minus(paid)
    return {
      id: x.id,
      code: x.code,
      paysheetId: x.paysheet_id,
      paysheetCode: x.sheet_code,
      paysheetStatus: x.sheet_status,
      periodStart: x.ps,
      periodEnd: x.pe,
      employeeId: x.employee_id,
      employeeCode: x.emp_code,
      employeeName: x.emp_name,
      workShifts: x.work_shifts,
      workDays: x.work_days,
      workMinutes: x.work_minutes,
      lateCount: x.late_count,
      earlyCount: x.early_count,
      overtimeMinutes: x.overtime_minutes,
      revenue: n(x.r_revenue),
      baseSalary: n(x.r_base),
      overtimePay: n(x.r_ot),
      bonus: n(x.r_bonus),
      commission: n(x.r_comm),
      allowance: n(x.r_allow),
      deduction: n(x.r_ded),
      extraBonus: n(x.r_xb),
      extraDeduction: n(x.r_xd),
      total: n(x.r_total),
      paid,
      remaining: (remaining.isNeg() ? toD(0) : remaining).toString(),
      note: x.note ?? null,
    }
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  private async slips(where: string, params: unknown[], db: Db = this.pool): Promise<PayslipDto[]> {
    const r = await db.query(`${SLIP_SELECT} WHERE ${where} ORDER BY e.code`, params)
    const paid = await this.cash.paidByRelated(
      'PAYSLIP',
      r.rows.map((x) => x.id as string),
    )
    return r.rows.map((x) => this.toSlip(x, n(paid.get(x.id) ?? '0')))
  }

  /** Lọc nhiều điều kiện: trạng thái 1 hoặc nhiều (cách dấu phẩy); kỳ làm việc giao với khoảng from – to. */
  async list(
    branchId: string,
    q: { status?: string; from?: string; to?: string } = {},
  ): Promise<PaysheetDto[]> {
    const r = await this.pool.query(
      `SELECT s.*, s.total::text AS r_total, to_char(s.period_start, 'YYYY-MM-DD') AS ps, to_char(s.period_end, 'YYYY-MM-DD') AS pe,
              (SELECT count(*)::int FROM payslips p WHERE p.paysheet_id = s.id) AS n,
              COALESCE((SELECT array_agg(p.id) FROM payslips p WHERE p.paysheet_id = s.id), '{}') AS slip_ids
         FROM paysheets s WHERE s.branch_id = $1 AND ($2::text IS NULL OR s.status = ANY(string_to_array($2, ',')))
           AND ($3::date IS NULL OR s.period_end >= $3) AND ($4::date IS NULL OR s.period_start <= $4)
        ORDER BY s.period_start DESC, s.code DESC LIMIT 500`,
      [branchId, q.status || null, q.from || null, q.to || null],
    )
    const paid = await this.cash.paidByRelated(
      'PAYSLIP',
      r.rows.flatMap((x) => x.slip_ids as string[]),
    )
    return r.rows.map((x) => {
      const p = (x.slip_ids as string[]).reduce((t, id) => t.plus(paid.get(id) ?? '0'), toD(0))
      return this.toSheet(x, p.toString())
    })
  }

  /* eslint-disable @typescript-eslint/no-explicit-any -- dòng CSDL */
  private toSheet(x: any, paid: string): PaysheetDto {
    const rem = toD(x.r_total).minus(paid)
    return {
      id: x.id,
      code: x.code,
      name: x.name,
      branchId: x.branch_id,
      periodStart: x.ps,
      periodEnd: x.pe,
      status: x.status,
      total: n(x.r_total),
      paid,
      remaining: (rem.isNeg() ? toD(0) : rem).toString(),
      employeeCount: x.n,
      note: x.note ?? null,
      createdAt: iso(x.created_at)!,
      calculatedAt: iso(x.calculated_at)!,
      lockedAt: iso(x.locked_at),
    }
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */

  async get(id: string, branchId: string): Promise<PaysheetDetailDto> {
    const r = await this.pool.query(
      `SELECT s.*, s.total::text AS r_total, to_char(s.period_start, 'YYYY-MM-DD') AS ps, to_char(s.period_end, 'YYYY-MM-DD') AS pe,
              (SELECT count(*)::int FROM payslips p WHERE p.paysheet_id = s.id) AS n
         FROM paysheets s WHERE s.id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng lương')
    if (x.branch_id !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bảng lương của chi nhánh khác')
    const payslips = await this.slips('p.paysheet_id = $1', [id])
    const paid = payslips.reduce((t, p) => t.plus(p.paid), toD(0))
    return { ...this.toSheet(x, paid.toString()), payslips }
  }

  /** Phiếu lương của 1 nhân viên (mọi kỳ, mới trước) + tổng còn nợ lương (chỉ bảng đã chốt). */
  async employeeSlips(employeeId: string): Promise<{ items: PayslipDto[]; owed: string }> {
    const items = (await this.slips(`p.employee_id = $1 AND s.status <> 'CANCELLED'`, [employeeId])).sort(
      (a, b) => b.periodStart.localeCompare(a.periodStart),
    )
    const owed = items
      .filter((s) => s.paysheetStatus === 'LOCKED')
      .reduce((t, s) => t.plus(s.remaining), toD(0))
    return { items, owed: owed.toString() }
  }

  // ───────────── Tính lương ─────────────
  /** Doanh thu + dòng hoa hồng của người bán trong kỳ: hóa đơn chưa hủy (mọi chi nhánh) trừ hàng trả trong kỳ. */
  private async salesOf(db: Db, e: EmployeeDto, from: string, to: string) {
    if (!e.userId) return { revenue: '0', lines: [] as CommissionLine[] }
    const r = await db.query<{ product_id: string; revenue: string; qty: string }>(
      `WITH x AS (
         SELECT l.product_id, l.pre_tax_amount AS revenue, l.qty
           FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id
          WHERE i.sold_by = $1 AND i.status <> 'CANCELLED'
            AND (i.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $2 AND $3
         UNION ALL
         SELECT rl.product_id, -rl.refund_pre_tax, -rl.qty
           FROM sales_returns r JOIN sales_return_lines rl ON rl.sales_return_id = r.id
           LEFT JOIN invoices i ON i.id = r.invoice_id
          WHERE COALESCE(i.sold_by, r.received_by, r.created_by) = $1 AND r.status = 'COMPLETED'
            AND (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN $2 AND $3
       )
       SELECT product_id, SUM(revenue)::text AS revenue, SUM(qty)::text AS qty FROM x GROUP BY product_id`,
      [e.userId, from, to],
    )
    const revenue = r.rows.reduce((t, x) => t.plus(x.revenue), toD(0))
    const rules = e.salary.commissionTableId
      ? await this.commission.rulesFor(
          db,
          e.salary.commissionTableId,
          r.rows.map((x) => x.product_id),
        )
      : new Map()
    const lines: CommissionLine[] = r.rows.map((x) => ({
      revenue: x.revenue,
      qty: x.qty,
      rule: rules.get(x.product_id) ?? null,
    }))
    return { revenue: revenue.toString(), lines }
  }

  private async attendanceOf(
    db: Db,
    employeeId: string,
    from: string,
    to: string,
  ): Promise<AttendanceEntry[]> {
    const r = await db.query(
      `SELECT to_char(work_date, 'YYYY-MM-DD') AS d, status, worked_minutes, late_minutes, early_minutes, overtime_minutes
         FROM attendances WHERE employee_id = $1 AND work_date BETWEEN $2 AND $3`,
      [employeeId, from, to],
    )
    return r.rows.map((x) => ({
      workDate: x.d,
      status: x.status,
      workedMinutes: x.worked_minutes,
      lateMinutes: x.late_minutes,
      earlyMinutes: x.early_minutes,
      overtimeMinutes: x.overtime_minutes,
    }))
  }

  private async calcSlip(
    tx: DbClient,
    slip: {
      id: string
      code: string
      paysheetId: string
      extraBonus: string
      extraDeduction: string
      note: string | null
    },
    e: EmployeeDto,
    from: string,
    to: string,
    insert: boolean,
  ) {
    const setup: SalarySetup = {
      basis: e.salary.basis,
      baseRate: e.salary.baseRate,
      standardDays: e.salary.standardDays,
      overtimePerHour: e.salary.overtimePerHour,
      bonusTiers: e.salary.bonusTiers,
      allowances: e.salary.allowances,
      deductions: e.salary.deductions,
    }
    const sales = await this.salesOf(tx, e, from, to)
    const m = computePayslip({
      setup,
      attendance: await this.attendanceOf(tx, e.id, from, to),
      revenue: sales.revenue,
      commissionLines: sales.lines,
      extraBonus: slip.extraBonus,
      extraDeduction: slip.extraDeduction,
    })
    const vals = [
      slip.id,
      m.workShifts,
      m.workDays,
      m.workMinutes,
      m.lateCount,
      m.earlyCount,
      m.overtimeMinutes,
      sales.revenue,
      m.baseSalary.toString(),
      m.overtimePay.toString(),
      m.bonus.toString(),
      m.commission.toString(),
      m.allowance.toString(),
      m.deduction.toString(),
      m.extraBonus.toString(),
      m.extraDeduction.toString(),
      m.total.toString(),
      JSON.stringify({ ...setup, commissionTableName: e.salary.commissionTableName }),
      slip.note,
    ]
    if (insert)
      await tx.query(
        `INSERT INTO payslips(id, work_shifts, work_days, work_minutes, late_count, early_count, overtime_minutes, revenue,
           base_salary, overtime_pay, bonus, commission, allowance, deduction, extra_bonus, extra_deduction, total, setup, note,
           code, paysheet_id, employee_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
        [...vals, slip.code, slip.paysheetId, e.id],
      )
    else
      await tx.query(
        `UPDATE payslips SET work_shifts = $2, work_days = $3, work_minutes = $4, late_count = $5, early_count = $6,
           overtime_minutes = $7, revenue = $8, base_salary = $9, overtime_pay = $10, bonus = $11, commission = $12,
           allowance = $13, deduction = $14, extra_bonus = $15, extra_deduction = $16, total = $17, setup = $18, note = $19
         WHERE id = $1`,
        vals,
      )
  }

  private async refreshTotal(tx: DbClient, id: string) {
    await tx.query(
      `UPDATE paysheets SET total = COALESCE((SELECT SUM(total) FROM payslips WHERE paysheet_id = $1), 0), updated_at = now(),
         calculated_at = now() WHERE id = $1`,
      [id],
    )
  }

  /** Nhân viên đã có trong bảng lương chưa hủy khác chồng kỳ → không tính 2 lần. */
  private async overlap(tx: Db, employeeIds: string[], from: string, to: string, exceptSheet: string | null) {
    const r = await tx.query<{ name: string; code: string }>(
      `SELECT e.name, s.code FROM payslips p JOIN paysheets s ON s.id = p.paysheet_id JOIN employees e ON e.id = p.employee_id
        WHERE p.employee_id = ANY($1::uuid[]) AND s.status <> 'CANCELLED' AND s.id IS DISTINCT FROM $4
          AND s.period_start <= $3 AND s.period_end >= $2 LIMIT 1`,
      [employeeIds, from, to, exceptSheet],
    )
    if (r.rows[0])
      throw new DomainError(
        'VALIDATION_FAILED',
        `${r.rows[0].name} đã có trong bảng lương ${r.rows[0].code} cùng kỳ — hủy bảng đó hoặc bỏ nhân viên này`,
      )
  }

  async create(
    a: AuthContext,
    b: {
      name?: string | null
      periodStart: string
      periodEnd: string
      employeeIds?: string[] | null
      note?: string | null
    },
  ): Promise<PaysheetDetailDto> {
    const from = requireDate(b.periodStart, 'Từ ngày')
    const to = requireDate(b.periodEnd, 'Đến ngày')
    if (to < from) throw new DomainError('VALIDATION_FAILED', 'Kỳ làm việc: đến ngày phải sau từ ngày')
    if (daysBetween(from, to) > MAX_PERIOD_DAYS)
      throw new DomainError('VALIDATION_FAILED', `Kỳ làm việc tối đa ${MAX_PERIOD_DAYS} ngày`)
    const branchId = a.branchId!
    let emps = await this.employees.list(branchId, { payBranch: true, status: 'ACTIVE' })
    if (b.employeeIds?.length) {
      const want = new Set(b.employeeIds)
      emps = emps.filter((e) => want.has(e.id))
      if (emps.length !== want.size)
        throw new DomainError(
          'VALIDATION_FAILED',
          'Có nhân viên không thuộc chi nhánh trả lương này hoặc đã nghỉ làm',
        )
    }
    if (!emps.length)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Chi nhánh chưa có nhân viên đang làm (chi nhánh trả lương là chi nhánh này)',
      )
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('hr-paysheet'))`)
      await this.overlap(
        tx,
        emps.map((e) => e.id),
        from,
        to,
        null,
      )
      const code = await this.code(tx, 'paysheets', 'BL')
      await tx.query(
        `INSERT INTO paysheets(id, code, name, branch_id, period_start, period_end, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          id,
          code,
          b.name?.trim() || defaultName(from, to),
          branchId,
          from,
          to,
          b.note?.trim() || null,
          a.userId,
        ],
      )
      let n = await this.codeNumber(tx, 'payslips', 'PL')
      for (const e of emps) {
        const slip = {
          id: newId(),
          code: `PL${String(n++).padStart(6, '0')}`,
          paysheetId: id,
          extraBonus: '0',
          extraDeduction: '0',
          note: null,
        }
        await this.calcSlip(tx, slip, e, from, to, true)
      }
      await this.refreshTotal(tx, id)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'CREATE',
        entityType: 'paysheet',
        entityId: id,
        entityCode: code,
        after: { ...b, employees: emps.length },
      })
    })
    return this.get(id, branchId)
  }

  private async code(tx: Db, table: string, prefix: string) {
    return `${prefix}${String(await this.codeNumber(tx, table, prefix)).padStart(6, '0')}`
  }
  private async codeNumber(tx: Db, table: string, prefix: string): Promise<number> {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`hr-code:${table}`])
    const r = await tx.query<{ n: number }>(
      `SELECT (COALESCE(MAX(substring(code FROM '^${prefix}(\\d+)$')::int), 0) + 1)::int AS n FROM ${table}`,
    )
    return r.rows[0]!.n
  }

  private async lockSheet(tx: DbClient, id: string, branchId: string) {
    const r = await tx.query(
      `SELECT id, code, status, branch_id, to_char(period_start, 'YYYY-MM-DD') AS ps, to_char(period_end, 'YYYY-MM-DD') AS pe
         FROM paysheets WHERE id = $1 FOR UPDATE`,
      [id],
    )
    const s = r.rows[0]
    if (!s) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng lương')
    if (s.branch_id !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bảng lương của chi nhánh khác')
    return s as { id: string; code: string; status: string; ps: string; pe: string }
  }

  /** Tải lại (bảng tạm tính): tính lại mọi phiếu theo chấm công / doanh thu / thiết lập mới nhất; giữ thưởng / giảm trừ khác. */
  async recalc(a: AuthContext, id: string): Promise<PaysheetDetailDto> {
    await withTx(this.pool, async (tx) => {
      const s = await this.lockSheet(tx, id, a.branchId!)
      if (s.status !== 'DRAFT')
        throw new DomainError('DOC_STATUS_INVALID', 'Chỉ tải lại được bảng lương tạm tính')
      const slips = await tx.query(
        `SELECT id, code, employee_id, extra_bonus::text AS xb, extra_deduction::text AS xd, note FROM payslips WHERE paysheet_id = $1`,
        [id],
      )
      for (const p of slips.rows) {
        const e = await tx.query(`SELECT id FROM employees WHERE id = $1`, [p.employee_id])
        if (!e.rowCount) continue
        const emp = await this.employees.get(p.employee_id, tx).catch(() => null)
        if (!emp) continue // nhân viên đã xóa: giữ phiếu cũ
        await this.calcSlip(
          tx,
          { id: p.id, code: p.code, paysheetId: id, extraBonus: p.xb, extraDeduction: p.xd, note: p.note },
          emp,
          s.ps,
          s.pe,
          false,
        )
      }
      await this.refreshTotal(tx, id)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'paysheet',
        entityId: id,
        entityCode: s.code,
        after: { recalc: true },
      })
    })
    return this.get(id, a.branchId!)
  }

  /** Sửa thưởng khác / giảm trừ khác / ghi chú của 1 phiếu lương (bảng tạm tính). */
  async updateSlip(
    a: AuthContext,
    slipId: string,
    b: { extraBonus?: string | null; extraDeduction?: string | null; note?: string | null },
  ): Promise<PayslipDto> {
    const extraBonus = moneyStr(b.extraBonus, 'Thưởng khác')
    const extraDeduction = moneyStr(b.extraDeduction, 'Giảm trừ khác')
    await withTx(this.pool, async (tx) => {
      const r = await tx.query(
        `SELECT p.paysheet_id, p.code, p.extra_bonus::text AS xb, p.extra_deduction::text AS xd, p.note, e.user_id
           FROM payslips p LEFT JOIN employees e ON e.id = p.employee_id WHERE p.id = $1`,
        [slipId],
      )
      if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu lương')
      // CR-058 (HR1): không tự thêm thưởng / bớt giảm trừ cho phiếu lương của chính mình (trừ Chủ cửa hàng).
      if (!a.isOwner && r.rows[0].user_id && r.rows[0].user_id === a.userId)
        throw new DomainError(
          'PERMISSION_DENIED',
          'Không tự sửa phiếu lương của chính mình — nhờ Chủ cửa hàng hoặc người quản lý khác',
        )
      const s = await this.lockSheet(tx, r.rows[0].paysheet_id, a.branchId!)
      if (s.status !== 'DRAFT')
        throw new DomainError('DOC_STATUS_INVALID', 'Bảng lương đã chốt — không sửa được')
      await tx.query(
        `UPDATE payslips SET extra_bonus = $2, extra_deduction = $3, note = $4,
           total = base_salary + overtime_pay + bonus + commission + allowance + $2 - deduction - $3 WHERE id = $1`,
        [slipId, extraBonus, extraDeduction, b.note?.trim() || null],
      )
      await this.refreshTotal(tx, s.id)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'payslip',
        entityId: slipId,
        entityCode: r.rows[0].code,
        before: { extraBonus: r.rows[0].xb, extraDeduction: r.rows[0].xd, note: r.rows[0].note ?? null },
        after: { extraBonus, extraDeduction, note: b.note ?? null },
      })
    })
    return (await this.slips('p.id = $1', [slipId]))[0]!
  }

  /** Chốt lương: không tải lại / sửa được nữa, chấm công trong kỳ bị khóa; trả lương được. */
  async lock(a: AuthContext, id: string): Promise<PaysheetDetailDto> {
    await withTx(this.pool, async (tx) => {
      const s = await this.lockSheet(tx, id, a.branchId!)
      if (s.status !== 'DRAFT')
        throw new DomainError('DOC_STATUS_INVALID', 'Chỉ chốt được bảng lương tạm tính')
      await tx.query(
        `UPDATE paysheets SET status = 'LOCKED', locked_at = now(), locked_by = $2, updated_at = now() WHERE id = $1`,
        [id, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'LOCK',
        entityType: 'paysheet',
        entityId: id,
        entityCode: s.code,
      })
    })
    return this.get(id, a.branchId!)
  }

  /** Hủy bảng lương: còn phiếu chi lương chưa hủy thì chặn (hủy phiếu chi ở Sổ quỹ trước). */
  async cancel(a: AuthContext, id: string): Promise<void> {
    const cur = await this.get(id, a.branchId!)
    if (!toD(cur.paid).isZero())
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `Bảng lương đã trả ${cur.paid}đ — hủy các phiếu chi lương ở Sổ quỹ trước`,
      )
    await withTx(this.pool, async (tx) => {
      const s = await this.lockSheet(tx, id, a.branchId!)
      if (s.status === 'CANCELLED') return
      // CR-058 (HR2): kiểm "đã trả" lại SAU khi khóa — giữ khóa từng phiếu lương (chung với `pay`) để không ai trả chen vào.
      const ids = (
        await tx.query<{ id: string }>(`SELECT id FROM payslips WHERE paysheet_id = $1 ORDER BY id`, [id])
      ).rows.map((x) => x.id)
      for (const sid of ids) await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`payslip:${sid}`])
      const paidNow = await this.cash.paidByRelated('PAYSLIP', ids)
      if ([...paidNow.values()].some((v) => !toD(v).isZero()))
        throw new DomainError(
          'DOC_STATUS_INVALID',
          'Bảng lương vừa có phiếu chi lương — hủy các phiếu chi lương ở Sổ quỹ trước',
        )
      await tx.query(
        `UPDATE paysheets SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, updated_at = now() WHERE id = $1`,
        [id, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'CANCEL',
        entityType: 'paysheet',
        entityId: id,
        entityCode: s.code,
      })
    })
  }

  /**
   * Trả lương: mỗi phiếu lương 1 phiếu chi (loại "Chi trả lương nhân viên"), id phiếu chi = khóa con suy từ Idempotency-Key
   * → gửi lại cùng khóa không chi 2 lần. Khóa tư vấn theo phiếu lương để 2 người trả cùng lúc không vượt số còn phải trả.
   */
  async pay(a: AuthContext, key: string, sheetId: string, b: PayInput) {
    if (!b.items?.length) throw new DomainError('VALIDATION_FAILED', 'Chọn phiếu lương cần trả')
    const sheet = await this.get(sheetId, a.branchId!)
    if (sheet.status !== 'LOCKED')
      throw new DomainError('DOC_STATUS_INVALID', 'Chốt lương trước khi thanh toán')
    const typeId = await this.funds.systemType(this.pool, 'SALARY', 'Chi trả lương nhân viên', 'OUT')
    const out: { payslipId: string; cashDocId: string; code: string; amount: string }[] = []
    for (const it of b.items) {
      const slip = sheet.payslips.find((p) => p.id === it.payslipId)
      if (!slip) throw new DomainError('VALIDATION_FAILED', 'Phiếu lương không thuộc bảng lương này')
      const amount = moneyStr(it.amount, 'Số tiền trả')
      if (toD(amount).isZero()) continue
      const docKey = derivedKey(key, slip.id)
      const c = await this.pool.connect()
      try {
        await c.query(`SELECT pg_advisory_lock(hashtext($1))`, [`payslip:${slip.id}`])
        const done = await c.query<{ code: string }>(`SELECT code FROM cash_docs WHERE id = $1`, [docKey])
        if (!done.rows[0]) {
          // CR-058 (HR2): bảng lương có thể vừa bị hủy trong lúc chờ khóa.
          const st = await c.query<{ status: string }>(`SELECT status FROM paysheets WHERE id = $1`, [
            sheetId,
          ])
          if (st.rows[0]?.status !== 'LOCKED')
            throw new DomainError('DOC_STATUS_INVALID', 'Bảng lương vừa bị hủy / mở lại — tải lại trang')
          const paid = (await this.cash.paidByRelated('PAYSLIP', [slip.id])).get(slip.id) ?? '0'
          const remaining = toD(slip.total).minus(paid)
          if (toD(amount).gt(remaining))
            throw new DomainError(
              'VALIDATION_FAILED',
              `${slip.employeeName}: còn phải trả ${remaining.isNeg() ? '0' : remaining.toString()}đ`,
            )
        }
        const r = await this.cash.postCash(a, docKey, {
          docType: 'PC',
          fundId: b.fundId,
          voucherTypeId: typeId,
          method: b.method,
          amount,
          partnerType: 'OTHER',
          partnerId: slip.employeeId,
          payerPayeeName: slip.employeeName,
          businessResult: true,
          note: b.note?.trim() || `Trả lương ${sheet.code} — ${slip.code} (${slip.employeeCode})`,
          relatedDocType: 'PAYSLIP',
          relatedDocId: slip.id,
        })
        out.push({ payslipId: slip.id, cashDocId: r.docId, code: r.code, amount })
      } finally {
        await c.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`payslip:${slip.id}`]).catch(() => {})
        c.release()
      }
    }
    return { items: out }
  }
}
