/**
 * Nhân viên — tính chấm công và phiếu lương (NV1 — CR-038). Hàm thuần, chạy được ở trình duyệt (xem trước) và máy chủ.
 * Nghiệp vụ học theo KiotViet: lương chính theo ca / giờ / ngày công chuẩn / cố định, làm thêm giờ, thưởng theo doanh thu,
 * hoa hồng theo bảng hoa hồng, phụ cấp, giảm trừ (đi muộn, về sớm, cố định). Mọi khoản làm tròn VNĐ (nửa lên) TỪNG khoản
 * rồi mới cộng — tổng = Σ khoản đã làm tròn.
 */
import { D, type Decimal, type DecimalInput, type Money, money, sum, toD } from './decimal'

export type SalaryBasis = 'SHIFT' | 'HOUR' | 'STANDARD_DAY' | 'FIXED'
export type AttendanceStatus = 'WORKED' | 'LEAVE_PAID' | 'LEAVE_UNPAID'

export interface BonusTier {
  /** Doanh thu cá nhân từ mức này trở lên (VNĐ). */
  fromRevenue: string
  /** PERCENT: % doanh thu; AMOUNT: số tiền thưởng. */
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}
export interface Allowance {
  name: string
  /** PER_DAY: mỗi ngày công; MONTHLY: cố định mỗi kỳ lương. */
  kind: 'PER_DAY' | 'MONTHLY'
  amount: string
}
export interface Deduction {
  name: string
  /** LATE: mỗi lần đi muộn; EARLY: mỗi lần về sớm; FIXED: cố định mỗi kỳ lương. */
  kind: 'LATE' | 'EARLY' | 'FIXED'
  amount: string
}
export interface SalarySetup {
  /** null = không có lương chính (chỉ hoa hồng / thưởng…). */
  basis: SalaryBasis | null
  /** Mức lương: / ca, / giờ, / tháng (ngày công chuẩn), / kỳ (cố định). */
  baseRate: string
  /** Số ngày công chuẩn của 1 kỳ (chỉ dùng khi basis = STANDARD_DAY). */
  standardDays: number
  /** Tiền 1 giờ làm thêm (0 = không tính làm thêm). */
  overtimePerHour: string
  bonusTiers: BonusTier[]
  allowances: Allowance[]
  deductions: Deduction[]
}

export interface AttendanceEntry {
  workDate: string
  status: AttendanceStatus
  /** Phút làm việc tính lương (nghỉ có phép = độ dài ca). */
  workedMinutes: number
  lateMinutes: number
  earlyMinutes: number
  overtimeMinutes: number
}

export interface CommissionLine {
  /** Doanh thu dòng (trước thuế, đã trừ giảm giá và hàng trả). */
  revenue: string
  /** SL bán thuần (đã trừ SL trả). */
  qty: string
  /** Mức hoa hồng áp cho dòng; null = hàng không có trong bảng hoa hồng. */
  rule: { kind: 'PERCENT' | 'AMOUNT'; value: string } | null
}

export interface PayslipInput {
  setup: SalarySetup
  attendance: readonly AttendanceEntry[]
  /** Doanh thu cá nhân trong kỳ (để xét thưởng). */
  revenue: string
  commissionLines: readonly CommissionLine[]
  extraBonus?: string
  extraDeduction?: string
}

export interface PayslipAmounts {
  workShifts: number
  workDays: number
  workMinutes: number
  lateCount: number
  earlyCount: number
  overtimeMinutes: number
  baseSalary: Money
  overtimePay: Money
  bonus: Money
  commission: Money
  allowance: Money
  deduction: Money
  extraBonus: Money
  extraDeduction: Money
  /** Tổng lương = lương chính + làm thêm + thưởng + hoa hồng + phụ cấp + thưởng khác − giảm trừ − giảm trừ khác. */
  total: Money
}

const paid = (s: AttendanceStatus) => s === 'WORKED' || s === 'LEAVE_PAID'

/** "HH:MM" → phút trong ngày. Sai định dạng → lỗi. */
export function clockMinutes(hhmm: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm)
  if (!m) throw new Error(`Giờ "${hhmm}" không đúng dạng HH:MM`)
  return Number.parseInt(m[1]!, 10) * 60 + Number.parseInt(m[2]!, 10)
}

/** Độ dài ca (phút); giờ kết thúc ≤ giờ bắt đầu = ca qua đêm. */
export function shiftMinutes(start: string, end: string): number {
  const s = clockMinutes(start)
  const e = clockMinutes(end)
  return e > s ? e - s : e + 1440 - s
}

/**
 * Từ giờ vào / ra và giờ ca → phút làm, đi muộn, về sớm, làm thêm (sau giờ kết thúc ca).
 * Thiếu giờ vào hoặc ra → tính đủ ca, không muộn / sớm / làm thêm.
 */
export function attendanceMinutes(
  shift: { start: string; end: string },
  checkIn: string | null,
  checkOut: string | null,
): { workedMinutes: number; lateMinutes: number; earlyMinutes: number; overtimeMinutes: number } {
  const len = shiftMinutes(shift.start, shift.end)
  if (!checkIn || !checkOut)
    return { workedMinutes: len, lateMinutes: 0, earlyMinutes: 0, overtimeMinutes: 0 }
  const s = clockMinutes(shift.start)
  // Đặt mọi mốc trên trục tính từ giờ bắt đầu ca (ca qua đêm: giờ < bắt đầu − 4 tiếng coi là sang ngày hôm sau).
  const pos = (hhmm: string) => {
    let x = clockMinutes(hhmm) - s
    if (x < -240) x += 1440
    return x
  }
  const inAt = pos(checkIn)
  let outAt = pos(checkOut)
  if (outAt <= inAt) outAt += 1440
  return {
    workedMinutes: Math.max(0, Math.min(outAt, len) - Math.max(inAt, 0)),
    lateMinutes: Math.max(0, inAt),
    earlyMinutes: Math.max(0, len - outAt),
    overtimeMinutes: Math.max(0, outAt - len),
  }
}

/** Mức thưởng cao nhất mà doanh thu đạt (bậc có fromRevenue lớn nhất ≤ doanh thu). */
export function bonusFor(tiers: readonly BonusTier[], revenue: DecimalInput): Money {
  const r = toD(revenue)
  let best: BonusTier | null = null
  for (const t of tiers) {
    if (r.lt(t.fromRevenue)) continue
    if (!best || toD(t.fromRevenue).gt(best.fromRevenue)) best = t
  }
  if (!best || !r.gt(0)) return money(0)
  return best.kind === 'PERCENT' ? money(r.times(best.value).div(100)) : money(best.value)
}

/** Hoa hồng 1 dòng: % doanh thu dòng, hoặc số tiền × SL thuần. */
export function commissionOf(l: CommissionLine): Money {
  if (!l.rule) return money(0)
  return l.rule.kind === 'PERCENT'
    ? money(toD(l.revenue).times(l.rule.value).div(100))
    : money(toD(l.qty).times(l.rule.value))
}

export function computePayslip(p: PayslipInput): PayslipAmounts {
  const s = p.setup
  const paidRows = p.attendance.filter((a) => paid(a.status))
  const worked = p.attendance.filter((a) => a.status === 'WORKED')
  const workShifts = paidRows.length
  const workDays = new Set(paidRows.map((a) => a.workDate)).size
  const workMinutes = paidRows.reduce((t, a) => t + a.workedMinutes, 0)
  const lateCount = worked.filter((a) => a.lateMinutes > 0).length
  const earlyCount = worked.filter((a) => a.earlyMinutes > 0).length
  const overtimeMinutes = worked.reduce((t, a) => t + a.overtimeMinutes, 0)

  const rate = toD(s.baseRate || '0')
  let base: Decimal = new D(0)
  if (s.basis === 'SHIFT') base = rate.times(workShifts)
  else if (s.basis === 'HOUR') base = rate.times(workMinutes).div(60)
  else if (s.basis === 'STANDARD_DAY') base = rate.times(workDays).div(Math.max(1, s.standardDays))
  else if (s.basis === 'FIXED') base = rate
  const baseSalary = money(base)
  const overtimePay = money(
    toD(s.overtimePerHour || '0')
      .times(overtimeMinutes)
      .div(60),
  )
  const bonus = bonusFor(s.bonusTiers, p.revenue)
  const commission = money(sum(p.commissionLines.map(commissionOf)))
  const allowance = money(
    sum(
      s.allowances.map((a) =>
        a.kind === 'PER_DAY' ? money(toD(a.amount).times(workDays)) : money(a.amount),
      ),
    ),
  )
  const deduction = money(
    sum(
      s.deductions.map((d) =>
        money(
          d.kind === 'LATE'
            ? toD(d.amount).times(lateCount)
            : d.kind === 'EARLY'
              ? toD(d.amount).times(earlyCount)
              : toD(d.amount),
        ),
      ),
    ),
  )
  const extraBonus = money(p.extraBonus || '0')
  const extraDeduction = money(p.extraDeduction || '0')
  const total = money(
    baseSalary
      .plus(overtimePay)
      .plus(bonus)
      .plus(commission)
      .plus(allowance)
      .plus(extraBonus)
      .minus(deduction)
      .minus(extraDeduction),
  )
  return {
    workShifts,
    workDays,
    workMinutes,
    lateCount,
    earlyCount,
    overtimeMinutes,
    baseSalary,
    overtimePay,
    bonus,
    commission,
    allowance,
    deduction,
    extraBonus,
    extraDeduction,
    total,
  }
}
