/**
 * Tích điểm / đổi điểm (Gói 3 — CR-021, học theo nghiệp vụ KiotViet). Hàm thuần: máy bán hiện điểm dự kiến, máy chủ ghi sổ điểm.
 * - Tích: mỗi `earnAmount` đồng (tiền khách trả cho hàng được tích điểm, sau giảm giá) = 1 điểm; điểm nguyên, làm tròn xuống.
 *   Phần trả bằng điểm / voucher không được tích (trừ theo tỉ lệ khỏi tiền tính điểm). Điểm chia xuống dòng theo tiền dòng
 *   (để trả hàng trừ lại đúng dòng).
 * - Đổi: 1 điểm = `pointValue` đồng; tiền đổi = điểm × giá trị (VNĐ nguyên).
 */
import { type Decimal, type DecimalInput, type Money, D, roundMoney, toD } from './decimal'
import { allocate } from './amounts'

export interface LoyaltyLine {
  grossAmount: DecimalInput
  /** Hàng có tích điểm (`products.is_reward_point`). */
  rewardable: boolean
}

export function earnPoints(
  lines: readonly LoyaltyLine[],
  x: { earnAmount: DecimalInput; payable: DecimalInput; nonEarningPaid: DecimalInput },
): { total: Decimal; lines: Decimal[] } {
  const per = toD(x.earnAmount)
  const zero = { total: new D(0), lines: lines.map(() => new D(0)) }
  if (!per.gt(0)) return zero
  const gross = lines.map((l) => (l.rewardable ? D.max(toD(l.grossAmount), 0) : new D(0)))
  const rewardGross = gross.reduce((t, g) => t.plus(g), new D(0))
  const payable = toD(x.payable)
  if (!rewardGross.gt(0) || !payable.gt(0)) return zero
  // Tiền tính điểm = phần hàng tích điểm × (1 − phần trả bằng điểm / voucher trên tổng cần trả).
  const paidShare = D.max(payable.minus(toD(x.nonEarningPaid)), 0).div(payable)
  const base = D.min(rewardGross, payable).times(paidShare)
  const total = base.div(per).floor()
  if (!total.gt(0)) return zero
  // allocate làm tròn VNĐ nguyên = số nguyên → dùng được cho điểm nguyên.
  return { total, lines: allocate(total, gross).map((v) => new D(v)) }
}

/** Tiền đổi từ điểm (VNĐ nguyên). */
export function pointsToMoney(points: DecimalInput, pointValue: DecimalInput): Money {
  return roundMoney(toD(points).times(toD(pointValue)))
}
