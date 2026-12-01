/**
 * Thành tiền dòng, phân bổ, tách thuế, tiền hoàn (tài liệu 12 §1.2–1.3).
 * Máy bán (kể cả offline) và máy chủ gọi cùng các hàm này → cùng giỏ hàng ra cùng số đến từng đồng.
 */
import type { TaxMode } from '@kiot/contracts'
import {
  D,
  type Decimal,
  type DecimalInput,
  type Money,
  type Qty,
  type UnitCost,
  money,
  qty,
  roundMoney,
  sum,
  toD,
  unitCost,
  min,
  max,
} from './decimal'

/**
 * Phân bổ `total` theo trọng số: làm tròn từng phần, phần chênh dồn vào **dòng cuối có trọng số > 0**.
 * Trọng số ≤ 0 nhận 0. Không có trọng số > 0 → chia đều theo số dòng (như combo "tất cả giá 0" — tài liệu 02 B7).
 * Bất biến: Σ kết quả = total.
 */
export function allocate(total: DecimalInput, weights: readonly DecimalInput[]): Money[] {
  const t = money(total)
  if (weights.length === 0) return []
  let w = weights.map((x) => max(toD(x), new D(0)))
  let sw = sum(w)
  if (sw.isZero()) {
    w = weights.map(() => new D(1))
    sw = new D(weights.length)
  }
  const out = w.map((x) => roundMoney(t.times(x).div(sw)))
  let diff: Decimal = t.minus(sum(out))
  // Dồn phần chênh vào dòng cuối có trọng số > 0. Phần chênh âm (do nhiều dòng cùng làm tròn lên) không được
  // đẩy dòng nào xuống dưới 0 → lùi dần sang các dòng có trọng số > 0 phía trước (test sinh ngẫu nhiên tìm ra ca này).
  for (let i = w.length - 1; i >= 0 && !diff.isZero(); i--) {
    if (!w[i]!.gt(0)) continue
    const cur = out[i]!
    const next = cur.plus(diff)
    if (t.gte(0) && next.lt(0)) {
      diff = next
      out[i] = money(0)
    } else {
      out[i] = money(next)
      diff = new D(0)
    }
  }
  return out
}

/** Tách thuế 1 dòng (12 §1.3). `vatRate` tính theo % (8 = 8%). */
export function splitTax(
  net: DecimalInput,
  vatRate: DecimalInput,
  mode: TaxMode,
): { preTax: Money; vat: Money; gross: Money } {
  const n = money(net)
  const r = toD(vatRate).div(100)
  if (mode === 'INCLUSIVE') {
    const preTax = roundMoney(n.div(r.plus(1)))
    return { preTax, vat: money(n.minus(preTax)), gross: n }
  }
  if (mode === 'EXCLUSIVE') {
    const vat = roundMoney(n.times(r))
    return { preTax: n, vat, gross: money(n.plus(vat)) }
  }
  return { preTax: n, vat: money(0), gross: n }
}

export interface LineInput {
  qty: DecimalInput
  unitPrice: DecimalInput
  /** Giảm giá dòng bằng tiền (ưu tiên nếu có cả 2). */
  lineDiscount?: DecimalInput
  /** Giảm giá dòng theo % (10 = 10%). */
  lineDiscountRatio?: DecimalInput
  /** Thuế suất % — bỏ qua khi taxMode = NONE. */
  vatRate?: DecimalInput
}

export interface LineAmounts {
  qty: Qty
  lineAmount: Money
  lineDiscount: Money
  allocatedDocDiscount: Money
  netAmount: Money
  preTaxAmount: Money
  vatAmount: Money
  grossAmount: Money
  /** gross ÷ qty — 6 số lẻ, dùng tính tiền hoàn. */
  netUnitPrice: UnitCost
}

/** Thành tiền dòng làm tròn trước, rồi mới trừ giảm giá (12 §1.2): 0,335 × 10.005 = 3.351,675 → 3.352. */
export function lineAmountOf(q: DecimalInput, price: DecimalInput): Money {
  return roundMoney(toD(q).times(toD(price)))
}

function lineDiscountOf(line: LineInput, lineAmount: Money): Money {
  if (line.lineDiscount !== undefined) return min(money(line.lineDiscount), lineAmount) as Money
  if (line.lineDiscountRatio !== undefined)
    return roundMoney(lineAmount.times(toD(line.lineDiscountRatio)).div(100))
  return money(0)
}

/** Tính 1 dòng khi đã biết phần giảm giá chứng từ phân bổ về dòng. */
export function computeLine(
  line: LineInput & { allocatedDocDiscount?: DecimalInput },
  taxMode: TaxMode = 'NONE',
): LineAmounts {
  const q = qty(line.qty)
  const lineAmount = lineAmountOf(q, line.unitPrice)
  const lineDiscount = lineDiscountOf(line, lineAmount)
  const allocatedDocDiscount = money(line.allocatedDocDiscount ?? 0)
  const netAmount = money(lineAmount.minus(lineDiscount).minus(allocatedDocDiscount))
  const t = splitTax(netAmount, line.vatRate ?? 0, taxMode)
  return {
    qty: q,
    lineAmount,
    lineDiscount,
    allocatedDocDiscount,
    netAmount,
    preTaxAmount: t.preTax,
    vatAmount: t.vat,
    grossAmount: t.gross,
    netUnitPrice: q.isZero() ? unitCost(0) : unitCost(t.gross.div(q)),
  }
}

export interface DocumentAmounts {
  lines: LineAmounts[]
  totalGoods: Money
  lineDiscountTotal: Money
  docDiscount: Money
  preTaxTotal: Money
  vatTotal: Money
  grossTotal: Money
}

/**
 * Tính cả chứng từ: thành tiền + giảm giá từng dòng → phân bổ giảm giá chứng từ theo (line_amount − line_discount)
 * → tách thuế từng dòng. Tổng thuế = Σ thuế dòng (không làm tròn lại ở tổng).
 */
export function computeDocument(
  lines: readonly LineInput[],
  opts: { docDiscount?: DecimalInput; docDiscountRatio?: DecimalInput; taxMode?: TaxMode } = {},
): DocumentAmounts {
  const taxMode = opts.taxMode ?? 'NONE'
  const pre = lines.map((l) => {
    const lineAmount = lineAmountOf(l.qty, l.unitPrice)
    return { lineAmount, lineDiscount: lineDiscountOf(l, lineAmount) }
  })
  const base = pre.map((p) => p.lineAmount.minus(p.lineDiscount))
  const baseTotal = money(sum(base))
  let docDiscount =
    opts.docDiscount !== undefined
      ? money(opts.docDiscount)
      : opts.docDiscountRatio !== undefined
        ? roundMoney(baseTotal.times(toD(opts.docDiscountRatio)).div(100))
        : money(0)
  docDiscount = min(docDiscount, baseTotal) as Money
  const alloc = allocate(docDiscount, base)
  const out = lines.map((l, i) =>
    computeLine(
      {
        ...l,
        lineDiscount: pre[i]!.lineDiscount,
        lineDiscountRatio: undefined,
        allocatedDocDiscount: alloc[i],
      },
      taxMode,
    ),
  )
  return {
    lines: out,
    totalGoods: money(sum(out.map((x) => x.lineAmount))),
    lineDiscountTotal: money(sum(out.map((x) => x.lineDiscount))),
    docDiscount,
    preTaxTotal: money(sum(out.map((x) => x.preTaxAmount))),
    vatTotal: money(sum(out.map((x) => x.vatAmount))),
    grossTotal: money(sum(out.map((x) => x.grossAmount))),
  }
}

export interface RefundTotals {
  qty: DecimalInput
  gross: DecimalInput
  preTax: DecimalInput
  vat: DecimalInput
  points?: DecimalInput
}
export interface RefundAmounts {
  gross: Money
  preTax: Money
  vat: Money
  points: Decimal
}

/**
 * Tiền hoàn khi trả 1 phần dòng hóa đơn (12 §1.3):
 * - thường: gross = làm tròn(SL trả × net_unit_price); preTax chia theo tỷ lệ dòng gốc; vat = gross − preTax.
 * - lần cuối (`isFinal`, trả hết phần còn lại): hoàn đúng phần còn lại từng cột → tổng qua nhiều lần = số gốc.
 * Không bao giờ hoàn quá phần còn lại.
 */
export function computeRefund(
  orig: Pick<LineAmounts, 'qty' | 'grossAmount' | 'preTaxAmount' | 'vatAmount' | 'netUnitPrice'> & {
    points?: DecimalInput
  },
  already: RefundTotals,
  qtyReturn: DecimalInput,
  isFinal: boolean,
): RefundAmounts {
  const remGross = money(orig.grossAmount.minus(toD(already.gross)))
  const remPre = money(orig.preTaxAmount.minus(toD(already.preTax)))
  const remVat = money(orig.vatAmount.minus(toD(already.vat)))
  const origPoints = toD(orig.points ?? 0)
  const remPoints = origPoints.minus(toD(already.points ?? 0))
  const remQty = orig.qty.minus(toD(already.qty))
  const q = toD(qtyReturn)
  if (isFinal || q.gte(remQty)) return { gross: remGross, preTax: remPre, vat: remVat, points: remPoints }
  const gross = min(roundMoney(q.times(orig.netUnitPrice)), remGross) as Money
  const preTax = orig.grossAmount.isZero()
    ? money(0)
    : (min(roundMoney(gross.times(orig.preTaxAmount).div(orig.grossAmount)), remPre) as Money)
  const points = orig.qty.isZero() ? new D(0) : min(q.times(origPoints).div(orig.qty).floor(), remPoints)
  return { gross, preTax, vat: money(gross.minus(preTax)), points }
}
