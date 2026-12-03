/**
 * Tính tiền phiếu nhập (05 C4a "Làm tròn & phân bổ", 12 §1.2–1.3) — HÀM THUẦN, dùng chung cho xem trước và ghi sổ.
 * Thành tiền dòng = làm tròn(đơn giá × SL) TRƯỚC → trừ giảm giá dòng → phân bổ giảm giá phiếu + chi phí nhập theo
 * (thành tiền − giảm giá dòng), phần dư dồn dòng cuối có giá trị > 0 → giá trị nhập kho từng dòng.
 */
import { DomainError } from '@kiot/contracts'
import {
  type Money,
  type Qty,
  type UnitCost,
  type UnitPrice,
  allocate,
  lineAmountOf,
  min,
  money,
  qty,
  roundMoney,
  sum,
  toD,
  unitCost,
  unitPrice,
} from '@kiot/domain-core'

export interface ReceiptLineInput {
  productId: string
  qty: string
  unitPrice: string
  /** Giảm giá dòng (VNĐ) — ưu tiên nếu có cả %. */
  lineDiscount?: string | null
  /** Giảm giá dòng theo % (10 = 10%). */
  lineDiscountRatio?: string | null
  note?: string | null
  /** CR-035: Serial / IMEI (hàng theo dõi serial, chi nhánh bật). */
  serials?: string[] | null
}
export interface ReceiptCostInput {
  costTypeId: string
  value?: string | null
  /** % trên tổng tiền hàng sau giảm giá phiếu. */
  valueRatio?: string | null
}
export interface ReceiptAmountsInput {
  lines: ReceiptLineInput[]
  discount?: string | null
  discountRatio?: string | null
  costs?: ReceiptCostInput[]
  paid?: string | null
}
export interface ProductInfo {
  conversionValue: Qty
  baseProductId: string
}
export interface CostTypeInfo {
  kind: 'SUPPLIER' | 'OTHER'
  refundable: boolean
}

export interface ComputedLine {
  productId: string
  baseProductId: string
  conversionValue: Qty
  qty: Qty
  baseQty: Qty
  unitPrice: UnitPrice
  lineAmount: Money
  lineDiscount: Money
  lineDiscountRatio: string | null
  allocatedDiscount: Money
  allocatedCost: Money
  /** Giá trị nhập kho của dòng (VNĐ nguyên đồng). */
  stockValue: Money
  /** Giá nhập 1 đơn vị CƠ BẢN = giá trị ÷ SL cơ bản. */
  unitCostIn: UnitCost
  note: string | null
}
export interface ComputedCost {
  costTypeId: string
  value: Money
  valueRatio: string | null
  isSupplierExpense: boolean
  refundable: boolean
}
export interface ReceiptAmounts {
  lines: ComputedLine[]
  costs: ComputedCost[]
  /** Σ (thành tiền − giảm giá dòng). */
  totalGoods: Money
  discount: Money
  discountRatio: string | null
  supplierCosts: Money
  otherCosts: Money
  /** Cần trả NCC = tổng tiền hàng − giảm giá + chi phí trả NCC (chi phí bên khác không vào nợ NCC — 05 C4c). */
  totalPayable: Money
  paid: Money
  /** Tính vào công nợ = cần trả − đã trả (âm = trả dư, thành khoản có của NCC). */
  debt: Money
}

const pct = (base: Money, ratio: string) => roundMoney(base.times(toD(ratio)).div(100))
const nn = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? null : v)

export function computeReceipt(
  input: ReceiptAmountsInput,
  products: ReadonlyMap<string, ProductInfo>,
  costTypes: ReadonlyMap<string, CostTypeInfo>,
): ReceiptAmounts {
  if (!input.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu nhập cần ít nhất 1 dòng hàng')
  const pre = input.lines.map((l, i) => {
    const p = products.get(l.productId)
    if (!p) throw new DomainError('NOT_FOUND', 'Không tìm thấy hàng hóa', { productId: l.productId })
    const q = qty(l.qty)
    if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải > 0`)
    const price = unitPrice(l.unitPrice)
    if (price.isNegative()) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: đơn giá không được âm`)
    const lineAmount = lineAmountOf(q, price)
    const ratio = nn(l.lineDiscountRatio)
    const disc = nn(l.lineDiscount)
    let lineDiscount = disc !== null ? money(disc) : ratio !== null ? pct(lineAmount, ratio) : money(0)
    if (lineDiscount.isNegative())
      throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: giảm giá không được âm`)
    lineDiscount = min(lineDiscount, lineAmount) as Money
    return { l, p, q, price, lineAmount, lineDiscount, ratio: disc === null ? ratio : null }
  })
  const base = pre.map((x) => money(x.lineAmount.minus(x.lineDiscount)))
  const totalGoods = money(sum(base))

  const dRatio = nn(input.discountRatio)
  const dVal = nn(input.discount)
  let discount = dVal !== null ? money(dVal) : dRatio !== null ? pct(totalGoods, dRatio) : money(0)
  if (discount.isNegative()) throw new DomainError('VALIDATION_FAILED', 'Giảm giá phiếu không được âm')
  discount = min(discount, totalGoods) as Money
  const goodsAfter = money(totalGoods.minus(discount))

  const seen = new Set<string>()
  const costs: ComputedCost[] = (input.costs ?? []).map((c) => {
    const t = costTypes.get(c.costTypeId)
    if (!t)
      throw new DomainError('NOT_FOUND', 'Không tìm thấy loại chi phí nhập', { costTypeId: c.costTypeId })
    if (seen.has(c.costTypeId)) throw new DomainError('VALIDATION_FAILED', 'Chi phí nhập bị lặp')
    seen.add(c.costTypeId)
    const r = nn(c.valueRatio)
    const v = nn(c.value)
    const value = v !== null ? money(v) : r !== null ? pct(goodsAfter, r) : money(0)
    if (value.isNegative()) throw new DomainError('VALIDATION_FAILED', 'Chi phí nhập không được âm')
    return {
      costTypeId: c.costTypeId,
      value,
      valueRatio: v === null ? r : null,
      isSupplierExpense: t.kind === 'SUPPLIER',
      refundable: t.refundable,
    }
  })
  const supplierCosts = money(sum(costs.filter((c) => c.isSupplierExpense).map((c) => c.value)))
  const otherCosts = money(sum(costs.filter((c) => !c.isSupplierExpense).map((c) => c.value)))

  const allocDisc = allocate(discount, base)
  const allocCost = allocate(supplierCosts.plus(otherCosts), base)
  const lines: ComputedLine[] = pre.map((x, i) => {
    const baseQty = qty(x.q.times(x.p.conversionValue))
    const stockValue = money(base[i]!.minus(allocDisc[i]!).plus(allocCost[i]!))
    return {
      productId: x.l.productId,
      baseProductId: x.p.baseProductId,
      conversionValue: x.p.conversionValue,
      qty: x.q,
      baseQty,
      unitPrice: x.price,
      lineAmount: x.lineAmount,
      lineDiscount: x.lineDiscount,
      lineDiscountRatio: x.ratio,
      allocatedDiscount: allocDisc[i]!,
      allocatedCost: allocCost[i]!,
      stockValue,
      unitCostIn: unitCost(stockValue.div(baseQty)),
      note: x.l.note ?? null,
    }
  })
  const totalPayable = money(goodsAfter.plus(supplierCosts))
  const paid = money(nn(input.paid) ?? 0)
  if (paid.isNegative()) throw new DomainError('VALIDATION_FAILED', 'Tiền trả NCC không được âm')
  return {
    lines,
    costs,
    totalGoods,
    discount,
    discountRatio: dVal === null ? dRatio : null,
    supplierCosts,
    otherCosts,
    totalPayable,
    paid,
    debt: money(totalPayable.minus(paid)),
  }
}
