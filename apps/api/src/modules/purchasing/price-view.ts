/**
 * CR-059 — quyền "Xem và sửa giá nhập" (`purchasing.price.view`): không có quyền thì phiếu nhập / trả hàng nhập ĐÃ HOÀN THÀNH trả
 * ra không kèm số tiền (đơn giá, thành tiền, tổng, chi phí, công nợ của phiếu) — các trường tiền thành '0' và có cờ
 * `priceHidden: true` để màn hình ghi rõ. Phiếu tạm không ẩn (người lập phải thấy số mình vừa gõ để sửa tiếp).
 */
import type { AuthContext } from '../platform'

const MONEY_KEYS = new Set([
  'unitPrice',
  'lineAmount',
  'lineDiscount',
  'lineDiscountRatio',
  'allocatedDiscount',
  'allocatedCost',
  'stockValue',
  'unitCostIn',
  'totalGoods',
  'discount',
  'discountRatio',
  'totalPayable',
  'paid',
  'debt',
  'value',
  'valueRatio',
  'amount',
  'returnPrice',
  'returnValue',
  'totalReturn',
  'refundableCosts',
  'refundableCostTotal',
  'supplierPaid',
  'payable',
  'debtChange',
  'costAdjustment',
  'goods',
  'lastPrice',
  'otherCosts',
  'supplierCosts',
  'netAmount',
  'costTotal',
  'depositPaid',
])

export const seesPurchasePrice = (a: AuthContext): boolean =>
  a.isOwner || a.permissions.has('purchasing.price.view')

function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip)
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>
    // Phiếu tạm giữ nguyên số.
    if (o.status === 'DRAFT') return o
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(o))
      out[k] =
        !MONEY_KEYS.has(k) || x === null || typeof x === 'object' ? strip(x) : k === 'lastPrice' ? null : '0'
    return out
  }
  return v
}

/** Trả nguyên khi có quyền; không thì ẩn mọi trường tiền của kết quả (đệ quy) và gắn `priceHidden`. */
export function hidePurchasePrices<T>(a: AuthContext, data: T): T {
  if (seesPurchasePrice(a)) return data
  const out = strip(data)
  return (
    out && typeof out === 'object' && !Array.isArray(out) ? { ...(out as object), priceHidden: true } : out
  ) as T
}
