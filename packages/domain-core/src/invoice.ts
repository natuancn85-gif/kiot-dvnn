/**
 * Tính hóa đơn bán (04 C1/C2, 12 §1.3) — dùng chung máy chủ và máy bán: cùng đầu vào → cùng số đến từng đồng.
 * Dòng: thành tiền làm tròn trước → giảm giá dòng → phân bổ giảm giá hóa đơn → tách thuế từng dòng.
 * Tổng: Σ gross + thu khác → làm tròn tiền mặt (theo thiết lập chi nhánh) → khách cần trả.
 */
import { type DocumentAmounts, type LineInput, computeDocument } from './amounts'
import { type DecimalInput, type Money, money, roundMoney, sum, toD } from './decimal'
import type { TaxMode } from '@kiot/contracts'

export type CashRounding = 'NONE' | 'HUNDRED' | 'THOUSAND'

/** Làm tròn tiền mặt đến trăm / nghìn gần nhất (≥ nửa làm tròn lên). */
export function roundCash(amount: DecimalInput, mode: CashRounding): Money {
  const a = money(amount)
  if (mode === 'NONE') return a
  const step = mode === 'HUNDRED' ? 100 : 1000
  return roundMoney(a.div(step)).times(step) as Money
}

export interface InvoiceQuoteInput {
  lines: readonly LineInput[]
  discount?: DecimalInput | null
  discountRatio?: DecimalInput | null
  /** Thu khác đã tính thành tiền (VNĐ). */
  surcharges?: readonly DecimalInput[]
  taxMode: TaxMode
  /** Chỉ áp khi có thanh toán tiền mặt. */
  cashRounding?: CashRounding
}
export interface InvoiceQuote extends DocumentAmounts {
  surchargeTotal: Money
  /** gross + thu khác. */
  total: Money
  /** Chênh lệch làm tròn tiền mặt (+/−). */
  cashRoundingDiff: Money
  /** Khách cần trả = total + cashRoundingDiff. */
  payable: Money
}

export function computeInvoice(q: InvoiceQuoteInput): InvoiceQuote {
  const doc = computeDocument(q.lines, {
    ...(q.discount !== undefined && q.discount !== null && q.discount !== ''
      ? { docDiscount: q.discount }
      : {}),
    ...(q.discountRatio !== undefined && q.discountRatio !== null && q.discountRatio !== ''
      ? { docDiscountRatio: q.discountRatio }
      : {}),
    taxMode: q.taxMode,
  })
  const surchargeTotal = money(sum((q.surcharges ?? []).map((x) => toD(x))))
  const total = money(doc.grossTotal.plus(surchargeTotal))
  const payable = roundCash(total, q.cashRounding ?? 'NONE')
  return { ...doc, surchargeTotal, total, cashRoundingDiff: money(payable.minus(total)), payable }
}
