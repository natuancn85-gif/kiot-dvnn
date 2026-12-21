/** API Nhân viên (NV1 — CR-038): /api/v1/hr/… — hồ sơ, ca, lịch, chấm công, hoa hồng, bảng lương, trả lương. */
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import {
  ApiIdempotency,
  type AuthContext,
  CurrentAuth,
  IdempotencyKey,
  IsDecimalString,
  IsUuidStr,
  RequirePermission,
  UuidPipe,
  Trim,
} from '../platform'
import { DomainError } from '@kiot/contracts'
import { CommissionService } from './commission.service'
import { type EmployeeDto, EmployeesService, normalizeSalary } from './employees.service'
import { PayrollService } from './payroll.service'
import { TimekeepingService } from './timekeeping.service'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const opt = { nullable: true } as const

class SalaryIn {
  @ApiPropertyOptional({ enum: ['SHIFT', 'HOUR', 'STANDARD_DAY', 'FIXED'], nullable: true })
  @IsOptional()
  @IsIn(['SHIFT', 'HOUR', 'STANDARD_DAY', 'FIXED', null])
  basis?: 'SHIFT' | 'HOUR' | 'STANDARD_DAY' | 'FIXED' | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsDecimalString() baseRate?: string | null
  @ApiPropertyOptional({ type: Number, ...opt }) @IsOptional() @IsInt() @Min(1) @Max(31) standardDays?:
    number | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsDecimalString() overtimePerHour?:
    string | null
  @ApiPropertyOptional({ type: [Object], description: '[{fromRevenue, kind: PERCENT|AMOUNT, value}]' })
  @IsOptional()
  @IsArray()
  bonusTiers?: { fromRevenue: string; kind: 'PERCENT' | 'AMOUNT'; value: string }[] | null
  @ApiPropertyOptional({ type: [Object], description: '[{name, kind: PER_DAY|MONTHLY, amount}]' })
  @IsOptional()
  @IsArray()
  allowances?: { name: string; kind: 'PER_DAY' | 'MONTHLY'; amount: string }[] | null
  @ApiPropertyOptional({ type: [Object], description: '[{name, kind: LATE|EARLY|FIXED, amount}]' })
  @IsOptional()
  @IsArray()
  deductions?: { name: string; kind: 'LATE' | 'EARLY' | 'FIXED'; amount: string }[] | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsUuidStr() commissionTableId?: string | null
}

class EmployeeIn {
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(30) code?: string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(30) attendanceCode?:
    string | null
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(30) phone?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(30) idNumber?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @Matches(DATE) birthDate?: string | null
  @ApiPropertyOptional({ enum: ['MALE', 'FEMALE'], nullable: true })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', null])
  gender?: 'MALE' | 'FEMALE' | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(200) email?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(500) address?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(100) department?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(100) jobTitle?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @Matches(DATE) startDate?: string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsUuidStr() userId?: string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsUuidStr() payBranchId?: string | null
  @ApiPropertyOptional({ type: [String], ...opt })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiPropertyOptional({ type: SalaryIn, ...opt }) @IsOptional() @IsObject() salary?: SalaryIn | null
}

class EmployeeListQuery {
  @ApiPropertyOptional() @IsOptional() @IsString() q?: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE'])
  status?: string
  @ApiPropertyOptional({
    enum: ['work', 'pay'],
    description: 'Lọc theo chi nhánh làm việc (mặc định) hay chi nhánh trả lương (chi nhánh đang chọn)',
  })
  @IsOptional()
  @IsIn(['work', 'pay'])
  branchBy?: 'work' | 'pay'
}

class ShiftIn {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
  @ApiProperty({ example: '07:00' }) @Matches(CLOCK) startTime!: string
  @ApiProperty({ example: '15:00' }) @Matches(CLOCK) endTime!: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
}
class ShiftListQuery {
  @ApiPropertyOptional() @IsOptional() @IsIn(['true', 'false']) all?: string
}
class RangeQuery {
  @ApiProperty() @Matches(DATE) from!: string
  @ApiProperty() @Matches(DATE) to!: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() employeeId?: string
}
class ScheduleIn {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(500)
  @IsUuidStr({ each: true })
  employeeIds!: string[]
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(20) @IsUuidStr({ each: true }) shiftIds!: string[]
  @ApiProperty() @Matches(DATE) from!: string
  @ApiProperty() @Matches(DATE) to!: string
  @ApiPropertyOptional({ type: [Number], description: 'Lặp theo thứ: 0 = Chủ nhật … 6 = Thứ bảy', ...opt })
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  weekdays?: number[] | null
}
class IdsIn {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(5000) @IsUuidStr({ each: true }) ids!: string[]
}
class AttendanceIn {
  @ApiProperty() @IsUuidStr() employeeId!: string
  @ApiProperty() @IsUuidStr() shiftId!: string
  @ApiProperty() @Matches(DATE) workDate!: string
  @ApiProperty({ enum: ['WORKED', 'LEAVE_PAID', 'LEAVE_UNPAID'] })
  @IsIn(['WORKED', 'LEAVE_PAID', 'LEAVE_UNPAID'])
  status!: 'WORKED' | 'LEAVE_PAID' | 'LEAVE_UNPAID'
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @Matches(CLOCK) checkIn?: string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @Matches(CLOCK) checkOut?: string | null
  @ApiPropertyOptional({ type: Number, ...opt }) @IsOptional() @IsInt() @Min(0) @Max(1440) overtimeMinutes?:
    number | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class AttendanceManyIn {
  @ApiProperty({ type: [AttendanceIn] }) @IsArray() @ArrayMaxSize(2000) items!: AttendanceIn[]
}
class CommissionTableIn {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
  @ApiPropertyOptional({ type: [String], ...opt })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  branchIds?: string[] | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
  @ApiProperty({ type: [Object], description: '[{productId | categoryId, kind: PERCENT|AMOUNT, value}]' })
  @IsArray()
  @ArrayMaxSize(5000)
  items!: {
    productId?: string | null
    categoryId?: string | null
    kind: 'PERCENT' | 'AMOUNT'
    value: string
  }[]
}
class PaysheetIn {
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(200) name?:
    string | null
  @ApiProperty() @Matches(DATE) periodStart!: string
  @ApiProperty() @Matches(DATE) periodEnd!: string
  @ApiPropertyOptional({ type: [String], ...opt })
  @IsOptional()
  @IsArray()
  @IsUuidStr({ each: true })
  employeeIds?: string[] | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(1000) note?:
    string | null
}
class PaysheetListQuery {
  @ApiPropertyOptional({ description: 'Trạng thái — 1 hoặc nhiều, cách dấu phẩy: DRAFT, LOCKED, CANCELLED' })
  @IsOptional()
  @Matches(/^(DRAFT|LOCKED|CANCELLED)(,(DRAFT|LOCKED|CANCELLED)){0,2}$/)
  status?: string
  @ApiPropertyOptional({ description: 'Kỳ làm việc giao với khoảng này — từ ngày' })
  @IsOptional()
  @Matches(DATE)
  from?: string
  @ApiPropertyOptional({ description: 'Kỳ làm việc giao với khoảng này — đến ngày' })
  @IsOptional()
  @Matches(DATE)
  to?: string
}
class PayslipIn {
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsDecimalString() extraBonus?: string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsDecimalString() extraDeduction?:
    string | null
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
}
class PayItemIn {
  @ApiProperty() @IsUuidStr() payslipId!: string
  @ApiProperty() @IsDecimalString() amount!: string
}
class PayIn {
  @ApiProperty() @IsUuidStr() fundId!: string
  @ApiPropertyOptional({ enum: ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] })
  @IsOptional()
  @IsIn(['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'])
  method?: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'QR'
  @ApiPropertyOptional({ type: String, ...opt }) @IsOptional() @IsString() @MaxLength(500) note?:
    string | null
  @ApiProperty({ type: [PayItemIn] }) @IsArray() @ArrayMaxSize(500) items!: PayItemIn[]
}

/** CR-050 (KiotViet · Nhân viên): "Chỉ xem thông tin của mình", "Xem / Sửa thiết lập lương". */
const ownOnly = (a: AuthContext) => !a.isOwner && a.permissions.has('hr.employee.own_only')
const canEditSalary = (a: AuthContext) => a.isOwner || a.permissions.has('hr.employee.salary_edit')
function hideSalary(a: AuthContext, e: EmployeeDto): EmployeeDto {
  if (a.isOwner || (a.permissions.has('hr.employee.salary_view') && (!ownOnly(a) || e.userId === a.userId)))
    return e
  return { ...e, salary: { ...normalizeSalary(null), commissionTableId: null, commissionTableName: null } }
}

@ApiTags('hr')
@ApiBearerAuth()
@Controller('api/v1/hr')
export class HrController {
  constructor(
    private readonly employees: EmployeesService,
    private readonly time: TimekeepingService,
    private readonly commission: CommissionService,
    private readonly payroll: PayrollService,
  ) {}

  // ───────────── Nhân viên ─────────────
  @Get('employees')
  @RequirePermission('hr.employee.view')
  async listEmployees(@CurrentAuth() a: AuthContext, @Query() q: EmployeeListQuery) {
    const items = await this.employees.list(a.branchId!, { ...q, payBranch: q.branchBy === 'pay' })
    return {
      items: items.map((e) => hideSalary(a, e)),
      nextCursor: null,
    }
  }

  @Get('employees/:id')
  @RequirePermission('hr.employee.view')
  async getEmployee(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const e = await this.employees.requireAtBranch(id, a.branchId!)
    return hideSalary(a, e)
  }

  @Post('employees')
  @RequirePermission('hr.employee.create')
  async createEmployee(@CurrentAuth() a: AuthContext, @Body() b: EmployeeIn) {
    // CR-050: không có quyền "Sửa thiết lập lương" → nhân viên mới chưa có thiết lập lương.
    return hideSalary(a, await this.employees.create(a, canEditSalary(a) ? b : { ...b, salary: null }))
  }

  @Put('employees/:id')
  @RequirePermission('hr.employee.update')
  async updateEmployee(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: EmployeeIn,
  ) {
    // CR-050: không có quyền "Sửa thiết lập lương" → giữ nguyên thiết lập lương cũ.
    const input = canEditSalary(a)
      ? b
      : { ...b, salary: (await this.employees.requireAtBranch(id, a.branchId!)).salary }
    return hideSalary(a, await this.employees.update(a, id, input))
  }

  @Delete('employees/:id')
  @HttpCode(204)
  @RequirePermission('hr.employee.delete')
  async removeEmployee(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.employees.requireAtBranch(id, a.branchId!)
    const { owed } = await this.payroll.employeeSlips(id)
    await this.employees.remove(a, id, owed)
  }

  /** Phiếu lương của nhân viên (tab "Phiếu lương" / "Nợ lương"). */
  @Get('employees/:id/payslips')
  @RequirePermission('hr.paysheet.view')
  async employeePayslips(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const e = await this.employees.requireAtBranch(id, a.branchId!)
    if (ownOnly(a) && e.userId !== a.userId)
      throw new DomainError('PERMISSION_DENIED', 'Bạn chỉ được xem phiếu lương của mình')
    return this.payroll.employeeSlips(id)
  }

  // ───────────── Ca làm việc ─────────────
  @Get('shifts')
  @RequirePermission('hr.timekeeping.view')
  async listShifts(@CurrentAuth() a: AuthContext, @Query() q: ShiftListQuery) {
    return { items: await this.time.shifts(a.branchId!, q.all === 'true'), nextCursor: null }
  }

  @Post('shifts')
  @RequirePermission('hr.timekeeping.create')
  createShift(@CurrentAuth() a: AuthContext, @Body() b: ShiftIn) {
    return this.time.createShift(a, b)
  }

  @Put('shifts/:id')
  @RequirePermission('hr.timekeeping.update')
  updateShift(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: ShiftIn) {
    return this.time.updateShift(a, id, b)
  }

  @Delete('shifts/:id')
  @HttpCode(204)
  @RequirePermission('hr.timekeeping.delete')
  async removeShift(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.time.removeShift(a, id)
  }

  // ───────────── Lịch làm việc ─────────────
  @Get('schedules')
  @RequirePermission('hr.timekeeping.view')
  async schedules(@CurrentAuth() a: AuthContext, @Query() q: RangeQuery) {
    const items = await this.time.schedules(a.branchId!, q)
    const mine = await this.mine(a)
    return { items: mine ? items.filter((x) => mine.has(x.employeeId)) : items, nextCursor: null }
  }

  @Post('schedules')
  @RequirePermission('hr.timekeeping.create')
  addSchedules(@CurrentAuth() a: AuthContext, @Body() b: ScheduleIn) {
    return this.time.addSchedules(a, b)
  }

  @Post('schedules/remove')
  @HttpCode(200)
  @RequirePermission('hr.timekeeping.delete')
  removeSchedules(@CurrentAuth() a: AuthContext, @Body() b: IdsIn) {
    return this.time.removeSchedules(a, b.ids)
  }

  // ───────────── Chấm công ─────────────
  @Get('attendances')
  @RequirePermission('hr.timekeeping.view')
  async attendances(@CurrentAuth() a: AuthContext, @Query() q: RangeQuery) {
    const items = await this.time.attendances(a.branchId!, q)
    const mine = await this.mine(a)
    return { items: mine ? items.filter((x) => mine.has(x.employeeId)) : items, nextCursor: null }
  }

  @Put('attendances')
  @RequirePermission('hr.timekeeping.update')
  async saveAttendance(@CurrentAuth() a: AuthContext, @Body() b: AttendanceIn) {
    await this.assertMine(a, [b.employeeId])
    return this.time.saveAttendance(a, b)
  }

  @Post('attendances/bulk')
  @HttpCode(200)
  @RequirePermission('hr.timekeeping.create')
  async saveMany(@CurrentAuth() a: AuthContext, @Body() b: AttendanceManyIn) {
    await this.assertMine(
      a,
      (b.items ?? []).map((x) => x.employeeId),
    )
    return this.time.saveMany(a, b.items)
  }

  @Delete('attendances/:id')
  @HttpCode(204)
  @RequirePermission('hr.timekeeping.delete')
  async removeAttendance(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.time.removeAttendance(a, id, await this.mine(a))
  }

  // ───────────── Hoa hồng ─────────────
  @Get('commission-tables')
  @RequirePermission('hr.commission.view')
  async commissionTables(@CurrentAuth() a: AuthContext) {
    return { items: await this.commission.list(a.branchId!), nextCursor: null }
  }

  @Get('commission-tables/:id')
  @RequirePermission('hr.commission.view')
  commissionTable(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.commission.getAt(a, id)
  }

  @Post('commission-tables')
  @RequirePermission('hr.commission.create')
  createCommission(@CurrentAuth() a: AuthContext, @Body() b: CommissionTableIn) {
    return this.commission.create(a, b)
  }

  @Put('commission-tables/:id')
  @RequirePermission('hr.commission.update')
  updateCommission(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: CommissionTableIn,
  ) {
    return this.commission.update(a, id, b)
  }

  @Delete('commission-tables/:id')
  @HttpCode(204)
  @RequirePermission('hr.commission.delete')
  async removeCommission(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.commission.remove(a, id)
  }

  // ───────────── Bảng lương ─────────────
  @Get('paysheets')
  @RequirePermission('hr.paysheet.view')
  async paysheets(@CurrentAuth() a: AuthContext, @Query() q: PaysheetListQuery) {
    return { items: await this.payroll.list(a.branchId!, q), nextCursor: null }
  }

  @Get('paysheets/:id')
  @RequirePermission('hr.paysheet.view')
  async paysheet(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const d = await this.payroll.get(id, a.branchId!)
    const mine = await this.mine(a)
    return mine ? { ...d, payslips: d.payslips.filter((p) => mine.has(p.employeeId)) } : d
  }

  /** CR-050 "Không được xem chấm công, lương của nhân viên khác": id hồ sơ nhân viên của chính mình; null = xem hết. */
  /** CR-058 (HR1): tài khoản "chỉ xem thông tin của mình" không lập / sửa / chốt / trả bảng lương (bảng lương là của nhiều người). */
  private notOwnOnly(a: AuthContext) {
    if (ownOnly(a))
      throw new DomainError(
        'PERMISSION_DENIED',
        'Tài khoản chỉ xem thông tin của mình — không thao tác được trên bảng lương',
      )
  }

  /** CR-058 (HR1): "chỉ xem thông tin của mình" → chỉ chấm công cho chính mình. */
  private async assertMine(a: AuthContext, employeeIds: string[]) {
    const mine = await this.mine(a)
    if (mine && employeeIds.some((id) => !mine.has(id)))
      throw new DomainError(
        'PERMISSION_DENIED',
        'Tài khoản chỉ xem thông tin của mình — không chấm công cho người khác',
      )
  }

  private async mine(a: AuthContext): Promise<Set<string> | null> {
    if (!ownOnly(a)) return null
    const all = await this.employees.list(a.branchId!)
    return new Set(all.filter((e) => e.userId === a.userId).map((e) => e.id))
  }

  @Post('paysheets')
  @RequirePermission('hr.paysheet.create')
  createPaysheet(@CurrentAuth() a: AuthContext, @Body() b: PaysheetIn) {
    this.notOwnOnly(a)
    return this.payroll.create(a, b)
  }

  @Post('paysheets/:id/recalc')
  @HttpCode(200)
  @RequirePermission('hr.paysheet.update')
  recalc(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    this.notOwnOnly(a)
    return this.payroll.recalc(a, id)
  }

  @Post('paysheets/:id/lock')
  @HttpCode(200)
  @RequirePermission('hr.paysheet.lock')
  lock(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    this.notOwnOnly(a)
    return this.payroll.lock(a, id)
  }

  @Post('paysheets/:id/cancel')
  @HttpCode(204)
  @RequirePermission('hr.paysheet.delete')
  async cancel(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    this.notOwnOnly(a)
    await this.payroll.cancel(a, id)
  }

  /** Trả lương: 1 phiếu chi / phiếu lương (cần thêm quyền lập phiếu chi của Sổ quỹ). */
  @Post('paysheets/:id/pay')
  @HttpCode(200)
  @RequirePermission('hr.paysheet.pay', 'cashbook.payment.create')
  @ApiIdempotency()
  pay(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Param('id', UuidPipe) id: string,
    @Body() b: PayIn,
  ) {
    this.notOwnOnly(a)
    return this.payroll.pay(a, key, id, b)
  }

  @Put('payslips/:id')
  @RequirePermission('hr.paysheet.update')
  updatePayslip(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: PayslipIn) {
    this.notOwnOnly(a)
    return this.payroll.updateSlip(a, id, b)
  }
}
