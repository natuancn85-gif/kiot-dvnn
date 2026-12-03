/**
 * Tính giỏ hàng trên máy bán — CÙNG quy tắc với máy chủ (`POST /sales/invoices/quote`, S11) và cùng hàm `computeInvoice`
 * (domain-core): giá theo bảng giá, giảm giá dòng / hóa đơn (VNĐ hoặc %), thuế theo thiết lập, thu khác, làm tròn tiền mặt.
 * Không viết phép tính tiền riêng ở giao diện (04 C1, 12 §1.2).
 */
import {
  type CashRounding,
  type Decimal,
  GENERAL_PRICE_BOOK,
  type InvoiceQuote,
  computeInvoice,
  money,
  roundMoney,
  toD,
} from '@kiot/domain-core'
import type { Catalog, PosProduct } from './catalog'
import type { DraftInvoice, DraftLine } from './db'

export type TaxMode = 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'

export interface CartLineView {
  line: DraftLine
  product: PosProduct | undefined
  basePrice: string
  unitPrice: string
  lineAmount: string
  lineDiscount: string
  grossAmount: string
  /** Tồn kho hiện có (đơn vị của dòng, theo đệm) — chỉ để hiện. */
  onHand: string
  outsideBook: boolean
  /** Thuế suất dòng đã dùng (%) — hóa đơn offline gửi kèm (S19). */
  vatRate: string
}
export interface CartSurcharge {
  surchargeTypeId: string
  name: string
  amount: string
  manual: boolean
}
export interface CartView {
  taxMode: TaxMode
  /** Làm tròn tiền mặt đã áp — hóa đơn offline gửi kèm (S19). */
  cashRounding: CashRounding
  bookId: string
  lines: CartLineView[]
  surcharges: CartSurcharge[]
  quote: InvoiceQuote
  /** Lỗi chặn thanh toán (hàng ngừng bán, ngoài bảng giá bị cấm, giảm giá vượt quyền…). */
  errors: string[]
  warnings: string[]
}

/**
 * Giảm giá dòng thực áp. Ô "Giá bán" (KV-008, như KiotViet): giảm = round((đơn giá − giá bán) × SL), giá bán ≥ đơn giá → 0;
 * đổi SL / đơn giá tự tính lại. Không có giá bán → theo ô giảm giá (VNĐ cả dòng hoặc %).
 */
export function lineDiscountOf(
  l: Pick<DraftLine, 'qty' | 'discount' | 'discountIsRatio' | 'salePrice'>,
  unitPrice: string,
): { amount: string } | { ratio: string } | null {
  if (l.salePrice !== undefined && l.salePrice !== '') {
    const per = toD(unitPrice).minus(toD(l.salePrice))
    const qty = toD(l.qty || '0')
    if (!per.gt(0) || !qty.gt(0)) return null
    return { amount: roundMoney(per.times(qty)).toString() }
  }
  const d = toD(l.discount || '0')
  if (!d.gt(0)) return null
  return l.discountIsRatio ? { ratio: d.toString() } : { amount: d.toString() }
}

export function taxModeOf(c: Catalog): TaxMode {
  if (!c.setting<boolean>('vat_enabled')) return 'NONE'
  if (c.setting<string>('vat_method') === 'DIRECT') return 'NONE'
  return c.setting<boolean>('price_includes_vat') ? 'INCLUSIVE' : 'EXCLUSIVE'
}

export interface CartContext {
  catalog: Catalog
  bookId: string
  warehouseId: string
  /** Có trả tiền mặt → áp làm tròn tiền mặt của chi nhánh. */
  cashPayment: boolean
  permissions: ReadonlySet<string>
}

export function priceCart(d: DraftInvoice, x: CartContext): CartView {
  const c = x.catalog
  const errors: string[] = []
  const warnings: string[] = []
  const taxMode = taxModeOf(c)
  const vatDefault = toD(String(c.setting<number>('vat_default_rate')))
  const book = x.bookId === GENERAL_PRICE_BOOK ? undefined : c.priceBooks.find((b) => b.id === x.bookId)
  const rows = d.lines.map((l, i) => {
    const p = c.products.get(l.productId)
    if (!p || !p.sellable) errors.push(`Dòng ${i + 1}: ${p?.code ?? 'hàng'} đã ngừng bán ở chi nhánh này`)
    const inBook = c.price(l.productId, x.bookId)
    const outsideBook = inBook === undefined && !!book
    if (outsideBook) {
      if (book!.outsideRule === 'DENY') errors.push(`${p?.code ?? ''} không có trong bảng giá ${book!.name}`)
      else warnings.push(`${p?.code ?? ''} ngoài bảng giá — dùng giá chung`)
    }
    const basePrice = inBook ?? p?.basePrice ?? '0'
    const unitPrice = l.unitPrice ?? basePrice
    if (!toD(unitPrice).eq(basePrice) && !x.permissions.has('sales.price.edit'))
      errors.push(`Bạn không được sửa giá bán (${p?.code ?? ''})`)
    if (!toD(l.qty || '0').gt(0)) errors.push(`Dòng ${i + 1}: số lượng phải > 0`)
    const vatRate =
      taxMode === 'NONE'
        ? toD(0)
        : p?.vatRateSale !== null && p?.vatRateSale !== undefined
          ? toD(p.vatRateSale)
          : vatDefault
    const disc = lineDiscountOf(l, unitPrice)
    return { l, p, basePrice, unitPrice, vatRate, disc, outsideBook }
  })
  const cashRounding: CashRounding = x.cashPayment
    ? (c.setting<CashRounding>('cash_rounding') ?? 'NONE')
    : 'NONE'
  const docDisc = toD(d.discount || '0')
  const calc = (surcharges: Decimal[]) =>
    computeInvoice({
      lines: rows.map((r) => ({
        qty: toD(r.l.qty || '0').gt(0) ? r.l.qty : '0',
        unitPrice: r.unitPrice,
        ...(r.disc
          ? 'ratio' in r.disc
            ? { lineDiscountRatio: r.disc.ratio }
            : { lineDiscount: r.disc.amount }
          : {}),
        vatRate: r.vatRate,
      })),
      ...(docDisc.gt(0) ? (d.discountIsRatio ? { discountRatio: docDisc } : { discount: docDisc }) : {}),
      surcharges,
      taxMode,
      cashRounding,
    })
  const pre = calc([])
  const surcharges: CartSurcharge[] = (d.surcharges ?? []).flatMap((s) => {
    const t = c.surchargeTypes.find((y) => y.id === s.surchargeTypeId)
    if (!t) return []
    const manual = t.value === null && t.valueRatio === null
    const amount =
      t.value !== null
        ? money(t.value)
        : t.valueRatio !== null
          ? roundMoney(pre.grossTotal.times(t.valueRatio).div(100))
          : money(s.amount || '0')
    return [{ surchargeTypeId: t.id, name: t.name, amount: amount.toString(), manual }]
  })
  const quote = calc(surcharges.map((s) => toD(s.amount)))
  // Giới hạn giảm giá (thiết lập max_discount_ratio) khi không có quyền sales.discount.limit — như máy chủ.
  const maxRatio = toD(String(c.setting<number>('max_discount_ratio')))
  if (!x.permissions.has('sales.discount.limit') && maxRatio.lt(100)) {
    quote.lines.forEach((q, i) => {
      if (q.lineAmount.gt(0) && q.lineDiscount.div(q.lineAmount).times(100).gt(maxRatio))
        errors.push(`Dòng ${i + 1}: giảm giá vượt ${maxRatio.toString()}% cho phép`)
    })
    const base = quote.totalGoods.minus(quote.lineDiscountTotal)
    if (base.gt(0) && quote.docDiscount.div(base).times(100).gt(maxRatio))
      errors.push(`Giảm giá hóa đơn vượt ${maxRatio.toString()}% cho phép`)
  }
  const lines: CartLineView[] = rows.map((r, i) => {
    const q = quote.lines[i]!
    const onHandBase = r.p ? toD(c.onHand(x.warehouseId, r.p.baseId)) : toD(0)
    return {
      line: r.l,
      product: r.p,
      basePrice: r.basePrice,
      unitPrice: r.unitPrice,
      lineAmount: q.lineAmount.toString(),
      lineDiscount: q.lineDiscount.toString(),
      grossAmount: q.grossAmount.toString(),
      onHand: r.p ? onHandBase.div(r.p.conversionValue).toDecimalPlaces(4).toString() : '0',
      outsideBook: r.outsideBook,
      vatRate: r.vatRate.toString(),
    }
  })
  return { taxMode, cashRounding, bookId: x.bookId, lines, surcharges, quote, errors, warnings }
}

export interface PaymentInput {
  method: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET'
  amount: string
  fundId?: string
}

/** Thân lệnh `POST /sales/invoices` — máy chủ tính lại; `expectedTotal` = số khách thấy. */
export function invoiceBody(
  d: DraftInvoice,
  v: CartView,
  x: {
    warehouseId: string
    payments: PaymentInput[]
    collectOldDebt?: string
    overpayHandling?: 'CHANGE' | 'CREDIT'
    soldBy?: string
  },
) {
  const docDisc = toD(d.discount || '0')
  return {
    warehouseId: x.warehouseId,
    customerId: d.customerId,
    priceBookId: v.bookId,
    lines: d.lines.map((l, i) => {
      const disc = lineDiscountOf(l, v.lines[i]?.unitPrice ?? l.unitPrice ?? '0')
      return {
        productId: l.productId,
        qty: l.qty,
        ...(l.unitPrice !== null ? { unitPrice: l.unitPrice } : {}),
        ...(disc
          ? 'ratio' in disc
            ? { lineDiscountRatio: disc.ratio }
            : { lineDiscount: disc.amount }
          : {}),
        ...(l.note?.trim() ? { note: l.note.trim() } : {}),
      }
    }),
    ...(docDisc.gt(0) ? (d.discountIsRatio ? { discountRatio: d.discount } : { discount: d.discount }) : {}),
    surcharges: v.surcharges.map((s) => ({
      surchargeTypeId: s.surchargeTypeId,
      ...(s.manual ? { amount: s.amount } : {}),
    })),
    payments: x.payments
      .filter((p) => toD(p.amount || '0').gt(0))
      .map((p) => ({ method: p.method, amount: p.amount, ...(p.fundId ? { fundId: p.fundId } : {}) })),
    ...(x.collectOldDebt && toD(x.collectOldDebt).gt(0) ? { collectOldDebt: x.collectOldDebt } : {}),
    ...(x.overpayHandling ? { overpayHandling: x.overpayHandling } : {}),
    ...(x.soldBy ? { soldBy: x.soldBy } : {}),
    ...(d.saleChannelId ? { saleChannelId: d.saleChannelId } : {}),
    expectedTotal: v.quote.payable.toString(),
    ...(d.note ? { note: d.note } : {}),
  }
}

/** Gợi ý mệnh giá tiền khách đưa (04 C1 nghiệm thu 2): đúng số, rồi làm tròn lên theo các tờ tiền thường gặp. */
export function suggestCash(payable: string, max = 6): string[] {
  const p = toD(payable || '0')
  if (!p.gt(0)) return []
  const out = new Set<string>([p.toString()])
  for (const step of ['1000', '5000', '10000', '20000', '50000', '100000', '200000', '500000']) {
    const s = toD(step)
    const v = p.div(s).ceil().times(s)
    out.add(v.toString())
  }
  return [...out].sort((a, b) => toD(a).comparedTo(toD(b))).slice(0, max)
}
