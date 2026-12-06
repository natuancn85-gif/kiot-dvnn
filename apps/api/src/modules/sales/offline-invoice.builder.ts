/**
 * Dựng chứng từ hóa đơn OFFLINE (S19 — 12 §6.6): số tiền máy bán đã tính được ĐÓNG BĂNG — máy chủ không tính lại theo giá hiện tại,
 * chỉ chạy lại cùng hàm `computeInvoice` trên CHÍNH số liệu máy gửi để kiểm phép tính (lệch = dữ liệu hỏng → lỗi), rồi so với
 * danh mục / quyền hiện tại để gắn cờ "cần xem" (giá đổi, sửa giá không quyền, giảm giá vượt mức, vượt hạn mức nợ…) — không chặn.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type CashRounding, GENERAL_PRICE_BOOK, allocate, computeInvoice, qty, toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool } from '../../db.provider'
import { CatalogQuery, PriceQuery } from '../catalog'
import { CustomerQuery } from '../partners'
import { type AuthContext, PermissionService, SettingsService } from '../platform'
import type { SaleDoc, SaleLine } from './invoice.handler'
import { type InvoiceInput, InvoicesService, type SaleLineInput, detId, nn, s } from './invoices.service'

export type TaxMode = 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'

/** Dòng hóa đơn offline: máy gửi kèm giá đã dùng (giá bảng giá + giá bán) và thuế suất. */
export interface OfflineLineInput extends SaleLineInput {
  unitPrice: string
  basePrice: string
  vatRate: string
}
/** Thân hóa đơn offline = lệnh bán online + phần máy đã tính (`computed`) — số tiền khách đã trả theo đó. */
export interface OfflineInvoiceBody extends Omit<InvoiceInput, 'lines' | 'surcharges'> {
  lines: OfflineLineInput[]
  surcharges?: { surchargeTypeId: string; amount: string }[]
  taxMode: TaxMode
  cashRounding: CashRounding
  computed: { payable: string; total: string; preTaxTotal: string; vatTotal: string }
}

export interface ReviewReason {
  code: string
  message: string
}

@Injectable()
export class OfflineInvoiceBuilder {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly invoices: InvoicesService,
    private readonly settings: SettingsService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * Dựng SaleDoc từ hóa đơn offline. Ném DomainError khi dữ liệu hỏng (hóa đơn vào danh sách "lỗi");
   * trả `review` = lý do "cần xem" (hóa đơn vẫn ghi sổ).
   */
  async build(
    a: AuthContext,
    key: string,
    b: OfflineInvoiceBody,
    o: { cashierId: string; offline: NonNullable<SaleDoc['offline']> },
  ): Promise<{ doc: SaleDoc; review: ReviewReason[] }> {
    const branchId = a.branchId!
    const review: ReviewReason[] = []
    const flag = (code: string, message: string) => review.push({ code, message })
    if (!b.lines?.length) throw new DomainError('VALIDATION_FAILED', 'Hóa đơn offline không có dòng hàng')
    if (!['INCLUSIVE', 'EXCLUSIVE', 'NONE'].includes(b.taxMode))
      throw new DomainError('VALIDATION_FAILED', 'Kiểu thuế không hợp lệ')
    if (!['NONE', 'HUNDRED', 'THOUSAND'].includes(b.cashRounding))
      throw new DomainError('VALIDATION_FAILED', 'Kiểu làm tròn không hợp lệ')

    // Người bán lúc bán (máy giữ) — quyền xét theo người đó ở chi nhánh này.
    const u = await this.pool.query<{ is_owner: boolean }>(`SELECT is_owner FROM users WHERE id = $1`, [
      o.cashierId,
    ])
    if (!u.rows[0]) throw new DomainError('VALIDATION_FAILED', 'Thu ngân trên hóa đơn không tồn tại')
    const acc = await this.perms.branchAccess(this.pool, o.cashierId, branchId, u.rows[0].is_owner)
    if (!acc.member) flag('CASHIER_NOT_MEMBER', 'Thu ngân không thuộc chi nhánh này')
    // CR-062: hóa đơn ghi tên thu ngân KHÁC người đang gửi (máy cho phép khi người đó từng đăng nhập máy này) → quyền sửa giá /
    // giảm giá / bán nợ phải có ở CẢ HAI người. Trước đây thu ngân ghi tên quản lý vào hóa đơn offline là mượn được quyền.
    const sender =
      a.userId === o.cashierId
        ? null
        : await this.perms.branchAccess(this.pool, a.userId, branchId, a.isOwner === true)
    const can = (p: string) => acc.permissions.has(p) && (!sender || sender.permissions.has(p))

    const warehouseId = await this.invoices.defaultWarehouse(branchId, b.warehouseId)
    let customer: Awaited<ReturnType<typeof CustomerQuery.getForSale>> | null = null
    if (b.customerId) {
      customer = await CustomerQuery.getForSale(this.pool, b.customerId, branchId)
      if (customer.status !== 'ACTIVE') flag('CUSTOMER_INACTIVE', `Khách ${customer.name} đã ngừng hoạt động`)
    }

    // Kiểm phép tính: cùng hàm, cùng số liệu máy gửi → phải ra đúng số máy đã thu.
    const lines = b.lines.map((l, i) => {
      const q = qty(l.qty)
      if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải > 0`)
      const unit = toD(l.unitPrice)
      if (unit.isNegative()) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: giá âm`)
      return { l, q, unit, base: toD(l.basePrice), vatRate: toD(l.vatRate) }
    })
    const surchargeAmounts = (b.surcharges ?? []).map((x) => toD(x.amount))
    if (surchargeAmounts.some((x) => x.isNegative()))
      throw new DomainError('VALIDATION_FAILED', 'Thu khác không được âm')
    const r = computeInvoice({
      lines: lines.map((x) => ({
        qty: x.q,
        unitPrice: x.unit,
        ...(nn(x.l.lineDiscount) !== null ? { lineDiscount: x.l.lineDiscount! } : {}),
        ...(nn(x.l.lineDiscountRatio) !== null ? { lineDiscountRatio: x.l.lineDiscountRatio! } : {}),
        vatRate: x.vatRate,
      })),
      discount: nn(b.discount),
      discountRatio: nn(b.discountRatio),
      surcharges: surchargeAmounts,
      taxMode: b.taxMode,
      cashRounding: b.cashRounding,
    })
    const c = b.computed
    if (
      !r.payable.eq(toD(c.payable)) ||
      !r.total.eq(toD(c.total)) ||
      !r.preTaxTotal.eq(toD(c.preTaxTotal)) ||
      !r.vatTotal.eq(toD(c.vatTotal))
    )
      throw new DomainError(
        'VALIDATION_FAILED',
        `Số tiền trên máy (${c.payable}) không khớp cách tính (${r.payable.toString()}) — dữ liệu hỏng`,
      )

    // So với danh mục hiện tại → "cần xem" (không đổi tiền).
    let products: Awaited<ReturnType<typeof CatalogQuery.getProductsForDocument>>
    try {
      products = await CatalogQuery.getProductsForDocument(
        this.pool,
        lines.map((x) => x.l.productId),
        branchId,
      )
    } catch (e) {
      if (e instanceof DomainError)
        throw new DomainError('VALIDATION_FAILED', 'Hóa đơn có hàng không tồn tại')
      throw e
    }
    const bookId = b.priceBookId ?? GENERAL_PRICE_BOOK
    const bookPrices =
      bookId !== GENERAL_PRICE_BOOK
        ? await PriceQuery.getPrices(this.pool, bookId, [...products.keys()])
        : new Map<string, ReturnType<typeof toD>>()
    // Rà bảo mật vòng 3 (CR-047): bảng giá không áp dụng / không có quyền đổi bảng giá → "cần xem".
    const bookProblem = await this.invoices.priceBookProblem(
      { isOwner: u.rows[0].is_owner, permissions: acc.permissions, branchId, userId: o.cashierId },
      b.customerId ?? null,
      null,
      bookId,
    )
    if (bookProblem) flag('PRICE_BOOK_NOT_ALLOWED', bookProblem)
    const curTax = await this.invoices.taxMode()
    if (curTax !== b.taxMode) flag('TAX_MODE_CHANGED', 'Thiết lập thuế đã đổi trong lúc máy offline')
    const maxRatio = toD((await this.settings.get<number>('max_discount_ratio')) ?? 0)
    // CR-057: "giá gốc" do máy khai chỉ được tin khi khớp một giá hệ thống từng có (giá hiện tại hoặc lịch sử đổi giá của đúng
    // bảng giá) — không khớp = máy tự khai giá để che việc bán rẻ → báo ngay cho Chủ cửa hàng.
    const known = await this.pool.query<{ product_id: string; price: string }>(
      `SELECT product_id, price::text FROM (
         SELECT product_id, old_price AS price FROM price_history
          WHERE product_id = ANY($1::uuid[]) AND price_book_id IS NOT DISTINCT FROM $2::uuid AND old_price IS NOT NULL
         UNION
         SELECT product_id, new_price FROM price_history
          WHERE product_id = ANY($1::uuid[]) AND price_book_id IS NOT DISTINCT FROM $2::uuid
       ) x`,
      [[...products.keys()], bookId === GENERAL_PRICE_BOOK ? null : bookId],
    )
    const everPrice = (productId: string, v: ReturnType<typeof toD>) =>
      known.rows.some((k) => k.product_id === productId && toD(k.price).eq(v))
    // Khuyến mại máy khai: chỉ bỏ qua kiểm giảm giá khi đúng là chương trình của hệ thống.
    const promoIds = [
      ...new Set([b.promotionId, ...lines.map((x) => x.l.promotionId)].filter((x): x is string => !!x)),
    ].filter((x) => /^[0-9a-f-]{36}$/i.test(x))
    const promos = new Set(
      promoIds.length
        ? (
            await this.pool.query<{ id: string }>(`SELECT id FROM promotions WHERE id = ANY($1::uuid[])`, [
              promoIds,
            ])
          ).rows.map((x) => x.id)
        : [],
    )
    const isPromo = (id?: string | null) => !!id && promos.has(id)
    const noDiscount = (tag: string) =>
      maxRatio.isZero()
        ? `${tag}: giảm giá khi không có quyền`
        : `${tag}: giảm giá vượt ${maxRatio.toString()}%`
    for (const [i, x] of lines.entries()) {
      const p = products.get(x.l.productId)!
      const tag = `Dòng ${i + 1} (${p.code})`
      if (p.deleted || !p.activeInBranch || !p.allowsSale)
        flag('PRODUCT_INACTIVE', `${tag}: hàng đã ngừng bán ở chi nhánh`)
      if (!x.q.isInteger() && !p.allowFractionQty)
        flag('FRACTION_QTY', `${tag}: bán số lượng lẻ ${x.q.toString()} cho hàng không được bán lẻ số lượng`)
      const curBase = bookPrices.get(p.id) ?? p.basePrice
      if (!toD(curBase).eq(x.base)) {
        if (everPrice(p.id, x.base))
          flag('PRICE_CHANGED', `${tag}: giá đã đổi ${x.base.toString()} → ${toD(curBase).toString()}`)
        else
          flag(
            'BASE_PRICE_UNKNOWN',
            `${tag}: máy khai giá gốc ${x.base.toString()} không khớp giá nào của hệ thống (giá hiện tại ${toD(curBase).toString()}, giá bán ${x.unit.toString()})`,
          )
      }
      if (!x.unit.eq(x.base) && !can('sales.price.edit'))
        flag('PRICE_EDIT_NO_PERMISSION', `${tag}: sửa giá bán khi không có quyền`)
      const rl = r.lines[i]!
      if (
        !can('sales.discount.limit') &&
        !isPromo(x.l.promotionId) &&
        rl.lineAmount.gt(0) &&
        rl.lineDiscount.div(rl.lineAmount).times(100).gt(maxRatio)
      )
        flag('DISCOUNT_OVER_LIMIT', noDiscount(tag))
    }
    const base = r.totalGoods.minus(r.lineDiscountTotal)
    if (
      !can('sales.discount.limit') &&
      !isPromo(b.promotionId) &&
      base.gt(0) &&
      r.docDiscount.div(base).times(100).gt(maxRatio)
    )
      flag('DISCOUNT_OVER_LIMIT', noDiscount('Giảm giá hóa đơn'))
    else if (!can('sales.discount.limit') && !isPromo(b.promotionId) && r.totalGoods.gt(0)) {
      // CR-054: giảm dòng + giảm hóa đơn tính gộp (như bán online).
      const manual = r.lines.reduce(
        (t, x, i) => (isPromo(lines[i]!.l.promotionId) ? t : t.plus(x.lineDiscount)),
        toD(r.docDiscount),
      )
      if (manual.div(r.totalGoods).times(100).gt(maxRatio))
        flag('DISCOUNT_OVER_LIMIT', noDiscount('Tổng giảm giá (dòng + hóa đơn)'))
    }

    // CR-062: mã khuyến mại máy khai phải đúng mức chương trình của hệ thống lúc bán — khai mã khuyến mại (kể cả đã hết hạn)
    // cho phần giảm giá tay / hàng "tặng" tự cho là lọt mọi kiểm giảm giá ở trên.
    if (!can('sales.discount.limit')) {
      const gift = (i: number) =>
        nn(lines[i]!.l.lineDiscountRatio) !== null && toD(lines[i]!.l.lineDiscountRatio!).eq(100)
      let claimed = isPromo(b.promotionId) ? toD(r.docDiscount) : toD(0)
      const claimedGifts = new Map<string, ReturnType<typeof toD>>()
      for (const [i, x] of lines.entries()) {
        if (!isPromo(x.l.promotionId)) continue
        if (gift(i)) claimedGifts.set(x.l.productId, (claimedGifts.get(x.l.productId) ?? toD(0)).plus(x.q))
        else claimed = claimed.plus(r.lines[i]!.lineDiscount)
      }
      if (claimed.gt(0) || claimedGifts.size) {
        const sold = new Date(o.offline.deviceSoldAt)
        const real = await this.invoices.promotionAllowance(
          branchId,
          { ...b, lines: b.lines, surcharges: b.surcharges } as InvoiceInput,
          Number.isNaN(sold.getTime()) ? new Date() : sold,
        )
        if (claimed.gt(real.amount))
          flag(
            'PROMOTION_NOT_MATCHED',
            `Máy khai giảm ${claimed.toString()} đ theo khuyến mại, chương trình của hệ thống lúc bán chỉ giảm ${real.amount.toString()} đ`,
          )
        for (const [pid, q] of claimedGifts)
          if (q.gt(real.gifts.get(pid) ?? 0))
            flag(
              'PROMOTION_NOT_MATCHED',
              `Máy khai tặng ${q.toString()} ${products.get(pid)?.code ?? ''} theo khuyến mại, chương trình của hệ thống lúc bán chỉ tặng ${(real.gifts.get(pid) ?? toD(0)).toString()}`,
            )
      }
    }

    // Thu khác: loại phải còn (để ghi hoàn được hay không); số tiền giữ của máy.
    const st = (b.surcharges ?? []).length
      ? await this.pool.query<{ id: string; refundable: boolean }>(
          `SELECT id, refundable FROM surcharge_types WHERE id = ANY($1::uuid[])`,
          [(b.surcharges ?? []).map((x) => x.surchargeTypeId)],
        )
      : { rows: [] }
    const surcharges = (b.surcharges ?? []).map((x) => {
      const t = st.rows.find((y) => y.id === x.surchargeTypeId)
      if (!t) throw new DomainError('VALIDATION_FAILED', 'Loại thu khác không tồn tại')
      return { surchargeTypeId: t.id, amount: s(x.amount), refundable: t.refundable }
    })

    // Combo: thành phần theo công thức hiện tại (GĐ1 hiếm combo; đổi công thức trong lúc offline → cần xem không cần thiết).
    const combos = await CatalogQuery.getFormulas(
      this.pool,
      [...products.values()].filter((p) => p.type === 'COMBO').map((p) => p.id),
    )
    const saleLines: SaleLine[] = r.lines.map((x, i) => {
      const l = lines[i]!
      const p = products.get(l.l.productId)!
      const comps = p.type === 'COMBO' ? (combos.get(p.id) ?? []) : []
      if (p.type === 'COMBO' && !comps.length)
        throw new DomainError('VALIDATION_FAILED', `Combo ${p.code} chưa có thành phần`)
      const alloc = allocate(
        x.grossAmount,
        comps.map((cc) => cc.basePrice.times(cc.quantity)),
      )
      return {
        lineId: detId(key, i),
        productId: p.id,
        baseProductId: p.baseProductId,
        isService: p.type === 'SERVICE',
        conversionValue: s(p.conversionValue),
        qty: s(x.qty),
        baseQty: s(qty(x.qty.times(p.conversionValue))),
        basePrice: s(l.base),
        unitPrice: s(l.unit),
        lineAmount: s(x.lineAmount),
        lineDiscount: s(x.lineDiscount),
        lineDiscountRatio: nn(l.l.lineDiscount) === null ? nn(l.l.lineDiscountRatio) : null,
        allocatedDocDiscount: s(x.allocatedDocDiscount),
        netAmount: s(x.netAmount),
        vatRate: s(l.vatRate),
        preTaxAmount: s(x.preTaxAmount),
        vatAmount: s(x.vatAmount),
        grossAmount: s(x.grossAmount),
        netUnitPrice: s(x.netUnitPrice),
        note: l.l.note ?? null,
        promotionId: l.l.promotionId ?? null,
        components: comps.map((cc, j) => ({
          componentId: detId(key, `${i}:${j}`),
          productId: cc.baseProductId,
          qtyPerCombo: s(qty(cc.quantity.times(cc.conversionValue))),
          qtyBase: s(
            qty(qty(cc.quantity.times(cc.conversionValue)).times(qty(x.qty.times(p.conversionValue)))),
          ),
          allocatedAmount: s(alloc[j]!),
        })),
      }
    })

    const { pays, collect, paid, debt, change, cashGiven } = await this.invoices.settlePayments(
      branchId,
      { ...b, lines: b.lines, surcharges: b.surcharges },
      r.payable,
      !!customer,
    )
    // CR-060: tài khoản "chỉ người được chọn" — hóa đơn offline vẫn nhận (QĐ-03) nhưng gắn "cần xem" + báo Chủ cửa hàng.
    for (const p of pays) {
      if (!p.fundId || p.fundIsCash) continue
      const problem = await this.invoices.fundProblem(p.fundId, {
        userId: o.cashierId,
        isOwner: u.rows[0].is_owner,
      })
      if (problem)
        flag('FUND_NOT_ALLOWED', `Người bán không được phân quyền dùng tài khoản nhận tiền — ${problem}`)
    }
    if (!customer && debt.gt(0))
      throw new DomainError('WALKIN_DEBT_NOT_ALLOWED', 'Khách lẻ trả thiếu (QĐ-13) — dữ liệu hỏng')
    // Gói 3: tích điểm cho hóa đơn offline của khách có hồ sơ (điểm không phải tiền — máy chủ tính được).
    const earned = customer
      ? await this.invoices.earnedPoints(
          saleLines.map((x) => ({
            grossAmount: x.grossAmount,
            rewardable: products.get(x.productId)?.isRewardPoint !== false,
          })),
          r.payable,
          pays,
        )
      : null
    if (earned) for (const [i, x] of saleLines.entries()) x.pointsEarned = s(earned.lines[i]!)
    // Ghi nợ offline được (chủ dự án chốt 01/12/2026) — vượt hạn mức → cần xem, không chặn.
    if (customer && debt.gt(0) && !can('sales.invoice.debt'))
      flag('DEBT_NO_PERMISSION', 'Bán nợ khi không có quyền "Bán nợ"')
    if (customer && debt.gt(0)) {
      const chk = await CustomerQuery.checkDebtLimit(this.pool, customer.id, debt.toString())
      if (chk.exceeded) flag('DEBT_LIMIT_EXCEEDED', chk.reason ?? 'Vượt hạn mức nợ')
    }

    // CR-058 (S3 / S4): mã tham chiếu máy gửi phải có thật — không thì lỗi khóa ngoại làm hóa đơn "biến mất" (máy gửi lại mãi).
    // Sai → hóa đơn vào danh sách "Hóa đơn offline lỗi" để người xử lý thấy. Người bán khác thu ngân mà không làm ở chi nhánh
    // (gian lận hoa hồng) → ghi theo thu ngân + báo ngay.
    const isId = (x: string) => /^[0-9a-f-]{36}$/i.test(x)
    const exists = async (table: string, id: string) =>
      isId(id) && !!(await this.pool.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).rowCount
    if (bookId !== GENERAL_PRICE_BOOK && !(await exists('price_books', bookId)))
      throw new DomainError('VALIDATION_FAILED', 'Bảng giá trên hóa đơn không tồn tại')
    if (b.saleChannelId && !(await exists('sale_channels', b.saleChannelId)))
      throw new DomainError('VALIDATION_FAILED', 'Kênh bán trên hóa đơn không tồn tại')
    for (const id of new Set([b.promotionId, ...lines.map((x) => x.l.promotionId)]))
      if (id && !promos.has(id))
        throw new DomainError('VALIDATION_FAILED', 'Khuyến mại trên hóa đơn không tồn tại')
    let soldBy = b.soldBy ?? o.cashierId
    if (soldBy !== o.cashierId && !(await this.invoices.sellerInBranch(soldBy, branchId))) {
      flag('SELLER_NOT_MEMBER', 'Người bán trên hóa đơn không làm ở chi nhánh này — ghi theo thu ngân')
      soldBy = o.cashierId
    }

    if (
      sender &&
      review.some((x) =>
        [
          'PRICE_EDIT_NO_PERMISSION',
          'DISCOUNT_OVER_LIMIT',
          'DEBT_NO_PERMISSION',
          'PROMOTION_NOT_MATCHED',
        ].includes(x.code),
      )
    )
      flag(
        'SENT_BY_OTHER',
        'Hóa đơn ghi tên thu ngân khác với người gửi lên — quyền sửa giá / giảm giá / bán nợ xét theo cả hai người',
      )
    const doc: SaleDoc = {
      id: key,
      branchId,
      warehouseId,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      priceBookId: b.priceBookId && b.priceBookId !== GENERAL_PRICE_BOOK ? b.priceBookId : null,
      soldBy,
      cashierId: o.cashierId,
      deviceId: a.deviceId ?? null,
      saleChannelId: b.saleChannelId ?? null,
      taxMode: b.taxMode,
      isTaxInclusive: b.taxMode === 'INCLUSIVE',
      lines: saleLines,
      surcharges,
      totals: {
        totalGoods: s(r.totalGoods),
        lineDiscountTotal: s(r.lineDiscountTotal),
        discount: s(r.docDiscount),
        discountRatio: nn(b.discount) === null ? nn(b.discountRatio) : null,
        preTaxTotal: s(r.preTaxTotal),
        vatTotal: s(r.vatTotal),
        grossTotal: s(r.grossTotal),
        surchargeTotal: s(r.surchargeTotal),
        total: s(r.total),
        cashRounding: s(r.cashRoundingDiff),
        payable: s(r.payable),
        paid: s(paid),
        debt: s(debt),
        customerGiven: cashGiven === null ? null : s(cashGiven),
        change: s(change),
      },
      payments: pays.map((x) => ({
        method: x.method,
        fundId: x.fundId,
        fundIsCash: x.fundIsCash,
        amount: s(x.amount),
        bankRef: x.bankRef,
      })),
      collectOldDebt: s(collect),
      note: b.note ?? null,
      promotionId: b.promotionId ?? null,
      pointsEarned: earned ? s(earned.total) : '0',
      editedFromCode: null,
      clientUuid: key,
      createdBy: o.cashierId,
      source: 'offline',
      offline: o.offline,
    }
    return { doc, review }
  }
}
