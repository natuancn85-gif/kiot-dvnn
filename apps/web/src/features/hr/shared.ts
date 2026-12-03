/** Dùng chung các màn hình Nhân viên (NV1 — CR-038). */
import type { AttendanceStatusDto, EmployeeDto, SalaryBasisDto, WorkShiftDto } from '@kiot/api-client'
import { api } from '../../lib/api'

export const BASIS_LABEL: Record<SalaryBasisDto, string> = {
  SHIFT: 'Theo ca',
  HOUR: 'Theo giờ',
  STANDARD_DAY: 'Theo ngày công chuẩn',
  FIXED: 'Cố định',
}
export const BASIS_UNIT: Record<SalaryBasisDto, string> = {
  SHIFT: '/ ca',
  HOUR: '/ giờ',
  STANDARD_DAY: '/ tháng',
  FIXED: '/ kỳ lương',
}
export const ATT_LABEL: Record<AttendanceStatusDto, string> = {
  WORKED: 'Đi làm',
  LEAVE_PAID: 'Nghỉ có phép',
  LEAVE_UNPAID: 'Nghỉ không phép',
}
export const SHEET_STATUS: Record<
  string,
  { label: string; tone?: 'success' | 'danger' | 'warning' | 'info' }
> = {
  DRAFT: { label: 'Tạm tính', tone: 'warning' },
  LOCKED: { label: 'Đã chốt lương', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
}
export const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

/** "YYYY-MM-DD" theo giờ máy (người dùng). */
export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export function addDays(s: string, n: number): string {
  const [y, m, d] = s.split('-').map((x) => Number.parseInt(x, 10)) as [number, number, number]
  return ymd(new Date(y, m - 1, d + n))
}
/** Thứ Hai của tuần chứa ngày s. */
export function mondayOf(s: string): string {
  const [y, m, d] = s.split('-').map((x) => Number.parseInt(x, 10)) as [number, number, number]
  const wd = new Date(y, m - 1, d).getDay()
  return addDays(s, wd === 0 ? -6 : 1 - wd)
}
export function weekdayOf(s: string): number {
  const [y, m, d] = s.split('-').map((x) => Number.parseInt(x, 10)) as [number, number, number]
  return new Date(y, m - 1, d).getDay()
}
export const dm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`
export const dmy = (s: string | null) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '')

/** 135 → "2 giờ 15 phút". */
export function minutesText(m: number): string {
  if (!m) return '0'
  const h = Math.floor(m / 60)
  const r = m % 60
  return [h ? `${h} giờ` : '', r ? `${r} phút` : ''].filter(Boolean).join(' ')
}

export const loadEmployees = (status: string = 'ACTIVE') =>
  api.get<{ items: EmployeeDto[] }>('/api/v1/hr/employees', status ? { status } : {}).then((r) => r.items)
export const loadShifts = (all = false) =>
  api.get<{ items: WorkShiftDto[] }>('/api/v1/hr/shifts', all ? { all: 'true' } : {}).then((r) => r.items)
