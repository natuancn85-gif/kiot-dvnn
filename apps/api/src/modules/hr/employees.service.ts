/**
 * Hồ sơ nhân viên + thiết lập lương (NV1 — CR-038, học theo KiotViet "Nhân viên → Danh sách nhân viên").
 * Nhân viên KHÁC người dùng: có thể liên kết 1 tài khoản đăng nhập (để tính doanh thu / hoa hồng theo người bán).
 * Danh sách theo chi nhánh làm việc; bảng lương lấy nhân viên theo chi nhánh trả lương.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import {
  type Allowance,
  type BonusTier,
  type Deduction,
  type SalaryBasis,
  type SalarySetup,
  toD,
} from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, PermissionService, newId } from '../platform'
import { checkDate, type Db, iso, moneyStr, nextCode } from './common'

export interface SalarySetupInput {
  basis?: SalaryBasis | null
  baseRate?: string | null
  standardDays?: number | null
  overtimePerHour?: string | null
  bonusTiers?: BonusTier[] | null
  allowances?: Allowance[] | null
  deductions?: Deduction[] | null
  commissionTableId?: string | null
}

export interface EmployeeInput {
  code?: string | null
  attendanceCode?: string | null
  name: string
  phone?: string | null
  idNumber?: string | null
  birthDate?: string | null
  gender?: 'MALE' | 'FEMALE' | null
  email?: string | null
  address?: string | null
  department?: string | null
  jobTitle?: string | null
  startDate?: string | null
  userId?: string | null
  payBranchId?: string | null
  branchIds?: string[] | null
  status?: 'ACTIVE' | 'INACTIVE'
  note?: string | null
  salary?: SalarySetupInput | null
}

export interface EmployeeSalaryDto extends SalarySetup {
  commissionTableId: string | null
  commissionTableName: string | null
}

export interface EmployeeDto {
  id: string
  code: string
  attendanceCode: string | null
  name: string
  phone: string | null
  idNumber: string | null
  birthDate: string | null
  gender: 'MALE' | 'FEMALE' | null
  email: string | null
  address: string | null
  department: string | null
  jobTitle: string | null
  startDate: string | null
  userId: string | null
  userName: string | null
  payBranchId: string
  payBranchName: string
  branchIds: string[]
  status: 'ACTIVE' | 'INACTIVE'
  note: string | null
  salary: EmployeeSalaryDto
  createdAt: string
  updatedAt: string
}

const SELECT = `SELECT e.*, to_char(e.birth_date, 'YYYY-MM-DD') AS birth, to_char(e.start_date, 'YYYY-MM-DD') AS started,
    e.base_rate::text AS rate, e.overtime_per_hour::text AS ot, u.display_name AS user_name, b.name AS pay_branch_name,
    ct.name AS commission_table_name,
    COALESCE((SELECT array_agg(eb.branch_id ORDER BY eb.branch_id) FROM employee_branches eb WHERE eb.employee_id = e.id), '{}') AS branch_ids
  FROM employees e
  LEFT JOIN users u ON u.id = e.user_id
  JOIN branches b ON b.id = e.pay_branch_id
  LEFT JOIN commission_tables ct ON ct.id = e.commission_table_id`

/* eslint-disable @typescript-eslint/no-explicit-any -- dòng CSDL */
export function toEmployee(x: any): EmployeeDto {
  return {
    id: x.id,
    code: x.code,
    attendanceCode: x.attendance_code ?? null,
    name: x.name,
    phone: x.phone ?? null,
    idNumber: x.id_number ?? null,
    birthDate: x.birth ?? null,
    gender: x.gender ?? null,
    email: x.email ?? null,
    address: x.address ?? null,
    department: x.department ?? null,
    jobTitle: x.job_title ?? null,
    startDate: x.started ?? null,
    userId: x.user_id ?? null,
    userName: x.user_name ?? null,
    payBranchId: x.pay_branch_id,
    payBranchName: x.pay_branch_name,
    branchIds: x.branch_ids ?? [],
    status: x.status,
    note: x.note ?? null,
    salary: {
      basis: x.salary_basis ?? null,
      baseRate: toD(x.rate).toString(),
      standardDays: x.standard_days,
      overtimePerHour: toD(x.ot).toString(),
      bonusTiers: x.bonus_tiers ?? [],
      allowances: x.allowances ?? [],
      deductions: x.deductions ?? [],
      commissionTableId: x.commission_table_id ?? null,
      commissionTableName: x.commission_table_name ?? null,
    },
    createdAt: iso(x.created_at)!,
    updatedAt: iso(x.updated_at)!,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const BASES: readonly string[] = ['SHIFT', 'HOUR', 'STANDARD_DAY', 'FIXED']

/** Chuẩn hóa thiết lập lương (tiền là chuỗi số nguyên đồng; % ≤ 100). */
export function normalizeSalary(s: SalarySetupInput | null | undefined) {
  const basis = s?.basis ?? null
  if (basis !== null && !BASES.includes(basis))
    throw new DomainError('VALIDATION_FAILED', 'Loại lương chính không hợp lệ')
  const standardDays = s?.standardDays ?? 26
  if (!Number.isInteger(standardDays) || standardDays < 1 || standardDays > 31)
    throw new DomainError('VALIDATION_FAILED', 'Ngày công chuẩn từ 1 đến 31')
  const name = (v: unknown, what: string) => {
    const t = typeof v === 'string' ? v.trim() : ''
    if (!t) throw new DomainError('VALIDATION_FAILED', `Nhập tên ${what}`)
    return t.slice(0, 100)
  }
  const tiers = (s?.bonusTiers ?? []).map((t) => {
    if (t.kind !== 'PERCENT' && t.kind !== 'AMOUNT')
      throw new DomainError('VALIDATION_FAILED', 'Loại thưởng không hợp lệ')
    return {
      fromRevenue: moneyStr(t.fromRevenue, 'Mốc doanh thu thưởng'),
      kind: t.kind,
      value:
        t.kind === 'PERCENT'
          ? moneyStr(t.value, '% thưởng', { integer: false, max: '100' })
          : moneyStr(t.value, 'Tiền thưởng'),
    }
  })
  const allowances = (s?.allowances ?? []).map((a) => {
    if (a.kind !== 'PER_DAY' && a.kind !== 'MONTHLY')
      throw new DomainError('VALIDATION_FAILED', 'Loại phụ cấp không hợp lệ')
    return { name: name(a.name, 'phụ cấp'), kind: a.kind, amount: moneyStr(a.amount, 'Tiền phụ cấp') }
  })
  const deductions = (s?.deductions ?? []).map((d) => {
    if (d.kind !== 'LATE' && d.kind !== 'EARLY' && d.kind !== 'FIXED')
      throw new DomainError('VALIDATION_FAILED', 'Loại giảm trừ không hợp lệ')
    return { name: name(d.name, 'giảm trừ'), kind: d.kind, amount: moneyStr(d.amount, 'Tiền giảm trừ') }
  })
  if (tiers.length > 20 || allowances.length > 20 || deductions.length > 20)
    throw new DomainError('VALIDATION_FAILED', 'Tối đa 20 dòng mỗi loại')
  return {
    basis,
    baseRate: moneyStr(s?.baseRate, 'Mức lương'),
    standardDays,
    overtimePerHour: moneyStr(s?.overtimePerHour, 'Tiền làm thêm 1 giờ'),
    bonusTiers: tiers,
    allowances,
    deductions,
    commissionTableId: s?.commissionTableId ?? null,
  }
}

@Injectable()
export class EmployeesService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  async list(
    branchId: string,
    q: { q?: string; status?: string; payBranch?: boolean } = {},
  ): Promise<EmployeeDto[]> {
    const r = await this.pool.query(
      `${SELECT}
       WHERE e.deleted_at IS NULL
         AND ${q.payBranch ? 'e.pay_branch_id = $1' : 'EXISTS (SELECT 1 FROM employee_branches eb WHERE eb.employee_id = e.id AND eb.branch_id = $1)'}
         AND ($2::text IS NULL OR e.status = $2)
         AND ($3::text IS NULL OR bo_dau(e.code || ' ' || e.name || ' ' || COALESCE(e.phone, '')) LIKE '%' || bo_dau($3) || '%')
       ORDER BY e.status, e.code`,
      [branchId, q.status || null, q.q?.trim() || null],
    )
    return r.rows.map(toEmployee)
  }

  async get(id: string, db: Db = this.pool): Promise<EmployeeDto> {
    const r = await db.query(`${SELECT} WHERE e.id = $1 AND e.deleted_at IS NULL`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhân viên')
    return toEmployee(r.rows[0])
  }

  /** Nhân viên phải làm việc ở chi nhánh đang chọn (xem / sửa / chấm công). */
  async requireAtBranch(id: string, branchId: string, db: Db = this.pool): Promise<EmployeeDto> {
    const e = await this.get(id, db)
    if (!e.branchIds.includes(branchId) && e.payBranchId !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', `Nhân viên ${e.name} không làm việc ở chi nhánh này`)
    return e
  }

  private async check(tx: DbClient, a: AuthContext, b: EmployeeInput, id: string | null) {
    const name = b.name?.trim()
    if (!name) throw new DomainError('VALIDATION_FAILED', 'Nhập tên nhân viên')
    const payBranchId = b.payBranchId || a.branchId!
    const branchIds = [...new Set([...(b.branchIds ?? []), payBranchId])]
    const br = await tx.query(`SELECT id FROM branches WHERE id = ANY($1::uuid[])`, [branchIds])
    if (br.rowCount !== branchIds.length)
      throw new DomainError('VALIDATION_FAILED', 'Có chi nhánh không tồn tại')
    // CR-049: chỉ xếp nhân viên vào chi nhánh mình có quyền quản lý nhân viên; sửa / xóa thì phải quản lý mọi chi nhánh của họ.
    const old = id ? await this.get(id, tx) : null
    await this.perms.assertBranchScope(
      tx,
      a,
      id ? 'hr.employee.update' : 'hr.employee.create',
      branchIds,
      ...(old ? [[...new Set([...old.branchIds, old.payBranchId])]] : []),
    )
    if (b.userId) {
      const u = await tx.query(`SELECT 1 FROM users WHERE id = $1`, [b.userId])
      if (!u.rowCount) throw new DomainError('VALIDATION_FAILED', 'Tài khoản đăng nhập không tồn tại')
      // Doanh thu / hoa hồng tính theo tài khoản liên kết → tài khoản phải làm ở chi nhánh của nhân viên (không gắn tài khoản chi nhánh khác).
      if (!a.isOwner && b.userId !== old?.userId) {
        const m = await tx.query(
          `SELECT 1 FROM user_branch_roles WHERE user_id = $1 AND branch_id = ANY($2::uuid[]) LIMIT 1`,
          [b.userId, branchIds],
        )
        if (!m.rowCount)
          throw new DomainError(
            'BRANCH_SCOPE_DENIED',
            'Tài khoản đăng nhập không làm ở chi nhánh của nhân viên',
          )
      }
      const used = await tx.query<{ name: string }>(
        `SELECT name FROM employees WHERE user_id = $1 AND deleted_at IS NULL AND id IS DISTINCT FROM $2`,
        [b.userId, id],
      )
      if (used.rows[0])
        throw new DomainError(
          'DUPLICATE_VALUE',
          `Tài khoản này đã liên kết với nhân viên ${used.rows[0].name}`,
        )
    }
    if (b.attendanceCode?.trim()) {
      const d = await tx.query(
        `SELECT 1 FROM employees WHERE attendance_code = $1 AND deleted_at IS NULL AND id IS DISTINCT FROM $2`,
        [b.attendanceCode.trim(), id],
      )
      if (d.rowCount)
        throw new DomainError('DUPLICATE_VALUE', `Mã chấm công ${b.attendanceCode.trim()} đã có`)
    }
    const salary = normalizeSalary(b.salary)
    if (salary.commissionTableId) {
      const c = await tx.query(`SELECT 1 FROM commission_tables WHERE id = $1`, [salary.commissionTableId])
      if (!c.rowCount) throw new DomainError('VALIDATION_FAILED', 'Bảng hoa hồng không tồn tại')
    }
    if (b.gender && b.gender !== 'MALE' && b.gender !== 'FEMALE')
      throw new DomainError('VALIDATION_FAILED', 'Giới tính không hợp lệ')
    return {
      name,
      payBranchId,
      branchIds,
      salary,
      birthDate: checkDate(b.birthDate, 'Ngày sinh'),
      startDate: checkDate(b.startDate, 'Ngày bắt đầu làm việc'),
    }
  }

  private values(b: EmployeeInput, c: Awaited<ReturnType<EmployeesService['check']>>) {
    const t = (v: string | null | undefined) => v?.trim() || null
    return [
      t(b.attendanceCode),
      c.name,
      t(b.phone),
      t(b.idNumber),
      c.birthDate,
      b.gender ?? null,
      t(b.email),
      t(b.address),
      t(b.department),
      t(b.jobTitle),
      c.startDate,
      b.userId ?? null,
      c.payBranchId,
      b.status ?? 'ACTIVE',
      t(b.note),
      c.salary.basis,
      c.salary.baseRate,
      c.salary.standardDays,
      c.salary.overtimePerHour,
      JSON.stringify(c.salary.bonusTiers),
      JSON.stringify(c.salary.allowances),
      JSON.stringify(c.salary.deductions),
      c.salary.commissionTableId,
    ]
  }

  private async setBranches(tx: DbClient, id: string, branchIds: string[]) {
    await tx.query(`DELETE FROM employee_branches WHERE employee_id = $1`, [id])
    await tx.query(`INSERT INTO employee_branches(employee_id, branch_id) SELECT $1, unnest($2::uuid[])`, [
      id,
      branchIds,
    ])
  }

  async create(a: AuthContext, b: EmployeeInput): Promise<EmployeeDto> {
    const id = newId()
    await withTx(this.pool, async (tx) => {
      const c = await this.check(tx, a, b, null)
      const code = b.code?.trim() || (await nextCode(tx, 'employees', 'NV'))
      const dup = await tx.query(`SELECT 1 FROM employees WHERE upper(code) = upper($1)`, [code])
      if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `Mã nhân viên ${code} đã có`)
      await tx.query(
        `INSERT INTO employees(id, code, attendance_code, name, phone, id_number, birth_date, gender, email, address, department,
           job_title, start_date, user_id, pay_branch_id, status, note, salary_basis, base_rate, standard_days, overtime_per_hour,
           bonus_tiers, allowances, deductions, commission_table_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
        [id, code, ...this.values(b, c), a.userId],
      )
      await this.setBranches(tx, id, c.branchIds)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'CREATE',
        entityType: 'employee',
        entityId: id,
        entityCode: code,
        after: { ...b, salary: c.salary },
      })
    })
    return this.get(id)
  }

  async update(a: AuthContext, id: string, b: EmployeeInput): Promise<EmployeeDto> {
    const before = await this.requireAtBranch(id, a.branchId!)
    await withTx(this.pool, async (tx) => {
      await tx.query(`SELECT 1 FROM employees WHERE id = $1 FOR UPDATE`, [id])
      const c = await this.check(tx, a, b, id)
      const code = b.code?.trim() || before.code
      if (code.toUpperCase() !== before.code.toUpperCase()) {
        const dup = await tx.query(`SELECT 1 FROM employees WHERE upper(code) = upper($1) AND id <> $2`, [
          code,
          id,
        ])
        if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `Mã nhân viên ${code} đã có`)
      }
      await tx.query(
        `UPDATE employees SET code = $2, attendance_code = $3, name = $4, phone = $5, id_number = $6, birth_date = $7, gender = $8,
           email = $9, address = $10, department = $11, job_title = $12, start_date = $13, user_id = $14, pay_branch_id = $15,
           status = $16, note = $17, salary_basis = $18, base_rate = $19, standard_days = $20, overtime_per_hour = $21,
           bonus_tiers = $22, allowances = $23, deductions = $24, commission_table_id = $25, updated_at = now()
         WHERE id = $1`,
        [id, code, ...this.values(b, c)],
      )
      await this.setBranches(tx, id, c.branchIds)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'employee',
        entityId: id,
        entityCode: code,
        before,
        after: { ...b, salary: c.salary },
      })
    })
    return this.get(id)
  }

  /** Xóa = ẩn khỏi danh sách (giữ lịch sử chấm công / phiếu lương); gỡ liên kết tài khoản. Còn nợ lương thì chặn. */
  async remove(a: AuthContext, id: string, owed: string): Promise<void> {
    const before = await this.requireAtBranch(id, a.branchId!)
    await this.perms.assertBranchScope(this.pool, a, 'hr.employee.delete', [
      ...new Set([...before.branchIds, before.payBranchId]),
    ])
    if (owed !== '0')
      throw new DomainError(
        'ENTITY_IN_USE',
        `Còn ${owed}đ lương chưa trả cho ${before.name} — trả hoặc hủy bảng lương trước`,
      )
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE employees SET deleted_at = now(), user_id = NULL, status = 'INACTIVE', updated_at = now() WHERE id = $1`,
        [id],
      )
      await tx.query(`DELETE FROM work_schedules WHERE employee_id = $1 AND work_date >= current_date`, [id])
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'DELETE',
        entityType: 'employee',
        entityId: id,
        entityCode: before.code,
        before,
      })
    })
  }
}
