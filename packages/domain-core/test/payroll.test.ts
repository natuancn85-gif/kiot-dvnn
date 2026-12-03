/** NV1 (CR-038) — tính chấm công + phiếu lương. */
import { describe, expect, it } from 'vitest'
import {
  type AttendanceEntry,
  type SalarySetup,
  attendanceMinutes,
  bonusFor,
  commissionOf,
  computePayslip,
  shiftMinutes,
} from '../src'

const setup = (x: Partial<SalarySetup>): SalarySetup => ({
  basis: null,
  baseRate: '0',
  standardDays: 26,
  overtimePerHour: '0',
  bonusTiers: [],
  allowances: [],
  deductions: [],
  ...x,
})
const day = (workDate: string, x: Partial<AttendanceEntry> = {}): AttendanceEntry => ({
  workDate,
  status: 'WORKED',
  workedMinutes: 480,
  lateMinutes: 0,
  earlyMinutes: 0,
  overtimeMinutes: 0,
  ...x,
})

describe('giờ ca + chấm công', () => {
  it('độ dài ca, ca qua đêm', () => {
    expect(shiftMinutes('07:00', '15:00')).toBe(480)
    expect(shiftMinutes('22:00', '06:00')).toBe(480)
    expect(() => shiftMinutes('7:00', '15:00')).toThrow()
  })
  it('đi muộn, về sớm, làm thêm', () => {
    const ca = { start: '08:00', end: '17:00' }
    expect(attendanceMinutes(ca, '08:10', '16:50')).toEqual({
      workedMinutes: 520,
      lateMinutes: 10,
      earlyMinutes: 10,
      overtimeMinutes: 0,
    })
    expect(attendanceMinutes(ca, '07:50', '18:30')).toEqual({
      workedMinutes: 540,
      lateMinutes: 0,
      earlyMinutes: 0,
      overtimeMinutes: 90,
    })
    // Thiếu giờ ra → đủ ca.
    expect(attendanceMinutes(ca, '08:30', null).workedMinutes).toBe(540)
  })
  it('ca qua đêm: ra sau nửa đêm', () => {
    expect(attendanceMinutes({ start: '22:00', end: '06:00' }, '22:15', '06:30')).toEqual({
      workedMinutes: 465,
      lateMinutes: 15,
      earlyMinutes: 0,
      overtimeMinutes: 30,
    })
  })
})

describe('phiếu lương', () => {
  it('lương theo ca: nghỉ có phép vẫn tính, nghỉ không phép không tính', () => {
    const r = computePayslip({
      setup: setup({ basis: 'SHIFT', baseRate: '200000' }),
      attendance: [
        day('2026-12-01'),
        day('2026-12-02', { status: 'LEAVE_PAID' }),
        day('2026-12-03', { status: 'LEAVE_UNPAID' }),
      ],
      revenue: '0',
      commissionLines: [],
    })
    expect(r.workShifts).toBe(2)
    expect(r.baseSalary.toString()).toBe('400000')
    expect(r.total.toString()).toBe('400000')
  })
  it('lương theo giờ làm tròn VNĐ nửa lên', () => {
    const r = computePayslip({
      setup: setup({ basis: 'HOUR', baseRate: '25001' }),
      attendance: [day('2026-12-01', { workedMinutes: 90 })],
      revenue: '0',
      commissionLines: [],
    })
    // 25.001 × 1,5 = 37.501,5 → 37.502
    expect(r.baseSalary.toString()).toBe('37502')
  })
  it('ngày công chuẩn: 2 ca cùng ngày = 1 ngày công', () => {
    const r = computePayslip({
      setup: setup({ basis: 'STANDARD_DAY', baseRate: '7800000', standardDays: 26 }),
      attendance: [day('2026-12-01'), day('2026-12-01'), day('2026-12-02')],
      revenue: '0',
      commissionLines: [],
    })
    expect(r.workDays).toBe(2)
    expect(r.baseSalary.toString()).toBe('600000')
  })
  it('đủ các khoản: làm thêm, thưởng bậc, hoa hồng, phụ cấp, giảm trừ, khoản khác', () => {
    const r = computePayslip({
      setup: setup({
        basis: 'FIXED',
        baseRate: '5000000',
        overtimePerHour: '30000',
        bonusTiers: [
          { fromRevenue: '10000000', kind: 'AMOUNT', value: '200000' },
          { fromRevenue: '20000000', kind: 'PERCENT', value: '2' },
        ],
        allowances: [
          { name: 'Ăn trưa', kind: 'PER_DAY', amount: '30000' },
          { name: 'Xăng xe', kind: 'MONTHLY', amount: '300000' },
        ],
        deductions: [
          { name: 'Đi muộn', kind: 'LATE', amount: '20000' },
          { name: 'Về sớm', kind: 'EARLY', amount: '10000' },
          { name: 'Đồng phục', kind: 'FIXED', amount: '50000' },
        ],
      }),
      attendance: [
        day('2026-12-01', { lateMinutes: 5, overtimeMinutes: 90 }),
        day('2026-12-02', { lateMinutes: 12, earlyMinutes: 3 }),
        day('2026-12-03', { status: 'LEAVE_UNPAID', lateMinutes: 50 }),
      ],
      revenue: '25000000',
      commissionLines: [
        { revenue: '1000000', qty: '10', rule: { kind: 'PERCENT', value: '1.5' } },
        { revenue: '500000', qty: '3', rule: { kind: 'AMOUNT', value: '2000' } },
        { revenue: '900000', qty: '1', rule: null },
      ],
      extraBonus: '100000',
      extraDeduction: '20000',
    })
    expect(r.overtimePay.toString()).toBe('45000')
    expect(r.bonus.toString()).toBe('500000')
    expect(r.commission.toString()).toBe('21000')
    expect(r.allowance.toString()).toBe('360000')
    expect(r.lateCount).toBe(2)
    expect(r.deduction.toString()).toBe('100000')
    expect(r.total.toString()).toBe(
      String(5000000 + 45000 + 500000 + 21000 + 360000 + 100000 - 100000 - 20000),
    )
  })
  it('thưởng: chưa đạt bậc nào = 0; hoa hồng không có mức = 0', () => {
    expect(bonusFor([{ fromRevenue: '1000', kind: 'AMOUNT', value: '5' }], '999').toString()).toBe('0')
    expect(commissionOf({ revenue: '100', qty: '1', rule: null }).toString()).toBe('0')
  })
})
