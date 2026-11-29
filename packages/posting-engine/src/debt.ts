/**
 * Phân bổ công nợ dùng chung (tài liệu 06, 00 §7): khoản có (phiếu thu/chi, trả hàng, chiết khấu…)
 * trừ vào khoản nợ (hóa đơn, phiếu nhập…) CŨ NHẤT TRƯỚC. Phần không trừ hết = khoản có chưa phân bổ.
 * Hàm thuần.
 */
import { type DecimalInput, type Money, min, money, toD } from '@kiot/domain-core'

export interface OpenItem {
  docType: string
  docId: string
  /** Thời điểm chứng từ — xếp cũ trước. */
  time: Date
  /** Mã chứng từ — xếp phụ khi cùng thời điểm. */
  code: string
  remaining: DecimalInput
}
export interface DebtAllocation {
  creditDocType: string
  creditDocId: string
  debitDocType: string
  debitDocId: string
  amount: Money
}

const byAge = (a: OpenItem, b: OpenItem): number =>
  a.time.getTime() - b.time.getTime() || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)

export function allocateOldestFirst(
  debits: readonly OpenItem[],
  credits: readonly OpenItem[],
): DebtAllocation[] {
  const d = [...debits]
    .filter((x) => toD(x.remaining).gt(0))
    .sort(byAge)
    .map((x) => ({ ...x, left: toD(x.remaining) }))
  const c = [...credits]
    .filter((x) => toD(x.remaining).gt(0))
    .sort(byAge)
    .map((x) => ({ ...x, left: toD(x.remaining) }))
  const out: DebtAllocation[] = []
  let i = 0
  let j = 0
  while (i < d.length && j < c.length) {
    const amt = min(d[i]!.left, c[j]!.left)
    out.push({
      creditDocType: c[j]!.docType,
      creditDocId: c[j]!.docId,
      debitDocType: d[i]!.docType,
      debitDocId: d[i]!.docId,
      amount: money(amt),
    })
    d[i]!.left = d[i]!.left.minus(amt)
    c[j]!.left = c[j]!.left.minus(amt)
    if (d[i]!.left.isZero()) i++
    if (c[j]!.left.isZero()) j++
  }
  return out
}
