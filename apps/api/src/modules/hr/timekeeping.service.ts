/**
 * Ca làm việc, lịch làm việc, bảng chấm công (NV1 — CR-038, học theo KiotViet "Nhân viên → Lịch làm việc / Bảng chấm công").
 * - Ca thuộc chi nhánh (giờ bắt đầu / kết thúc dạng HH:MM, qua đêm được).
 * - Lịch: xếp nhân viên × ca × ngày; xếp nhiều ngày một lần, lặp theo thứ trong tuần.
 * - Chấm công: mỗi nhân viên × ca × ngày một dòng: Đi làm / Nghỉ có phép / Nghỉ không phép, giờ vào / ra → phút đi muộn,
 *   về sớm, làm thêm tính bằng `attendanceMinutes` (domain-core). Kỳ đã chốt lương thì không sửa chấm công được.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type AttendanceStatus, attendanceMinutes, shiftMinutes } from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, newId } from '../platform'
import { CLOCK_RE, type Db, daysBetween, eachDay, requireDate } from './common'
import { EmployeesService } from './employees.service'

export interface WorkShiftDto {
  id: string
  branchId: string
  name: string
  startTime: string
  endTime: string
  minutes: number
  status: 'ACTIVE' | 'INACTIVE'
}
export interface ScheduleDto {
  id: string
  employeeId: string
  shiftId: string
  workDate: string
}
export interface AttendanceDto {
  id: string
  employeeId: string
  shiftId: string
  workDate: string
  status: AttendanceStatus
  checkIn: string | null
  checkOut: string | null
  workedMinutes: number
  lateMinutes: number
  earlyMinutes: number
  overtimeMinutes: number
  note: string | null
}
export interface AttendanceInput {
  employeeId: string
  shiftId: string
  workDate: string
  status: AttendanceStatus
  checkIn?: string | null
  checkOut?: string | null
  /** Sửa tay phút làm thêm (bỏ trống = tính từ giờ ra). */
  overtimeMinutes?: number | null
  note?: string | null
}

const STATUSES: readonly string[] = ['WORKED', 'LEAVE_PAID', 'LEAVE_UNPAID']
const MAX_RANGE_DAYS = 92

/* eslint-disable @typescript-eslint/no-explicit-any -- dòng CSDL */
const toShift = (x: any): WorkShiftDto => ({
  id: x.id,
  branchId: x.branch_id,
  name: x.name,
  startTime: x.start_time,
  endTime: x.end_time,
  minutes: shiftMinutes(x.start_time, x.end_time),
  status: x.status,
})
const toAttendance = (x: any): AttendanceDto => ({
  id: x.id,
  employeeId: x.employee_id,
  shiftId: x.shift_id,
  workDate: x.d,
  status: x.status,
  checkIn: x.check_in ?? null,
  checkOut: x.check_out ?? null,
  workedMinutes: x.worked_minutes,
  lateMinutes: x.late_minutes,
  earlyMinutes: x.early_minutes,
  overtimeMinutes: x.overtime_minutes,
  note: x.note ?? null,
})
/* eslint-enable @typescript-eslint/no-explicit-any */

function range(from: string | undefined, to: string | undefined) {
  const a = requireDate(from, 'Từ ngày')
  const b = requireDate(to, 'Đến ngày')
  if (b < a) throw new DomainError('VALIDATION_FAILED', 'Đến ngày phải sau từ ngày')
  if (daysBetween(a, b) > MAX_RANGE_DAYS)
    throw new DomainError('VALIDATION_FAILED', `Tối đa ${MAX_RANGE_DAYS} ngày mỗi lần`)
  return { from: a, to: b }
}

@Injectable()
export class TimekeepingService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly employees: EmployeesService,
  ) {}

  // ───────────── Ca làm việc ─────────────
  async shifts(branchId: string, includeInactive = false): Promise<WorkShiftDto[]> {
    const r = await this.pool.query(
      `SELECT * FROM work_shifts WHERE branch_id = $1 AND ($2 OR status = 'ACTIVE') ORDER BY status, start_time, name`,
      [branchId, includeInactive],
    )
    return r.rows.map(toShift)
  }

  private async shift(db: Db, id: string, branchId: string): Promise<WorkShiftDto> {
    const r = await db.query(`SELECT * FROM work_shifts WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy ca làm việc')
    const s = toShift(r.rows[0])
    if (s.branchId !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', `Ca ${s.name} thuộc chi nhánh khác`)
    return s
  }

  private checkShift(b: { name: string; startTime: string; endTime: string }) {
    if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên ca')
    if (!CLOCK_RE.test(b.startTime) || !CLOCK_RE.test(b.endTime))
      throw new DomainError('VALIDATION_FAILED', 'Giờ ca dạng HH:MM')
    if (b.startTime === b.endTime)
      throw new DomainError('VALIDATION_FAILED', 'Giờ kết thúc phải khác giờ bắt đầu')
  }

  async createShift(a: AuthContext, b: { name: string; startTime: string; endTime: string }) {
    this.checkShift(b)
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO work_shifts(id, branch_id, name, start_time, end_time) VALUES ($1,$2,$3,$4,$5)`,
        [id, a.branchId, b.name.trim(), b.startTime, b.endTime],
      )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'CREATE',
        entityType: 'work_shift',
        entityId: id,
        entityCode: b.name.trim(),
        after: b,
      })
    })
    return this.shift(this.pool, id, a.branchId!)
  }

  async updateShift(
    a: AuthContext,
    id: string,
    b: { name: string; startTime: string; endTime: string; status?: 'ACTIVE' | 'INACTIVE' },
  ) {
    this.checkShift(b)
    const before = await this.shift(this.pool, id, a.branchId!)
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE work_shifts SET name = $2, start_time = $3, end_time = $4, status = $5, updated_at = now() WHERE id = $1`,
        [id, b.name.trim(), b.startTime, b.endTime, b.status ?? before.status],
      )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'work_shift',
        entityId: id,
        entityCode: b.name.trim(),
        before,
        after: b,
      })
    })
    return this.shift(this.pool, id, a.branchId!)
  }

  /** Xóa ca: đã có chấm công → chỉ ngừng dùng được; lịch tương lai của ca bị gỡ. */
  async removeShift(a: AuthContext, id: string) {
    const before = await this.shift(this.pool, id, a.branchId!)
    await withTx(this.pool, async (tx) => {
      const used = await tx.query(`SELECT 1 FROM attendances WHERE shift_id = $1 LIMIT 1`, [id])
      if (used.rowCount)
        throw new DomainError(
          'ENTITY_IN_USE',
          `Ca ${before.name} đã có chấm công — chọn "Ngừng dùng" thay vì xóa`,
        )
      await tx.query(`DELETE FROM work_schedules WHERE shift_id = $1`, [id])
      await tx.query(`DELETE FROM work_shifts WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'DELETE',
        entityType: 'work_shift',
        entityId: id,
        entityCode: before.name,
        before,
      })
    })
  }

  // ───────────── Lịch làm việc ─────────────
  async schedules(branchId: string, q: { from?: string; to?: string }): Promise<ScheduleDto[]> {
    const { from, to } = range(q.from, q.to)
    const r = await this.pool.query(
      `SELECT s.id, s.employee_id, s.shift_id, to_char(s.work_date, 'YYYY-MM-DD') AS d
         FROM work_schedules s JOIN employees e ON e.id = s.employee_id AND e.deleted_at IS NULL
        WHERE s.branch_id = $1 AND s.work_date BETWEEN $2 AND $3
        ORDER BY s.work_date, s.shift_id`,
      [branchId, from, to],
    )
    return r.rows.map((x) => ({ id: x.id, employeeId: x.employee_id, shiftId: x.shift_id, workDate: x.d }))
  }

  /**
   * Xếp lịch: mọi nhân viên × ca đã chọn, mỗi ngày trong khoảng (lọc theo thứ trong tuần nếu có — "lặp lại hàng tuần").
   * Ô đã có thì bỏ qua. Trả số ô thêm mới.
   */
  async addSchedules(
    a: AuthContext,
    b: { employeeIds: string[]; shiftIds: string[]; from: string; to: string; weekdays?: number[] | null },
  ): Promise<{ added: number }> {
    const { from, to } = range(b.from, b.to)
    if (!b.employeeIds?.length || !b.shiftIds?.length)
      throw new DomainError('VALIDATION_FAILED', 'Chọn nhân viên và ca')
    if (b.weekdays?.some((w) => !Number.isInteger(w) || w < 0 || w > 6))
      throw new DomainError('VALIDATION_FAILED', 'Thứ trong tuần từ 0 (Chủ nhật) đến 6')
    const days = eachDay(from, to).filter((d) => !b.weekdays?.length || b.weekdays.includes(d.weekday))
    for (const e of b.employeeIds) {
      const emp = await this.employees.requireAtBranch(e, a.branchId!)
      if (emp.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', `${emp.name} đã nghỉ làm`)
    }
    for (const s of b.shiftIds) {
      const sh = await this.shift(this.pool, s, a.branchId!)
      if (sh.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', `Ca ${sh.name} đã ngừng dùng`)
    }
    const rows: unknown[][] = []
    for (const e of b.employeeIds) for (const s of b.shiftIds) for (const d of days) rows.push([e, s, d.date])
    if (rows.length > 5000) throw new DomainError('VALIDATION_FAILED', 'Tối đa 5.000 ô lịch mỗi lần')
    if (!rows.length) return { added: 0 }
    return withTx(this.pool, async (tx) => {
      const r = await tx.query(
        `INSERT INTO work_schedules(id, employee_id, shift_id, branch_id, work_date, created_by)
         SELECT gen_random_uuid(), x.e, x.s, $4, x.d, $5
           FROM unnest($1::uuid[], $2::uuid[], $3::date[]) AS x(e, s, d)
         ON CONFLICT (employee_id, shift_id, work_date) DO NOTHING`,
        [rows.map((x) => x[0]), rows.map((x) => x[1]), rows.map((x) => x[2]), a.branchId, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'CREATE',
        entityType: 'work_schedule',
        after: { ...b, added: r.rowCount },
      })
      return { added: r.rowCount ?? 0 }
    })
  }

  async removeSchedules(a: AuthContext, ids: string[]): Promise<{ removed: number }> {
    if (!ids?.length) return { removed: 0 }
    return withTx(this.pool, async (tx) => {
      const r = await tx.query(`DELETE FROM work_schedules WHERE id = ANY($1::uuid[]) AND branch_id = $2`, [
        ids,
        a.branchId,
      ])
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'DELETE',
        entityType: 'work_schedule',
        before: { ids },
      })
      return { removed: r.rowCount ?? 0 }
    })
  }

  // ───────────── Chấm công ─────────────
  async attendances(branchId: string, q: { from?: string; to?: string; employeeId?: string }) {
    const { from, to } = range(q.from, q.to)
    const r = await this.pool.query(
      `SELECT t.*, to_char(t.work_date, 'YYYY-MM-DD') AS d FROM attendances t
        WHERE t.branch_id = $1 AND t.work_date BETWEEN $2 AND $3 AND ($4::uuid IS NULL OR t.employee_id = $4)
        ORDER BY t.work_date`,
      [branchId, from, to, q.employeeId ?? null],
    )
    return r.rows.map(toAttendance)
  }

  /** Kỳ lương đã chốt có gồm ngày này cho nhân viên này không → không sửa chấm công. */
  private async assertNotLocked(db: Db, employeeId: string, date: string) {
    const r = await db.query<{ code: string }>(
      `SELECT s.code FROM payslips p JOIN paysheets s ON s.id = p.paysheet_id
        WHERE p.employee_id = $1 AND s.status = 'LOCKED' AND $2::date BETWEEN s.period_start AND s.period_end LIMIT 1`,
      [employeeId, date],
    )
    if (r.rows[0])
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `Ngày ${date} thuộc bảng lương ${r.rows[0].code} đã chốt — không sửa chấm công được`,
      )
  }

  private async upsert(tx: DbClient, a: AuthContext, b: AttendanceInput): Promise<string> {
    const date = requireDate(b.workDate, 'Ngày chấm công')
    if (!STATUSES.includes(b.status))
      throw new DomainError('VALIDATION_FAILED', 'Trạng thái chấm công không hợp lệ')
    for (const [v, what] of [
      [b.checkIn, 'Giờ vào'],
      [b.checkOut, 'Giờ ra'],
    ] as const)
      if (v && !CLOCK_RE.test(v)) throw new DomainError('VALIDATION_FAILED', `${what} dạng HH:MM`)
    if (
      b.overtimeMinutes != null &&
      (!Number.isInteger(b.overtimeMinutes) || b.overtimeMinutes < 0 || b.overtimeMinutes > 1440)
    )
      throw new DomainError('VALIDATION_FAILED', 'Phút làm thêm từ 0 đến 1440')
    const emp = await this.employees.requireAtBranch(b.employeeId, a.branchId!, tx)
    const sh = await this.shift(tx, b.shiftId, a.branchId!)
    await this.assertNotLocked(tx, emp.id, date)
    const worked = b.status === 'WORKED'
    const m = worked
      ? attendanceMinutes({ start: sh.startTime, end: sh.endTime }, b.checkIn ?? null, b.checkOut ?? null)
      : {
          workedMinutes: b.status === 'LEAVE_PAID' ? sh.minutes : 0,
          lateMinutes: 0,
          earlyMinutes: 0,
          overtimeMinutes: 0,
        }
    const overtime = worked && b.overtimeMinutes != null ? b.overtimeMinutes : m.overtimeMinutes
    const r = await tx.query<{ id: string }>(
      `INSERT INTO attendances(id, employee_id, shift_id, branch_id, work_date, status, check_in, check_out, worked_minutes,
         late_minutes, early_minutes, overtime_minutes, note, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (employee_id, shift_id, work_date) DO UPDATE SET status = EXCLUDED.status, check_in = EXCLUDED.check_in,
         check_out = EXCLUDED.check_out, worked_minutes = EXCLUDED.worked_minutes, late_minutes = EXCLUDED.late_minutes,
         early_minutes = EXCLUDED.early_minutes, overtime_minutes = EXCLUDED.overtime_minutes, note = EXCLUDED.note,
         branch_id = EXCLUDED.branch_id, updated_by = EXCLUDED.updated_by, updated_at = now()
       RETURNING id`,
      [
        newId(),
        emp.id,
        sh.id,
        a.branchId,
        date,
        b.status,
        worked ? (b.checkIn ?? null) : null,
        worked ? (b.checkOut ?? null) : null,
        m.workedMinutes,
        m.lateMinutes,
        m.earlyMinutes,
        overtime,
        b.note?.trim() || null,
        a.userId,
      ],
    )
    return r.rows[0]!.id
  }

  async saveAttendance(a: AuthContext, b: AttendanceInput): Promise<AttendanceDto> {
    const id = await withTx(this.pool, async (tx) => {
      const id = await this.upsert(tx, a, b)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'attendance',
        entityId: id,
        after: b,
      })
      return id
    })
    const r = await this.pool.query(
      `SELECT t.*, to_char(t.work_date, 'YYYY-MM-DD') AS d FROM attendances t WHERE id = $1`,
      [id],
    )
    return toAttendance(r.rows[0])
  }

  /** Chấm công nhanh nhiều ô (vd. "Đi làm đủ ca" cho cả lịch trong ngày). */
  async saveMany(a: AuthContext, items: AttendanceInput[]): Promise<{ saved: number }> {
    if (!items?.length) return { saved: 0 }
    if (items.length > 2000) throw new DomainError('VALIDATION_FAILED', 'Tối đa 2.000 ô mỗi lần')
    return withTx(this.pool, async (tx) => {
      for (const it of items) await this.upsert(tx, a, it)
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'UPDATE',
        entityType: 'attendance',
        after: { count: items.length, status: items[0]!.status },
      })
      return { saved: items.length }
    })
  }

  /** Bỏ chấm công 1 ô (về "chưa chấm công"). */
  async removeAttendance(a: AuthContext, id: string, mine: Set<string> | null = null) {
    await withTx(this.pool, async (tx) => {
      const r = await tx.query(
        `SELECT employee_id, to_char(work_date, 'YYYY-MM-DD') AS d, branch_id FROM attendances WHERE id = $1 FOR UPDATE`,
        [id],
      )
      const x = r.rows[0]
      if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy dòng chấm công')
      if (x.branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Chấm công của chi nhánh khác')
      if (mine && !mine.has(x.employee_id))
        throw new DomainError(
          'PERMISSION_DENIED',
          'Tài khoản chỉ xem thông tin của mình — không xóa chấm công của người khác',
        )
      await this.assertNotLocked(tx, x.employee_id, x.d)
      await tx.query(`DELETE FROM attendances WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'DELETE',
        entityType: 'attendance',
        entityId: id,
        before: x,
      })
    })
  }
}
