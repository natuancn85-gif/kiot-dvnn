/** Kiểu trả về của module Nhân viên (NV1 — CR-038): /api/v1/hr/… */
export type SalaryBasisDto = 'SHIFT' | 'HOUR' | 'STANDARD_DAY' | 'FIXED'
export interface BonusTierDto {
  fromRevenue: string
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}
export interface AllowanceDto {
  name: string
  kind: 'PER_DAY' | 'MONTHLY'
  amount: string
}
export interface DeductionDto {
  name: string
  kind: 'LATE' | 'EARLY' | 'FIXED'
  amount: string
}
export interface EmployeeSalaryDto {
  basis: SalaryBasisDto | null
  baseRate: string
  standardDays: number
  overtimePerHour: string
  bonusTiers: BonusTierDto[]
  allowances: AllowanceDto[]
  deductions: DeductionDto[]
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
export interface WorkShiftDto {
  id: string
  branchId: string
  name: string
  startTime: string
  endTime: string
  minutes: number
  status: 'ACTIVE' | 'INACTIVE'
}
export interface WorkScheduleDto {
  id: string
  employeeId: string
  shiftId: string
  workDate: string
}
export type AttendanceStatusDto = 'WORKED' | 'LEAVE_PAID' | 'LEAVE_UNPAID'
export interface AttendanceDto {
  id: string
  employeeId: string
  shiftId: string
  workDate: string
  status: AttendanceStatusDto
  checkIn: string | null
  checkOut: string | null
  workedMinutes: number
  lateMinutes: number
  earlyMinutes: number
  overtimeMinutes: number
  note: string | null
}
export interface CommissionItemDto {
  id: string
  productId: string | null
  productCode: string | null
  productName: string | null
  categoryId: string | null
  categoryName: string | null
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}
export interface CommissionTableDto {
  id: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  branchIds: string[] | null
  note: string | null
  itemCount: number
  employeeCount: number
  items?: CommissionItemDto[]
}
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
