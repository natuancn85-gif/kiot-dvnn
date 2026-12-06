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
  activePromotions,
  applyPromotions,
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
  /** Gói 2: khuyến mại áp cho dòng (giảm giá / quà tặng) + tên để hiện. */
  promotionId: string | null
  promotionName: string | null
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
  /** Gói 2: dòng tặng do khuyến mại (0đ, không sửa được) — nằm sau các dòng giỏ trong `quote.lines`. */
  gifts: CartLineView[]
  /** Gói 2: chương trình đã áp; khuyến mại của giảm giá hóa đơn. */
  promotions: { id: string; code: string; name: string }[]
  docPromotionId: string | null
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
  /** Giờ tính khuyến mại (mặc định bây giờ). */
  now?: Date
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
    if (
      !toD(unitPrice).eq(basePrice) &&
      !x.permissions.has('sales.price.edit') &&
      !(l.orderPrice !== undefined && toD(unitPrice).eq(l.orderPrice))
    )
      errors.push(`Bạn không được sửa giá bán (${p?.code ?? ''})`)
    if (!toD(l.qty || '0').gt(0)) errors.push(`Dòng ${i + 1}: số lượng phải > 0`)
    else if (p && !p.allowFraction && !toD(l.qty).isInteger())
      errors.push(`Dòng ${i + 1}: ${p.code} không bán số lượng lẻ — nhập số nguyên`)
    if (p?.serialTracked && c.setting<boolean>('serial_tracking_enabled')) {
      const n = l.serials?.length ?? 0
      const need = toD(l.qty || '0').times(toD(p.conversionValue || '1'))
      if (n > 0 ? !need.eq(n) : p.serialRequired)
        errors.push(`Dòng ${i + 1}: ${p.code} cần nhập đủ ${need.toString()} Serial/IMEI (đang có ${n})`)
    }
    const vatRate =
      taxMode === 'NONE'
        ? toD(0)
        : p?.vatRateSale !== null && p?.vatRateSale !== undefined
          ? toD(p.vatRateSale)
          : vatDefault
    const disc = lineDiscountOf(l, unitPrice)
    return {
      l,
      p,
      basePrice,
      unitPrice,
      vatRate,
      disc,
      outsideBook,
      promotionId: undefined as string | undefined,
    }
  })
  // Gói 2 — khuyến mại: CÙNG hàm applyPromotions với máy chủ (giảm tay thắng; dòng tặng giảm 100%).
  const docDiscIn = toD(d.discount || '0')
  const customer = d.customerId ? c.customers.get(d.customerId) : undefined
  const promos = activePromotions(c.promotions, {
    now: x.now ?? new Date(),
    branchId: c.branchId,
    customerGroupIds: customer?.groupIds ?? null,
  })
  const promo = promos.length
    ? applyPromotions(
        rows.map((r) => ({
          productId: r.l.productId,
          categoryId: r.p?.categoryId ?? '',
          qty: toD(r.l.qty || '0').gt(0) ? r.l.qty : '0',
          unitPrice: r.unitPrice,
          ...(r.disc
            ? 'ratio' in r.disc
              ? { lineDiscountRatio: r.disc.ratio }
              : { lineDiscount: r.disc.amount }
            : {}),
        })),
        promos,
        { manualDocDiscount: docDiscIn.gt(0) },
      )
    : null
  const promoName = (id: string | null | undefined) =>
    id ? (promos.find((p) => p.id === id)?.name ?? null) : null
  for (const [i, r] of rows.entries()) {
    const pl = promo?.lines[i]
    if (pl) Object.assign(r, { disc: { amount: pl.discount.toString() }, promotionId: pl.promotionId })
  }
  const giftRows = (promo?.gifts ?? []).map((g, j) => {
    const p = c.products.get(g.productId)
    const basePrice = c.price(g.productId, x.bookId) ?? p?.basePrice ?? '0'
    const vatRate =
      taxMode === 'NONE'
        ? toD(0)
        : p?.vatRateSale !== null && p?.vatRateSale !== undefined
          ? toD(p.vatRateSale)
          : vatDefault
    const l: DraftLine = {
      lineId: `gift-${j}`,
      productId: g.productId,
      qty: g.qty,
      unitPrice: null,
      discount: '100',
      discountIsRatio: true,
    }
    return {
      l,
      p,
      basePrice,
      unitPrice: basePrice,
      vatRate,
      disc: { ratio: '100' } as { amount: string } | { ratio: string } | null,
      outsideBook: false,
      promotionId: g.promotionId as string | undefined,
    }
  })
  const allRows = [...rows, ...giftRows]
  const docPromotionId = promo?.docDiscount?.promotionId ?? null
  const docDisc = promo?.docDiscount ? promo.docDiscount.amount : docDiscIn
  const docIsRatio = promo?.docDiscount ? false : !!d.discountIsRatio
  const cashRounding: CashRounding = x.cashPayment
    ? (c.setting<CashRounding>('cash_rounding') ?? 'NONE')
    : 'NONE'
  const calc = (surcharges: Decimal[]) =>
    computeInvoice({
      lines: allRows.map((r) => ({
        qty: toD(r.l.qty || '0').gt(0) ? r.l.qty : '0',
        unitPrice: r.unitPrice,
        ...(r.disc
          ? 'ratio' in r.disc
            ? { lineDiscountRatio: r.disc.ratio }
            : { lineDiscount: r.disc.amount }
          : {}),
        vatRate: r.vatRate,
      })),
      ...(docDisc.gt(0) ? (docIsRatio ? { discountRatio: docDisc } : { discount: docDisc }) : {}),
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
  // CR-057: mặc định 0 = không có quyền thì không được giảm. Giỏ mở từ phiếu đặt giữ giảm giá đã chốt (máy chủ kiểm lại).
  const maxRatio = toD(String(c.setting<number>('max_discount_ratio') ?? 0))
  const over = (m: string) =>
    maxRatio.isZero()
      ? `${m}: bạn không có quyền giảm giá`
      : `${m}: giảm giá vượt ${maxRatio.toString()}% cho phép`
  if (!x.permissions.has('sales.discount.limit') && !d.order) {
    quote.lines.forEach((q, i) => {
      if (
        !allRows[i]?.promotionId &&
        q.lineAmount.gt(0) &&
        q.lineDiscount.div(q.lineAmount).times(100).gt(maxRatio)
      )
        errors.push(over(`Dòng ${i + 1}`))
    })
    const base = quote.totalGoods.minus(quote.lineDiscountTotal)
    if (!docPromotionId && base.gt(0) && quote.docDiscount.div(base).times(100).gt(maxRatio))
      errors.push(over('Giảm giá hóa đơn'))
    // CR-054: giảm dòng + giảm hóa đơn tính gộp (như máy chủ).
    if (!errors.length && !docPromotionId && quote.totalGoods.gt(0)) {
      const manual = quote.lines.reduce(
        (t, q, i) => (allRows[i]?.promotionId ? t : t.plus(q.lineDiscount)),
        toD(quote.docDiscount),
      )
      if (manual.div(quote.totalGoods).times(100).gt(maxRatio))
        errors.push(over('Tổng giảm giá (dòng + hóa đơn)'))
    }
  }
  const views: CartLineView[] = allRows.map((r, i) => {
    const q = quote.lines[i]!

    return {
      line: r.l,
      product: r.p,
      basePrice: r.basePrice,
      unitPrice: r.unitPrice,
      lineAmount: q.lineAmount.toString(),
      lineDiscount: q.lineDiscount.toString(),
      grossAmount: q.grossAmount.toString(),
      onHand: r.p ? c.available(x.warehouseId, r.p) : '0',
      outsideBook: r.outsideBook,
      vatRate: r.vatRate.toString(),
      promotionId: r.promotionId ?? null,
      promotionName: promoName(r.promotionId),
    }
  })
  const lines = views.slice(0, rows.length)
  const gifts = views.slice(rows.length)
  return {
    taxMode,
    cashRounding,
    bookId: x.bookId,
    lines,
    gifts,
    surcharges,
    quote,
    promotions: promo?.applied ?? [],
    docPromotionId,
    errors,
    warnings,
  }
}

export interface PaymentInput {
  method: 'CASH' | 'BANK_TRANSFER' | 'CARD' | 'WALLET' | 'VOUCHER' | 'POINTS'
  amount: string
  fundId?: string
  /** Gói 2: mã voucher (chỉ khi có mạng). */
  voucherCode?: string
  /** Gói 3: số điểm đổi (chỉ khi có mạng, khách có hồ sơ). */
  points?: string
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
    /**
     * Gói 2 — hóa đơn offline: gửi luôn hiệu lực khuyến mại máy đã tính (giảm giá, dòng tặng, giảm hóa đơn) vì máy chủ
     * không tính lại. Online: chỉ gửi giỏ của thu ngân, máy chủ tự áp khuyến mại (cùng hàm) rồi so `expectedTotal`.
     */
    withPromotions?: boolean
  },
) {
  const docDisc = toD(d.discount || '0')
  const promoLines = x.withPromotions
    ? [...v.lines, ...v.gifts].flatMap((g, i) =>
        g.promotionId
          ? [
              {
                i,
                productId: g.line.productId,
                qty: g.line.qty,
                ...(i >= v.lines.length
                  ? { lineDiscountRatio: '100', note: 'Hàng tặng' }
                  : { lineDiscount: v.quote.lines[i]!.lineDiscount.toString() }),
                promotionId: g.promotionId,
              },
            ]
          : [],
      )
    : []
  const promoDoc =
    x.withPromotions && v.docPromotionId
      ? { discount: v.quote.docDiscount.toString(), promotionId: v.docPromotionId }
      : null
  return {
    warehouseId: x.warehouseId,
    customerId: d.customerId,
    ...(d.order ? { orderId: d.order.id } : {}),
    priceBookId: v.bookId,
    lines: [
      ...d.lines.map((l, i) => {
        const pl = promoLines.find((p) => p.i === i)
        if (pl) {
          const { i: _i, ...rest } = pl
          return {
            ...rest,
            ...(l.unitPrice !== null ? { unitPrice: l.unitPrice } : {}),
            ...(l.note?.trim() ? { note: l.note.trim() } : {}),
            ...(l.serials?.length ? { serials: l.serials } : {}),
          }
        }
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
          ...(l.serials?.length ? { serials: l.serials } : {}),
        }
      }),
      ...promoLines.filter((p) => p.i >= d.lines.length).map(({ i: _i, ...rest }) => rest),
    ],
    ...(promoDoc
      ? promoDoc
      : docDisc.gt(0)
        ? d.discountIsRatio
          ? { discountRatio: d.discount }
          : { discount: d.discount }
        : {}),
    surcharges: v.surcharges.map((s) => ({
      surchargeTypeId: s.surchargeTypeId,
      ...(s.manual ? { amount: s.amount } : {}),
    })),
    payments: x.payments
      .filter((p) => toD(p.amount || '0').gt(0))
      .concat(x.payments.filter((p) => p.method === 'VOUCHER' && !toD(p.amount || '0').gt(0)))
      .map((p) => ({
        method: p.method,
        amount: p.amount || '0',
        ...(p.fundId ? { fundId: p.fundId } : {}),
        ...(p.voucherCode ? { voucherCode: p.voucherCode } : {}),
        ...(p.method === 'POINTS' && p.points ? { points: p.points, amount: '0' } : {}),
      })),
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

/** Tiền đã trả ở hóa đơn cũ chuyển sang hóa đơn sửa — cắt bớt từ khoản cuối khi hóa đơn mới nhỏ hơn. */
export function carriedPayments(
  paid: { method: string; amount: string; fundId?: string }[],
  upTo: Decimal,
): PaymentInput[] {
  let left = upTo
  const out: PaymentInput[] = []
  for (const p of paid) {
    if (!left.gt(0)) break
    const a = toD(p.amount).gt(left) ? left : toD(p.amount)
    out.push({
      method: p.method as PaymentInput['method'],
      amount: a.toString(),
      ...(p.fundId ? { fundId: p.fundId } : {}),
    })
    left = left.minus(a)
  }
  return out
}
