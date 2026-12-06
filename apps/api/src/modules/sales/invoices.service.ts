/**
 * Hóa đơn bán (S11): tính giỏ hàng (quote) bằng domain-core, lập hóa đơn (ghi sổ qua POSTING_ENGINE), hủy (QĐ-11 = B),
 * sửa (hủy + lập lại `.01`, chuyển thanh toán sang bản mới), sao chép, danh sách, chi tiết.
 * Máy chủ tính lại mọi số; số POS hiển thị (expectedTotal) lệch → PRICE_CHANGED kèm số mới (12 §6.6).
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PaymentMethod, type PermissionKey } from '@kiot/contracts'
import {
  type CashRounding,
  type Decimal,
  D,
  GENERAL_PRICE_BOOK,
  activePromotions,
  allocate,
  applyPromotions,
  earnPoints,
  isPriceBookApplicable,
  pickPriceBook,
  pointsToMoney,
  computeInvoice,
  money,
  qty,
  roundMoney,
  toD,
} from '@kiot/domain-core'
import {
  CashQuery,
  type PostResult,
  type PostingEngine,
  serialsOfDoc,
  stableStringify,
} from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { FundsService } from '../cashbook'
import { CatalogQuery, PriceBooksService, PriceQuery, serialsForLines, productMatchSql } from '../catalog'
import { CustomerQuery } from '../partners'
import { PromotionQuery } from '../promotions'
import {
  AuditService,
  assertOwnDoc,
  assertTxnTimeChangeable,
  type AuthContext,
  POSTING_ENGINE,
  PermissionService,
  SettingsService,
  idList,
  isUuid,
  textMatchSql,
} from '../platform'
import { type SaleDoc, type SaleLine, invoiceHandler } from './invoice.handler'
import { SalesAlerts } from './sales-alerts'
import { ShiftsService } from './shifts.service'

export interface SaleLineInput {
  productId: string
  qty: string
  /** Giá bán trên dòng (trống = giá bảng giá). Khác giá bảng giá cần quyền sales.price.edit. */
  unitPrice?: string | null
  lineDiscount?: string | null
  lineDiscountRatio?: string | null
  note?: string | null
  /**
   * Gói 2: dòng do khuyến mại tạo / giảm. Máy chủ tự áp lại khuyến mại → dòng tặng (giảm 100%) gửi lên bị bỏ, giảm giá
   * khuyến mại gửi lên bị xóa rồi tính lại (sửa hóa đơn không nhân đôi quà).
   */
  promotionId?: string | null
  /** CR-035: Serial / IMEI bán ra (chi nhánh bật Serial/IMEI). */
  serials?: string[] | null
}
export interface PaymentInput {
  method: PaymentMethod
  /** Số khách đưa theo phương thức (tiền mặt có thể dư → tiền thừa). */
  amount: string
  fundId?: string | null
  bankRef?: string | null
  /** Gói 2: phương thức VOUCHER — mã voucher. */
  voucherCode?: string | null
  /** Gói 3: phương thức POINTS — số điểm đổi (số nguyên); tiền = điểm × giá trị 1 điểm. */
  points?: string | null
}
export interface InvoiceInput {
  warehouseId?: string | null
  customerId?: string | null
  priceBookId?: string | null
  soldBy?: string | null
  saleChannelId?: string | null
  /** KV-003: giờ bán do thu ngân chọn (ISO). Lệch giờ máy chủ > 60 giây → cần quyền sales.invoice.change_time. */
  saleTime?: string | null
  lines: SaleLineInput[]
  discount?: string | null
  discountRatio?: string | null
  surcharges?: { surchargeTypeId: string; amount?: string | null }[]
  payments: PaymentInput[]
  /** Chuyển khoản / thẻ trả thừa: CHANGE = trả lại (chỉ từ tiền mặt), CREDIT = ghi có cho khách. */
  overpayHandling?: 'CHANGE' | 'CREDIT'
  /** Thu thêm nợ cũ trong cùng lần thanh toán (khách có hồ sơ). */
  collectOldDebt?: string | null
  /** Số khách cần trả màn hình bán đang hiển thị — lệch → PRICE_CHANGED. */
  expectedTotal?: string | null
  note?: string | null
  /** Gói 2: giảm giá hóa đơn do khuyến mại (máy chủ tự tính lại). */
  promotionId?: string | null
  /** Gói 5 (CR-023): hóa đơn tạo từ phiếu đặt hàng — tự trừ tiền cọc (QĐ-06), cập nhật SL đã giao. */
  orderId?: string | null
}

export interface QuoteLine {
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  basePrice: string
  unitPrice: string
  lineAmount: string
  lineDiscount: string
  allocatedDocDiscount: string
  netAmount: string
  vatRate: string
  preTaxAmount: string
  vatAmount: string
  grossAmount: string
  netUnitPrice: string
  /** Gói 2: khuyến mại áp cho dòng (giảm giá hoặc dòng tặng). */
  promotionId: string | null
}
export interface QuoteResult {
  taxMode: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'
  lines: QuoteLine[]
  totalGoods: string
  lineDiscountTotal: string
  discount: string
  preTaxTotal: string
  vatTotal: string
  grossTotal: string
  surcharges: { surchargeTypeId: string; name: string; amount: string; refundable: boolean }[]
  surchargeTotal: string
  total: string
  cashRounding: string
  payable: string
  warnings: { code: string; message: string }[]
  /** Gói 2: chương trình khuyến mại đã áp. */
  promotions: { id: string; code: string; name: string }[]
  /** Gói 2: khuyến mại của giảm giá hóa đơn (null = giảm tay / không giảm). */
  discountPromotionId: string | null
}

export const detId = (key: string, i: number | string) => {
  const h = createHash('sha256').update(`${key}:${i}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
export const s = (v: Decimal | string) => toD(v).toString()
export const nn = (v?: string | null) => (v === undefined || v === null || v === '' ? null : v)

@Injectable()
export class InvoicesService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly settings: SettingsService,
    private readonly funds: FundsService,
    private readonly priceBooks: PriceBooksService,
    private readonly shifts: ShiftsService,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
    private readonly alerts: SalesAlerts,
  ) {}

  onModuleInit(): void {
    this.engine.register(invoiceHandler)
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }

  async taxMode(): Promise<'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'> {
    if (!(await this.settings.get<boolean>('vat_enabled'))) return 'NONE'
    if ((await this.settings.get<string>('vat_method')) === 'DIRECT') return 'NONE'
    return (await this.settings.get<boolean>('price_includes_vat')) ? 'INCLUSIVE' : 'EXCLUSIVE'
  }

  async defaultWarehouse(branchId: string, id?: string | null): Promise<string> {
    const r = await this.pool.query<{
      id: string
      branch_id: string
      status: string
      allows_direct_sale: boolean
    }>(
      id
        ? `SELECT id, branch_id, status, allows_direct_sale FROM warehouses WHERE id = $1`
        : `SELECT id, branch_id, status, allows_direct_sale FROM warehouses WHERE branch_id = $1 AND is_default`,
      [id ?? branchId],
    )
    const w = r.rows[0]
    if (!w) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho bán')
    if (w.branch_id !== branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh khác')
    if (w.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', 'Kho đã ngừng hoạt động')
    return w.id
  }

  /**
   * Tính giỏ hàng (không ghi): giá theo bảng giá, giảm giá (kiểm quyền / giới hạn %), thuế theo thiết lập, thu khác,
   * làm tròn tiền mặt khi có thanh toán tiền mặt. Trả cả dữ liệu dựng chứng từ.
   */
  async quote(
    a: AuthContext,
    b: InvoiceInput,
    cashPayment = b.payments?.some((p) => p.method === 'CASH') ?? false,
    /** Sửa hóa đơn: bảng giá của bản cũ — giữ nguyên bảng này thì không xét lại quyền đổi bảng giá. */
    keepBookId: string | null = null,
  ) {
    const p = await this.applyPromotions(a, b)
    const r = await this.quoteRaw(a, p.input, cashPayment, p.applied, keepBookId)
    return { ...r, input: p.input }
  }

  /**
   * Gói 2 — khuyến mại (CR-020): bỏ hiệu lực khuyến mại gửi lên (dòng tặng, giảm giá khuyến mại) rồi áp lại bằng
   * `applyPromotions` (domain-core — máy bán gọi cùng hàm) → giảm giá dòng / giảm giá hóa đơn / dòng tặng giảm 100%.
   */
  /**
   * CR-062 (hóa đơn offline): mức khuyến mại hệ thống thật sự áp cho giỏ hàng này lúc `at` — tiền giảm (dòng + hóa đơn) và số
   * lượng hàng tặng theo hàng. Máy khai nhiều hơn = gắn mã khuyến mại để che giảm giá tay.
   */
  async promotionAllowance(branchId: string, b: InvoiceInput, at: Date) {
    const { input } = await this.applyPromotions({ branchId } as AuthContext, b, at)
    let amount = input.promotionId ? toD(nn(input.discount) ?? '0') : new D(0)
    const gifts = new Map<string, Decimal>()
    for (const l of input.lines) {
      if (!l.promotionId) continue
      if (nn(l.lineDiscountRatio) !== null && toD(l.lineDiscountRatio!).eq(100))
        gifts.set(l.productId, (gifts.get(l.productId) ?? new D(0)).plus(l.qty))
      else amount = amount.plus(nn(l.lineDiscount) ?? '0')
    }
    return { amount, gifts }
  }

  async applyPromotions(a: AuthContext, b: InvoiceInput, at: Date = new Date()) {
    const isGift = (l: SaleLineInput) =>
      !!l.promotionId && nn(l.lineDiscountRatio) !== null && toD(l.lineDiscountRatio!).eq(100)
    const base: InvoiceInput = {
      ...b,
      lines: (b.lines ?? [])
        .filter((l) => !isGift(l))
        .map((l) =>
          l.promotionId ? { ...l, lineDiscount: null, lineDiscountRatio: null, promotionId: null } : l,
        ),
      ...(b.promotionId ? { discount: null, discountRatio: null, promotionId: null } : {}),
    }
    const none = { input: base, applied: [] as { id: string; code: string; name: string }[] }
    if (!base.lines.length) return none
    const all = await PromotionQuery.enabled(this.pool)
    if (!all.length) return none
    const groups = base.customerId
      ? (
          await this.pool.query<{ group_id: string }>(
            `SELECT group_id FROM customer_group_members WHERE customer_id = $1`,
            [base.customerId],
          )
        ).rows.map((x) => x.group_id)
      : null
    const promos = activePromotions(all, { now: at, branchId: a.branchId!, customerGroupIds: groups })
    if (!promos.length) return none
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      base.lines.map((l) => l.productId),
      a.branchId!,
    )
    const bookId = base.priceBookId ?? GENERAL_PRICE_BOOK
    const prices =
      bookId === GENERAL_PRICE_BOOK
        ? new Map<string, Decimal>()
        : await PriceQuery.getPrices(this.pool, bookId, [...products.keys()])
    const res = applyPromotions(
      base.lines.map((l) => {
        const p = products.get(l.productId)
        return {
          productId: l.productId,
          categoryId: p?.categoryId ?? '',
          qty: nn(l.qty) ?? '0',
          unitPrice: nn(l.unitPrice) ?? prices.get(l.productId) ?? p?.basePrice ?? '0',
          lineDiscount: nn(l.lineDiscount),
          lineDiscountRatio: nn(l.lineDiscountRatio),
        }
      }),
      promos,
      {
        manualDocDiscount:
          (nn(base.discount) !== null && toD(base.discount!).gt(0)) ||
          (nn(base.discountRatio) !== null && toD(base.discountRatio!).gt(0)),
      },
    )
    const input: InvoiceInput = {
      ...base,
      lines: [
        ...base.lines.map((l, i) => {
          const x = res.lines[i]
          return x
            ? { ...l, lineDiscount: s(x.discount), lineDiscountRatio: null, promotionId: x.promotionId }
            : l
        }),
        ...res.gifts.map((g) => ({
          productId: g.productId,
          qty: g.qty,
          lineDiscountRatio: '100',
          promotionId: g.promotionId,
          note: 'Hàng tặng',
        })),
      ],
      ...(res.docDiscount
        ? {
            discount: s(res.docDiscount.amount),
            discountRatio: null,
            promotionId: res.docDiscount.promotionId,
          }
        : {}),
    }
    return { input, applied: res.applied }
  }

  /**
   * Rà bảo mật vòng 3 (05/12/2026): bảng giá của hóa đơn — trước đây máy chủ chỉ xét phạm vi chi nhánh, quyền "đổi bảng giá" chỉ
   * khóa trên màn hình bán → gọi thẳng API bán được theo bảng giá sỉ / VIP / của người khác.
   * - Bảng giá phải áp dụng được (chi nhánh, người bán, nhóm khách, hiệu lực — cùng luật `isPriceBookApplicable` của máy bán).
   * - Không có `sales.price_book.change`: chỉ được bảng giá máy tự chọn (QĐ-07, không tính "vừa dùng" — vừa dùng chỉ có khi tự
   *   chọn tay). Hóa đơn từ phiếu đặt: giá dòng đã chốt theo phiếu đặt nên không xét quyền đổi bảng giá.
   */
  private async assertPriceBookAllowed(a: AuthContext, b: InvoiceInput, bookId: string): Promise<void> {
    const msg = await this.priceBookProblem(
      { isOwner: a.isOwner, permissions: a.permissions, branchId: a.branchId!, userId: a.userId },
      b.customerId ?? null,
      nn(b.orderId),
      bookId,
    )
    if (msg) throw new DomainError('PERMISSION_DENIED', msg)
  }

  /** Lý do bảng giá không được dùng (null = được) — dùng cả cho hóa đơn offline (gắn "cần xem"). */
  async priceBookProblem(
    who: { isOwner: boolean; permissions: ReadonlySet<string>; branchId: string; userId: string },
    customerId: string | null,
    orderId: string | null,
    bookId: string,
  ): Promise<string | null> {
    if (who.isOwner) return null
    const canChange = who.permissions.has('sales.price_book.change')
    if (bookId === GENERAL_PRICE_BOOK && canChange) return null
    const groups = customerId
      ? (
          await this.pool.query<{ group_id: string }>(
            `SELECT group_id FROM customer_group_members WHERE customer_id = $1`,
            [customerId],
          )
        ).rows.map((x) => x.group_id)
      : []
    const ctx = { branchId: who.branchId, userId: who.userId, customerGroupIds: groups, at: new Date() }
    const books = await this.priceBooks.list({ status: 'ACTIVE' })
    if (bookId !== GENERAL_PRICE_BOOK) {
      const book = books.find((x) => x.id === bookId)
      if (book && !isPriceBookApplicable(book, ctx))
        return `Bảng giá ${book.name} không áp dụng cho người bán / nhóm khách này`
    }
    if (canChange || orderId) return null
    const auto = pickPriceBook({ ...ctx, manualId: null, lastUsedId: null }, books)
    if (auto === bookId) return null
    return `Không có quyền đổi bảng giá — đúng ra dùng ${
      auto === GENERAL_PRICE_BOOK
        ? 'Bảng giá chung'
        : (books.find((x) => x.id === auto)?.name ?? 'bảng giá tự chọn')
    }`
  }

  private async quoteRaw(
    a: AuthContext,
    b: InvoiceInput,
    cashPayment: boolean,
    applied: { id: string; code: string; name: string }[],
    keepBookId: string | null = null,
  ) {
    const branchId = a.branchId!
    if (!b.lines?.length) throw new DomainError('VALIDATION_FAILED', 'Giỏ hàng trống')
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      b.lines.map((l) => l.productId),
      branchId,
    )
    const bookId = b.priceBookId ?? GENERAL_PRICE_BOOK
    const warnings: { code: string; message: string }[] = []
    let bookPrices = new Map<string, Decimal>()
    if (bookId !== keepBookId) await this.assertPriceBookAllowed(a, b, bookId)
    if (bookId !== GENERAL_PRICE_BOOK) {
      const book = await this.priceBooks.get(bookId)
      if (book.status !== 'ACTIVE' || !book.effective)
        throw new DomainError('VALIDATION_FAILED', `Bảng giá ${book.name} không còn hiệu lực`)
      const br = book.scopes.filter((x) => x.type === 'BRANCH')
      if (br.length && !br.some((x) => x.id === branchId))
        throw new DomainError('VALIDATION_FAILED', `Bảng giá ${book.name} không áp dụng ở chi nhánh này`)
      bookPrices = await PriceQuery.getPrices(this.pool, bookId, [...products.keys()])
      for (const [id, p] of products)
        if (!bookPrices.has(id)) {
          if (book.outsideRule === 'DENY')
            throw new DomainError('VALIDATION_FAILED', `${p.code} không có trong bảng giá ${book.name}`)
          warnings.push({ code: 'OUTSIDE_PRICE_BOOK', message: `${p.code} ngoài bảng giá — dùng giá chung` })
        }
    }
    const taxMode = await this.taxMode()
    const vatDefault = toD(await this.settings.get<number>('vat_default_rate'))
    const maxRatio = toD(await this.settings.get<number>('max_discount_ratio'))
    const canEditPrice = a.permissions.has('sales.price.edit')
    // Gói 5: hóa đơn từ phiếu đặt giữ giá đã chốt trên phiếu đặt (không cần quyền sửa giá).
    const orderPrices = nn(b.orderId) ? await this.orderPrices(b.orderId!) : null
    const canOverDiscount = a.permissions.has('sales.discount.limit')
    // CR-057: giảm giá đã chốt trên phiếu đặt được giữ khi giao (người giao không cần quyền giảm giá).
    const orderDisc = nn(b.orderId) && !canOverDiscount ? await this.orderDiscounts(b.orderId!) : null
    const lines = b.lines.map((l, i) => {
      const p = products.get(l.productId)!
      if (p.deleted || !p.activeInBranch || !p.allowsSale)
        throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: ${p.code} đã ngừng bán ở chi nhánh này`)
      const q = qty(l.qty)
      if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải > 0`)
      // CR-063: số lượng lẻ chỉ cho hàng được đánh dấu "cho bán số lượng lẻ".
      if (!q.isInteger() && !p.allowFractionQty)
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${i + 1}: ${p.code} không bán số lượng lẻ (${q.toString()}) — nhập số nguyên, hoặc bật "Cho bán số lượng lẻ" ở hàng hóa`,
        )
      const basePrice = bookPrices.get(l.productId) ?? p.basePrice
      const unit = nn(l.unitPrice) === null ? basePrice : toD(l.unitPrice!)
      if (unit.isNegative()) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: giá không được âm`)
      if (!unit.eq(basePrice) && !canEditPrice && !orderPrices?.get(l.productId)?.eq(unit))
        throw new DomainError('PERMISSION_DENIED', `Bạn không được sửa giá bán (${p.code})`)
      const vatRate = taxMode === 'NONE' ? toD(0) : p.vatRateSale !== null ? toD(p.vatRateSale) : vatDefault
      return { p, q, basePrice, unit, vatRate, l }
    })
    // Thu khác (theo loại: VNĐ cố định / % tổng tiền hàng sau giảm giá / nhập tay).
    const st = (b.surcharges ?? []).length
      ? await this.pool.query<{
          id: string
          name: string
          value: string | null
          value_ratio: string | null
          refundable: boolean
          status: string
        }>(
          `SELECT id, name, value::text, value_ratio::text, refundable, status FROM surcharge_types WHERE id = ANY($1::uuid[])`,
          [(b.surcharges ?? []).map((x) => x.surchargeTypeId)],
        )
      : { rows: [] }
    const rounding = (await this.settings.get<CashRounding>('cash_rounding', branchId)) ?? 'NONE'
    const calc = (surchargeAmounts: Decimal[]) =>
      computeInvoice({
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
        taxMode,
        cashRounding: cashPayment ? rounding : 'NONE',
      })
    const pre = calc([])
    const surcharges = (b.surcharges ?? []).map((x) => {
      const t = st.rows.find((r) => r.id === x.surchargeTypeId)
      if (!t || t.status !== 'ACTIVE')
        throw new DomainError('VALIDATION_FAILED', 'Loại thu khác không hợp lệ')
      const amount =
        t.value !== null
          ? money(t.value)
          : t.value_ratio !== null
            ? roundMoney(pre.grossTotal.times(t.value_ratio).div(100))
            : money(nn(x.amount) ?? 0)
      if (amount.isNegative()) throw new DomainError('VALIDATION_FAILED', 'Thu khác không được âm')
      return { surchargeTypeId: t.id, name: t.name, amount, refundable: t.refundable }
    })
    const r = calc(surcharges.map((x) => x.amount))
    // Giảm giá theo quyền (CR-057): không có quyền "Giảm giá hóa đơn" → chỉ được giảm tới max_discount_ratio (mặc định 0 = không
    // được giảm). Khuyến mại của hệ thống và giảm giá đã chốt trên phiếu đặt không tính.
    if (!canOverDiscount) {
      const over = (m: string) =>
        maxRatio.isZero()
          ? `${m}: bạn không có quyền giảm giá`
          : `${m}: giảm giá vượt ${maxRatio.toString()}% cho phép`
      // CR-062: giảm giá chốt trên phiếu đặt chỉ được giữ THEO TỶ LỆ phần giao lần này (trước đây mỗi hóa đơn giao 1 phần đều
      // được giảm bằng cả mức giảm của phiếu đặt → giao lẻ từng cái, cái nào cũng giảm hết cỡ).
      const up = (d: Decimal) => d.toDecimalPlaces(0, D.ROUND_UP)
      const heldLine = (i: number): Decimal => {
        const o = orderDisc?.lines.get(lines[i]!.p.id)
        if (!o || !o.qty.gt(0)) return new D(0)
        return up(o.discount.times(D.min(lines[i]!.q, o.qty)).div(o.qty))
      }
      const base = r.totalGoods.minus(r.lineDiscountTotal)
      const heldDoc =
        orderDisc && orderDisc.base.gt(0)
          ? up(orderDisc.doc.times(D.min(base, orderDisc.base)).div(orderDisc.base))
          : new D(0)
      let held = new D(0)
      for (const [i, x] of r.lines.entries()) {
        if (lines[i]!.l.promotionId || !x.lineAmount.gt(0)) continue
        const keep = heldLine(i)
        if (x.lineDiscount.lte(keep)) held = held.plus(x.lineDiscount)
        else if (x.lineDiscount.div(x.lineAmount).times(100).gt(maxRatio))
          throw new DomainError('PERMISSION_DENIED', over(`Dòng ${i + 1}`))
      }
      if (!b.promotionId && base.gt(0)) {
        if (r.docDiscount.lte(heldDoc)) held = held.plus(r.docDiscount)
        else if (r.docDiscount.div(base).times(100).gt(maxRatio))
          throw new DomainError('PERMISSION_DENIED', over('Giảm giá hóa đơn'))
      }
      // CR-054 (chạy thử 05/12/2026): giảm dòng 10% rồi giảm hóa đơn 10% nữa = 19% → tính gộp phần giảm tay (không tính phần
      // giảm giá được giữ từ phiếu đặt).
      if (!b.promotionId) {
        const manual = r.lines
          .reduce((t, x, i) => (lines[i]!.l.promotionId ? t : t.plus(x.lineDiscount)), toD(r.docDiscount))
          .minus(held)
        if (r.totalGoods.gt(0) && manual.div(r.totalGoods).times(100).gt(maxRatio))
          throw new DomainError('PERMISSION_DENIED', over('Tổng giảm giá (dòng + hóa đơn)'))
      }
    }
    const quote: QuoteResult = {
      taxMode,
      lines: r.lines.map((x, i) => ({
        productId: lines[i]!.p.id,
        code: lines[i]!.p.code,
        name: lines[i]!.p.fullName,
        unitName: lines[i]!.p.unitName,
        qty: s(x.qty),
        basePrice: s(lines[i]!.basePrice),
        unitPrice: s(lines[i]!.unit),
        lineAmount: s(x.lineAmount),
        lineDiscount: s(x.lineDiscount),
        allocatedDocDiscount: s(x.allocatedDocDiscount),
        netAmount: s(x.netAmount),
        vatRate: s(lines[i]!.vatRate),
        preTaxAmount: s(x.preTaxAmount),
        vatAmount: s(x.vatAmount),
        grossAmount: s(x.grossAmount),
        netUnitPrice: s(x.netUnitPrice),
        promotionId: lines[i]!.l.promotionId ?? null,
      })),
      totalGoods: s(r.totalGoods),
      lineDiscountTotal: s(r.lineDiscountTotal),
      discount: s(r.docDiscount),
      preTaxTotal: s(r.preTaxTotal),
      vatTotal: s(r.vatTotal),
      grossTotal: s(r.grossTotal),
      surcharges: surcharges.map((x) => ({ ...x, amount: s(x.amount) })),
      surchargeTotal: s(r.surchargeTotal),
      total: s(r.total),
      cashRounding: s(r.cashRoundingDiff),
      payable: s(r.payable),
      warnings,
      promotions: applied,
      discountPromotionId: b.promotionId ?? null,
    }
    return { quote, lines, raw: r, taxMode }
  }

  /** Dựng chứng từ đầy đủ (giá, thuế, combo, thanh toán → phiếu thu theo quỹ, nợ, tiền thừa). */
  /** Dựng chứng từ hóa đơn (dùng cả cho hóa đơn đổi hàng của phiếu trả — S13). */
  async buildSaleDoc(a: AuthContext, key: string, b: InvoiceInput, editedFromCode: string | null = null) {
    return this.buildDoc(a, key, b, editedFromCode)
  }

  private async buildDoc(
    a: AuthContext,
    key: string,
    b: InvoiceInput,
    editedFromCode: string | null = null,
    replacingId: string | null = null,
  ) {
    const branchId = a.branchId!
    this.need(a, 'sales.invoice.create')
    if (b.soldBy && b.soldBy !== a.userId) {
      this.need(a, 'sales.seller.change')
      // CR-058 (S3): người bán (tính doanh thu / hoa hồng) phải đang làm ở chi nhánh này.
      if (!(await this.sellerInBranch(b.soldBy, branchId)))
        throw new DomainError('VALIDATION_FAILED', 'Người bán không làm ở chi nhánh này')
    }
    const warehouseId = await this.defaultWarehouse(branchId, b.warehouseId)
    let customer: Awaited<ReturnType<typeof CustomerQuery.getForSale>> | null = null
    if (b.customerId) {
      customer = await CustomerQuery.getForSale(this.pool, b.customerId, branchId)
      if (customer.status !== 'ACTIVE')
        throw new DomainError('VALIDATION_FAILED', `Khách ${customer.name} đã ngừng hoạt động`)
    }
    const keepBookId = replacingId
      ? ((
          await this.pool.query<{ b: string | null }>(
            `SELECT price_book_id AS b FROM invoices WHERE id = $1`,
            [replacingId],
          )
        ).rows[0]?.b ?? GENERAL_PRICE_BOOK)
      : null
    const { quote, lines, raw, input } = await this.quote(a, b, undefined, keepBookId)
    if (nn(b.expectedTotal) !== null && !toD(b.expectedTotal!).eq(quote.payable))
      throw new DomainError('PRICE_CHANGED', `Số tiền đã thay đổi: ${b.expectedTotal} → ${quote.payable}`, {
        quote,
      })

    // Combo: thành phần đóng băng, phân bổ tiền dòng theo giá thành phần.
    const combos = await CatalogQuery.getFormulas(
      this.pool,
      lines.filter((x) => x.p.type === 'COMBO').map((x) => x.p.id),
    )
    // CR-035: serial theo thiết lập chi nhánh (số serial = SL cơ bản; hàng bắt buộc serial thì phải nhập).
    const serials = serialsForLines(
      await this.settings.get<boolean>('serial_tracking_enabled', branchId),
      raw.lines.map((x, i) => ({
        product: lines[i]!.p,
        baseQty: qty(x.qty.times(lines[i]!.p.conversionValue)),
        serials: lines[i]!.l.serials ?? null,
      })),
    )
    const saleLines: SaleLine[] = raw.lines.map((x, i) => {
      const l = lines[i]!
      const comps = l.p.type === 'COMBO' ? (combos.get(l.p.id) ?? []) : []
      if (l.p.type === 'COMBO' && !comps.length)
        throw new DomainError('VALIDATION_FAILED', `Combo ${l.p.code} chưa có thành phần`)
      const alloc = allocate(
        x.grossAmount,
        comps.map((c) => c.basePrice.times(c.quantity)),
      )
      const lineId = detId(key, i)
      return {
        lineId,
        productId: l.p.id,
        baseProductId: l.p.baseProductId,
        isService: l.p.type === 'SERVICE',
        conversionValue: s(l.p.conversionValue),
        qty: s(x.qty),
        baseQty: s(qty(x.qty.times(l.p.conversionValue))),
        basePrice: s(l.basePrice),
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
        ...(serials[i] ? { serials: serials[i] } : {}),
        components: comps.map((c, j) => ({
          componentId: detId(key, `${i}:${j}`),
          productId: c.baseProductId,
          // Định mức theo đơn vị cơ bản của thành phần (đóng băng lúc bán — 12 §6.6).
          qtyPerCombo: s(qty(c.quantity.times(c.conversionValue))),
          qtyBase: s(
            qty(qty(c.quantity.times(c.conversionValue)).times(qty(x.qty.times(l.p.conversionValue)))),
          ),
          allocatedAmount: s(alloc[j]!),
        })),
      }
    })

    // Thanh toán.
    const payable = toD(quote.payable)
    const order = nn(b.orderId)
      ? await this.orderForInvoice(branchId, b.orderId!, customer?.id ?? null, saleLines, replacingId)
      : null
    // QĐ-06: cọc trừ trước; hóa đơn giao nốt phiếu đặt dùng hết cọc còn lại (thừa → ghi có cho khách).
    const deposit = order
      ? order.completes
        ? order.depositLeft
        : D.min(order.depositLeft, payable)
      : new D(0)
    const { pays, collect, paid, debt, change, cashGiven } = await this.settlePayments(
      branchId,
      b,
      payable,
      !!customer,
      { allowVoucher: true, replacingId, deposit, viewer: a },
    )
    // Gói 3: tích điểm (khách có hồ sơ, đã bật) — chia điểm xuống dòng để trả hàng trừ lại đúng dòng.
    const pointsUsed = pays
      .filter((x) => x.method === 'POINTS')
      .reduce((t, x) => t.plus(x.points ?? '0'), new D(0))
    const earned = customer
      ? await this.earnedPoints(
          saleLines.map((x, i) => ({ grossAmount: x.grossAmount, rewardable: lines[i]!.p.isRewardPoint })),
          payable,
          pays,
        )
      : null
    if (earned) for (const [i, x] of saleLines.entries()) x.pointsEarned = s(earned.lines[i]!)

    const doc: SaleDoc = {
      id: key,
      branchId,
      warehouseId,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      priceBookId: b.priceBookId && b.priceBookId !== GENERAL_PRICE_BOOK ? b.priceBookId : null,
      soldBy: b.soldBy ?? a.userId,
      cashierId: a.userId,
      deviceId: a.deviceId ?? null,
      saleChannelId: b.saleChannelId ?? null,
      taxMode: quote.taxMode,
      isTaxInclusive: quote.taxMode === 'INCLUSIVE',
      lines: saleLines,
      surcharges: quote.surcharges.map((x) => ({
        surchargeTypeId: x.surchargeTypeId,
        amount: x.amount,
        refundable: x.refundable,
      })),
      totals: {
        totalGoods: quote.totalGoods,
        lineDiscountTotal: quote.lineDiscountTotal,
        discount: quote.discount,
        discountRatio: nn(input.discount) === null ? nn(input.discountRatio) : null,
        preTaxTotal: quote.preTaxTotal,
        vatTotal: quote.vatTotal,
        grossTotal: quote.grossTotal,
        surchargeTotal: quote.surchargeTotal,
        total: quote.total,
        cashRounding: quote.cashRounding,
        payable: quote.payable,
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
        voucherId: x.voucherId,
        ...(x.points ? { points: x.points } : {}),
      })),
      collectOldDebt: s(collect),
      note: b.note ?? null,
      editedFromCode,
      promotionId: input.promotionId ?? null,
      pointsEarned: earned ? s(earned.total) : '0',
      pointsUsed: s(pointsUsed),
      orderId: order?.id ?? null,
      clientUuid: key,
      createdBy: a.userId,
      source: a.deviceId ? 'pos' : 'web',
    }
    // Hạn mức nợ (06): chỉ khi hóa đơn làm khách nợ thêm; không áp cho hóa đơn offline (S19).
    const warn: { code: string; message: string }[] = [...quote.warnings]
    // CR-054 (rà gian lận): bán nợ cần quyền riêng — trước đây thu ngân tự tạo khách rồi bán nợ không giới hạn.
    if (customer && debt.gt(0) && !a.isOwner && !a.permissions.has('sales.invoice.debt'))
      throw new DomainError(
        'PERMISSION_DENIED',
        `Bạn không có quyền bán nợ — khách còn thiếu ${debt.toString()}đ, thu đủ tiền hoặc nhờ quản lý`,
      )
    if (customer && debt.gt(0)) {
      const block = (await this.settings.get<string>('debt_limit_mode')) === 'BLOCK'
      // CR-058 (S8): chế độ chặn → bộ ghi sổ kiểm lại hạn mức sau khi khóa số dư khách.
      if (block && customer.debtLimit !== null) doc.debtLimitBlock = customer.debtLimit
      const c = await CustomerQuery.checkDebtLimit(this.pool, customer.id, debt.toString())
      if (c.exceeded) {
        if (block)
          throw new DomainError('DEBT_LIMIT_EXCEEDED', c.reason ?? 'Vượt hạn mức nợ', {
            debtAfter: c.debtAfter.toString(),
          })
        warn.push({ code: 'DEBT_LIMIT_EXCEEDED', message: c.reason ?? 'Vượt hạn mức nợ' })
      }
    }
    return { doc, warn }
  }

  /** Gói 3: điểm tích của hóa đơn (null = chưa bật tích điểm). Phần trả bằng điểm / voucher không tích. Dùng cả cho hóa đơn offline. */
  async earnedPoints(
    lines: { grossAmount: string; rewardable: boolean }[],
    payable: Decimal,
    pays: { fundId: string | null; amount: Decimal; method?: string }[],
  ) {
    if (!(await this.settings.get<boolean>('loyalty_enabled'))) return null
    return earnPoints(lines, {
      earnAmount: String(await this.settings.get<number>('loyalty_earn_amount')),
      payable,
      nonEarningPaid: pays
        .filter((x) => !x.fundId && x.method !== 'DEPOSIT')
        .reduce((t, x) => t.plus(x.amount), new D(0)),
    })
  }

  /** CR-060 (hóa đơn offline): câu báo khi người bán không có tên trong tài khoản "chỉ người được chọn"; null = dùng được. */
  async fundProblem(fundId: string, viewer: { userId: string; isOwner: boolean }): Promise<string | null> {
    try {
      await this.funds.assertVisible(this.pool, fundId, viewer)
      return null
    } catch (e) {
      if (e instanceof DomainError) return e.message
      throw e
    }
  }

  /**
   * Thanh toán → phiếu thu theo quỹ, tiền thừa, nợ (dùng chung hóa đơn online và hóa đơn offline — S19).
   * `hasCustomer` = có khách (khách lẻ không giữ tiền thừa chuyển khoản, không thu nợ cũ).
   */
  async settlePayments(
    branchId: string,
    b: InvoiceInput,
    payable: Decimal,
    hasCustomer: boolean,
    opt: {
      allowVoucher?: boolean
      replacingId?: string | null
      deposit?: Decimal
      /** CR-059: người lập (online) — tài khoản "chỉ người được chọn" phải có tên người này. Offline không truyền. */
      viewer?: AuthContext
    } = {},
  ) {
    const collect = money(nn(b.collectOldDebt) ?? 0)
    if (collect.gt(0) && !hasCustomer) throw new DomainError('VALIDATION_FAILED', 'Thu nợ cũ cần chọn khách')
    const need = payable.plus(collect)
    let received = new D(0)
    const cashFund = await this.funds.cashFund(this.pool, branchId)
    const pays: {
      method: PaymentMethod
      amount: Decimal
      fundId: string | null
      fundIsCash: boolean
      bankRef: string | null
      voucherId: string | null
      points?: string
    }[] = []
    // Gói 5: tiền cọc phiếu đặt trừ trước tiên — không qua quỹ (tiền đã vào quỹ lúc thu cọc).
    if (opt.deposit?.gt(0)) {
      received = received.plus(opt.deposit)
      pays.push({
        method: 'DEPOSIT',
        amount: opt.deposit,
        fundId: null,
        fundIsCash: false,
        bankRef: null,
        voucherId: null,
      })
    }
    // Gói 2: voucher trừ trước (tối đa mệnh giá, không quá tiền cần trả, không thối lại) — không qua quỹ.
    let voucherPaid = opt.deposit ?? new D(0)
    for (const p of b.payments ?? []) {
      if (p.method !== 'VOUCHER') continue
      if (!opt.allowVoucher)
        throw new DomainError('VALIDATION_FAILED', 'Voucher chỉ dùng khi máy bán có mạng')
      if (!nn(p.voucherCode)) throw new DomainError('VALIDATION_FAILED', 'Nhập mã voucher')
      const v = await PromotionQuery.voucherForSale(
        this.pool,
        p.voucherCode!,
        branchId,
        new Date(),
        opt.replacingId,
      )
      if (pays.some((x) => x.voucherId === v.id))
        throw new DomainError('VOUCHER_INVALID', `Voucher ${v.code} nhập 2 lần`)
      if (payable.lt(v.minInvoiceTotal))
        throw new DomainError(
          'VOUCHER_INVALID',
          `Voucher ${v.code} dùng cho hóa đơn từ ${v.minInvoiceTotal.toString()}đ`,
        )
      const amt = money(D.min(v.value, payable.minus(voucherPaid)))
      if (!amt.gt(0)) throw new DomainError('VOUCHER_INVALID', `Hóa đơn đã trả đủ — bỏ voucher ${v.code}`)
      voucherPaid = voucherPaid.plus(amt)
      received = received.plus(amt)
      pays.push({
        method: 'VOUCHER',
        amount: amt,
        fundId: null,
        fundIsCash: false,
        bankRef: v.code,
        voucherId: v.id,
      })
    }
    // Gói 3: đổi điểm (chỉ khách có hồ sơ, online) — số dư điểm kiểm sau khi khóa (checkConstraints của hóa đơn).
    for (const p of b.payments ?? []) {
      if (p.method !== 'POINTS') continue
      if (!opt.allowVoucher)
        throw new DomainError('VALIDATION_FAILED', 'Thanh toán bằng điểm chỉ dùng khi máy bán có mạng')
      if (!hasCustomer) throw new DomainError('VALIDATION_FAILED', 'Khách lẻ không có điểm (QĐ-13)')
      if (!(await this.settings.get<boolean>('loyalty_redeem_enabled')))
        throw new DomainError('VALIDATION_FAILED', 'Chưa bật thanh toán bằng điểm (Thiết lập → Tích điểm)')
      const pts = toD(nn(p.points) ?? '0')
      if (!pts.gt(0) || !pts.isInteger())
        throw new DomainError('VALIDATION_FAILED', 'Số điểm đổi phải là số nguyên > 0')
      const minPts = toD(String((await this.settings.get<number>('loyalty_redeem_min_points')) ?? 0))
      if (pts.lt(minPts))
        throw new DomainError('VALIDATION_FAILED', `Phải đổi tối thiểu ${minPts.toString()} điểm`)
      if (pays.some((x) => x.method === 'POINTS'))
        throw new DomainError('VALIDATION_FAILED', 'Chỉ 1 dòng thanh toán bằng điểm')
      const amt = pointsToMoney(pts, String(await this.settings.get<number>('loyalty_point_value')))
      if (amt.gt(payable.minus(voucherPaid)))
        throw new DomainError('VALIDATION_FAILED', 'Đổi điểm nhiều hơn số tiền cần trả — giảm số điểm')
      received = received.plus(amt)
      pays.push({
        method: 'POINTS',
        amount: amt,
        fundId: null,
        fundIsCash: false,
        bankRef: null,
        voucherId: null,
        points: pts.toString(),
      })
    }
    for (const p of b.payments ?? []) {
      if (p.method === 'VOUCHER' || p.method === 'POINTS' || p.method === 'DEPOSIT') continue
      const amt = money(p.amount)
      if (!amt.gt(0)) continue
      if (!['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'].includes(p.method))
        throw new DomainError('VALIDATION_FAILED', `Phương thức ${p.method} chưa dùng ở GĐ1`)
      let fundId: string
      let isCash: boolean
      if (p.method === 'CASH') {
        fundId = cashFund
        isCash = true
      } else {
        if (!p.fundId) throw new DomainError('VALIDATION_FAILED', `Chọn tài khoản nhận cho ${p.method}`)
        const f = await this.funds.assertUsable(this.pool, p.fundId, branchId, opt.viewer)
        fundId = f.id
        isCash = f.type === 'CASH'
      }
      received = received.plus(amt)
      const same = pays.find((x) => x.method === p.method && x.fundId === fundId)
      if (same) same.amount = same.amount.plus(amt)
      else
        pays.push({
          method: p.method,
          amount: amt,
          fundId,
          fundIsCash: isCash,
          bankRef: p.bankRef ?? null,
          voucherId: null,
        })
    }
    let change = new D(0)
    if (received.gt(need)) {
      const over = received.minus(need)
      const cash = pays.filter((x) => x.method === 'CASH').reduce((t, x) => t.plus(x.amount), new D(0))
      change = D.min(over, cash)
      const rest = over.minus(change)
      if (rest.gt(0)) {
        if (!hasCustomer)
          throw new DomainError(
            'VALIDATION_FAILED',
            'Khách lẻ chuyển khoản / quẹt thẻ thừa — trả lại tiền thừa bằng tiền mặt hoặc nhập đúng số (QĐ-13)',
          )
        if ((b.overpayHandling ?? 'CREDIT') !== 'CREDIT')
          throw new DomainError(
            'VALIDATION_FAILED',
            'Chuyển khoản thừa: chọn ghi có cho khách hoặc nhập đúng số tiền',
          )
      }
      let left = change
      for (const x of pays)
        if (x.method === 'CASH' && left.gt(0)) {
          const t = D.min(left, x.amount)
          x.amount = x.amount.minus(t)
          left = left.minus(t)
        }
    } else if (collect.gt(0) && received.lt(need))
      throw new DomainError('VALIDATION_FAILED', 'Thu nợ cũ: tiền khách đưa phải đủ hóa đơn + nợ cũ')
    const paid = received.minus(change)
    const debt = D.max(payable.minus(paid), new D(0))
    const cashGiven = pays.some((x) => x.method === 'CASH')
      ? (b.payments ?? [])
          .filter((p) => p.method === 'CASH')
          .reduce((t, p) => t.plus(money(p.amount)), new D(0))
      : null
    return { pays, collect, paid, debt, change, cashGiven }
  }

  /**
   * Gửi lại cùng Idempotency-Key (mất mạng lúc chờ trả lời) → trả kết quả cũ, không dựng lại chứng từ (giá có thể đã đổi).
   * CR-044 (T7): nội dung lệnh khác lệnh gốc (băm thân lệnh) → IDEMPOTENCY_KEY_REUSED, không trả nhầm hóa đơn cũ.
   */
  private async prior(key: string, bodyHash: string): Promise<PostResult | null> {
    const r = await this.pool.query<{ response: PostResult | null; body_hash: string | null }>(
      `SELECT response, body_hash FROM processed_client_events WHERE client_uuid = $1 AND doc_type = 'HD' AND status = 'DONE'`,
      [key],
    )
    const x = r.rows[0]
    if (x?.response && x.body_hash && x.body_hash !== bodyHash)
      throw new DomainError(
        'IDEMPOTENCY_KEY_REUSED',
        `Lệnh này đã lập hóa đơn ${x.response.code} với nội dung khác — kiểm tra danh sách hóa đơn trước khi lập lại`,
        { docId: x.response.docId, code: x.response.code },
      )
    return x?.response ?? null
  }

  private bodyHash(b: InvoiceInput): string {
    return createHash('sha256').update(stableStringify(b)).digest('hex')
  }

  private async meta(a: AuthContext, key: string) {
    return {
      clientUuid: key,
      actorId: a.userId,
      branchId: a.branchId!,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
      source: (a.deviceId ? 'pos' : 'web') as 'pos' | 'web',
      requireShift: await this.shifts.isRequired(a),
    }
  }

  async create(a: AuthContext, key: string, b: InvoiceInput): Promise<PostResult> {
    const saleTime = this.saleTime(a, b.saleTime)
    if (saleTime) await assertTxnTimeChangeable(this.settings, 'HD')
    const bodyHash = this.bodyHash(b)
    const done = await this.prior(key, bodyHash)
    if (done) return saleTime ? this.applySaleTime(a, key, done, saleTime) : done
    const { doc, warn } = await this.buildDoc(a, key, b)
    const r = await this.engine.post(invoiceHandler, doc, { ...(await this.meta(a, key)), bodyHash })
    await this.alerts.discount(a.userId, doc, r)
    const out = warn.length ? { ...r, warnings: [...r.warnings, ...warn] } : r
    return saleTime ? this.applySaleTime(a, key, out, saleTime) : out
  }

  /**
   * KV-003 (QĐ-02 sửa 02/12): giờ bán chọn trên máy bán. Lệch ≤ 60 giây coi như "bây giờ". Lệch hơn → cần quyền
   * `sales.invoice.change_time`, không được ở tương lai. Ghi sổ theo giờ hiện tại rồi dời giờ bằng bộ đổi giờ (S18) —
   * cùng đường tính lại giá vốn như màn hình đổi giờ của chủ cửa hàng.
   */
  private saleTime(a: AuthContext, v: string | null | undefined): Date | null {
    if (!v) return null
    const d = new Date(v)
    if (Number.isNaN(d.getTime())) throw new DomainError('VALIDATION_FAILED', 'Giờ bán không hợp lệ')
    const diff = d.getTime() - Date.now()
    if (Math.abs(diff) <= 60_000) return null
    this.need(a, 'sales.invoice.change_time')
    if (diff > 0) throw new DomainError('VALIDATION_FAILED', 'Giờ bán không được ở tương lai')
    return d
  }

  private async applySaleTime(a: AuthContext, key: string, r: PostResult, t: Date): Promise<PostResult> {
    if (Math.abs(new Date(r.txnTime).getTime() - t.getTime()) < 1000) return r
    // Khóa đổi giờ suy ra từ khóa hóa đơn → gửi lại lệnh không đổi giờ hai lần.
    const h = createHash('sha256').update(`sale-time:${key}`).digest('hex')
    const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
    try {
      const c = await this.engine.changeTxnTime('HD', r.docId, t, {
        clientUuid: uuid,
        actorId: a.userId,
        reason: 'Chọn giờ bán khi lập hóa đơn',
      })
      return {
        ...r,
        txnTime: c.timeChange?.newTime ?? t.toISOString(),
        warnings: [...r.warnings, ...c.warnings],
      }
    } catch (e) {
      if (!(e instanceof DomainError)) throw e
      return {
        ...r,
        warnings: [
          ...r.warnings,
          {
            code: 'SALE_TIME_NOT_CHANGED',
            message: `Đã lưu hóa đơn theo giờ hiện tại — không đổi được giờ bán: ${e.message}`,
          },
        ],
      }
    }
  }

  /** Sửa (04 C2, QĐ-11): hủy bản cũ + lập bản mới mã `.01` trong cùng giao dịch, cả hai mang thời điểm sửa. */
  async replace(a: AuthContext, key: string, oldId: string, b: InvoiceInput): Promise<PostResult> {
    this.need(a, 'sales.invoice.update')
    const old = await this.row(oldId)
    if (old.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Hóa đơn thuộc chi nhánh khác')
    assertOwnDoc(a, [old.sold_by as string, old.cashier_id as string], 'hóa đơn')
    const bodyHash = this.bodyHash(b)
    const done = await this.prior(key, bodyHash)
    if (done) return done
    if (old.status !== 'COMPLETED')
      throw new DomainError('DOC_STATUS_INVALID', 'Chỉ sửa hóa đơn đã hoàn thành')
    this.einvoiceGuard(old)
    const { doc, warn } = await this.buildDoc(a, key, b, old.code as string, oldId)
    const r = await this.engine.replace(invoiceHandler, oldId, doc, {
      ...(await this.meta(a, key)),
      bodyHash,
    })
    await this.alerts.discount(a.userId, doc, r)
    return warn.length ? { ...r, warnings: [...r.warnings, ...warn] } : r
  }

  /** Người bán hợp lệ: tài khoản đang hoạt động, là Chủ cửa hàng hoặc có vai trò ở chi nhánh. */
  async sellerInBranch(userId: string, branchId: string): Promise<boolean> {
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return false
    const ok = await this.pool.query(
      `SELECT 1 FROM users u WHERE u.id = $1 AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
         AND (u.is_owner OR EXISTS (SELECT 1 FROM user_branch_roles r WHERE r.user_id = u.id AND r.branch_id = $2))`,
      [userId, branchId],
    )
    return !!ok.rowCount
  }

  /** CR-057: giảm giá đã chốt trên phiếu đặt — theo hàng (Σ giảm giá dòng) và cả phiếu. */
  private async orderDiscounts(orderId: string): Promise<{
    lines: Map<string, { discount: Decimal; qty: Decimal }>
    doc: Decimal
    /** Tiền hàng sau giảm giá dòng của cả phiếu đặt — mẫu số để chia giảm giá phiếu theo phần giao. */
    base: Decimal
  }> {
    const r = await this.pool.query<{ product_id: string; d: string; q: string }>(
      `SELECT product_id, SUM(line_discount)::text AS d, SUM(qty)::text AS q FROM order_lines WHERE order_id = $1 GROUP BY product_id`,
      [orderId],
    )
    const o = await this.pool.query<{ discount: string; base: string }>(
      `SELECT discount::text, (total_goods - line_discount_total)::text AS base FROM orders WHERE id = $1`,
      [orderId],
    )
    return {
      lines: new Map(r.rows.map((x) => [x.product_id, { discount: toD(x.d), qty: toD(x.q) }])),
      doc: toD(o.rows[0]?.discount ?? '0'),
      base: toD(o.rows[0]?.base ?? '0'),
    }
  }

  /** Gói 5: giá đã chốt trên phiếu đặt (theo hàng). */
  private async orderPrices(orderId: string): Promise<Map<string, Decimal>> {
    const r = await this.pool.query<{ product_id: string; unit_price: string }>(
      `SELECT product_id, unit_price::text FROM order_lines WHERE order_id = $1`,
      [orderId],
    )
    return new Map(r.rows.map((x) => [x.product_id, toD(x.unit_price)]))
  }

  /**
   * Gói 5 (QĐ-06): phiếu đặt của hóa đơn — cùng chi nhánh, cùng khách, còn mở; cọc còn lại (sửa hóa đơn: cộng lại cọc bản cũ đã
   * trừ); hóa đơn này có giao nốt phiếu đặt không. Trạng thái / cọc được kiểm lại bằng UPDATE có điều kiện khi ghi (invoice.handler).
   */
  private async orderForInvoice(
    branchId: string,
    orderId: string,
    customerId: string | null,
    lines: { productId: string; qty: string }[],
    replacingId: string | null,
  ) {
    const r = await this.pool.query<{
      id: string
      code: string
      branch_id: string
      status: string
      customer_id: string | null
      deposit: string
      deposit_used: string
    }>(
      `SELECT id, code, branch_id, status, customer_id, deposit::text, deposit_used::text FROM orders WHERE id = $1`,
      [orderId],
    )
    const o = r.rows[0]
    if (!o) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu đặt hàng')
    if (o.branch_id !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt thuộc chi nhánh khác')
    if (o.customer_id !== customerId)
      throw new DomainError('VALIDATION_FAILED', `Hóa đơn phải cùng khách với phiếu đặt ${o.code}`)
    // Sửa hóa đơn của phiếu đặt: bản cũ sắp hủy → cọc / SL đã giao của bản cũ được trả lại phiếu đặt.
    const old = replacingId
      ? await this.pool.query<{ order_id: string | null; dep: string }>(
          `SELECT i.order_id, COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = i.id AND method = 'DEPOSIT'), 0)::text AS dep
           FROM invoices i WHERE i.id = $1`,
          [replacingId],
        )
      : null
    const sameOld = old?.rows[0]?.order_id === orderId ? replacingId : null
    if (o.status !== 'OPEN' && !(sameOld && o.status === 'COMPLETED'))
      throw new DomainError('DOC_STATUS_INVALID', `Phiếu đặt ${o.code} đã kết thúc hoặc đã hủy`)
    const depositLeft = toD(o.deposit)
      .minus(o.deposit_used)
      .plus(sameOld ? old!.rows[0]!.dep : '0')
    const ol = await this.pool.query<{ product_id: string; left: string }>(
      `SELECT l.product_id, (l.qty - l.delivered_qty + COALESCE((SELECT SUM(il.qty) FROM invoice_lines il
           WHERE il.invoice_id = $2 AND il.product_id = l.product_id), 0))::text AS left
       FROM order_lines l WHERE l.order_id = $1`,
      [orderId, sameOld],
    )
    const now = new Map<string, Decimal>()
    for (const l of lines) now.set(l.productId, (now.get(l.productId) ?? new D(0)).plus(l.qty))
    const completes = ol.rows.every((x) => (now.get(x.product_id) ?? new D(0)).gte(x.left))
    return { id: o.id, depositLeft: D.max(depositLeft, new D(0)), completes }
  }

  private einvoiceGuard(x: Record<string, unknown>) {
    const st = x.e_invoice_status as string
    if (st === 'PROCESSING')
      throw new DomainError('EINVOICE_PROCESSING', 'Hóa đơn điện tử đang phát hành — thử lại sau')
    // CQT từ chối: xử lý theo tài liệu 11 khi làm HĐĐT (GĐ2) — tạm chặn như đã phát hành.
    if (st !== 'NONE' && st !== 'DRAFT' && st !== 'ERROR')
      throw new DomainError('EINVOICE_ISSUED', 'Hóa đơn đã phát hành HĐĐT — không hủy / sửa được')
  }

  /** Hủy (QĐ-11 = B): ghi đảo tại lúc hủy; mặc định hủy kèm phiếu thu (khách lẻ bắt buộc). */
  async cancel(a: AuthContext, key: string, id: string, reason: string, cancelLinkedVouchers = true) {
    this.need(a, 'sales.invoice.cancel')
    const x = await this.row(id)
    if (x.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Hóa đơn thuộc chi nhánh khác')
    assertOwnDoc(a, [x.sold_by as string, x.cashier_id as string], 'hóa đơn')
    const done = await this.pool.query<{ response: PostResult | null }>(
      `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND status = 'DONE'`,
      [key],
    )
    if (done.rows[0]?.response) return done.rows[0].response
    this.einvoiceGuard(x)
    return this.engine.cancel('HD', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
  }

  private async row(id: string) {
    const r = await this.pool.query(`SELECT * FROM invoices WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy hóa đơn')
    return r.rows[0] as Record<string, unknown> & {
      id: string
      code: string
      branch_id: string
      status: string
    }
  }

  /**
   * Vòng 5 (KV-027): sửa thông tin không ảnh hưởng sổ — người bán, kênh bán, ghi chú — ngay trong chi tiết hóa đơn
   * (KiotViet cho sửa rồi bấm Lưu). Không đổi tiền / hàng / giờ nên không qua bộ ghi sổ; ghi nhật ký thao tác.
   */
  async updateInfo(
    a: AuthContext,
    id: string,
    b: { soldBy?: string; saleChannelId?: string | null; note?: string | null },
  ) {
    this.need(a, 'sales.invoice.update_info') // CR-050: quyền riêng "Hóa đơn · Thông tin phụ"
    const old = await this.row(id)
    if (old.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Hóa đơn thuộc chi nhánh khác')
    assertOwnDoc(a, [old.sold_by as string, old.cashier_id as string], 'hóa đơn')
    if (old.status !== 'COMPLETED')
      throw new DomainError('DOC_STATUS_INVALID', 'Chỉ sửa hóa đơn đã hoàn thành')
    const soldBy = b.soldBy ?? (old.sold_by as string)
    if (soldBy !== old.sold_by) {
      this.need(a, 'sales.seller.change')
      if (!(await this.sellerInBranch(soldBy, old.branch_id as string)))
        throw new DomainError('VALIDATION_FAILED', 'Người bán không làm ở chi nhánh này')
    }
    const channelId =
      b.saleChannelId === undefined ? ((old.sale_channel_id as string) ?? null) : b.saleChannelId
    if (channelId && channelId !== old.sale_channel_id) {
      const ok = await this.pool.query(`SELECT 1 FROM sale_channels WHERE id = $1`, [channelId])
      if (!ok.rowCount) throw new DomainError('VALIDATION_FAILED', 'Kênh bán không tồn tại')
    }
    const note = b.note === undefined ? ((old.note as string) ?? null) : b.note?.trim() || null
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE invoices SET sold_by = $2, sale_channel_id = $3, note = $4, updated_at = now() WHERE id = $1`,
        [id, soldBy, channelId, note],
      )
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'invoice',
        entityId: id,
        entityCode: old.code as string,
        before: { soldBy: old.sold_by, saleChannelId: old.sale_channel_id ?? null, note: old.note ?? null },
        after: { soldBy, saleChannelId: channelId, note },
      })
    })
    return this.get(a, id)
  }

  /** Sao chép: dữ liệu để mở giỏ hàng mới (giá lấy lại theo bảng giá hiện tại). */
  async copy(a: AuthContext, id: string): Promise<InvoiceInput> {
    const x = await this.get(a, id)
    return {
      warehouseId: x.warehouseId,
      customerId: x.customer?.id ?? null,
      priceBookId: x.priceBookId,
      lines: x.lines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        ...(l.lineDiscountRatio !== null
          ? { lineDiscountRatio: l.lineDiscountRatio }
          : l.lineDiscount !== '0'
            ? { lineDiscount: l.lineDiscount }
            : {}),
      })),
      ...(x.discountRatio !== null
        ? { discountRatio: x.discountRatio }
        : x.totals.discount !== '0'
          ? { discount: x.totals.discount }
          : {}),
      payments: [],
      note: x.note,
    }
  }

  /**
   * Vòng 7 (KV-026): chi nhánh được xem hóa đơn (quyền sales.invoice.view ở từng chi nhánh) và các chi nhánh trong đó chỉ thấy
   * hóa đơn của mình (thiếu sales.other_staff.view). `all` bỏ qua chi nhánh không có quyền; chọn đích danh mà không có quyền → lỗi.
   */
  private async listScope(
    a: AuthContext,
    raw?: string,
  ): Promise<{ branchIds: string[]; mineOnly: string[] }> {
    const current = a.branchId
    let ids: string[]
    if (!raw) ids = current ? [current] : []
    else if (raw === 'all') {
      const r = await this.pool.query<{ id: string }>(
        a.isOwner
          ? `SELECT id FROM branches ORDER BY code, id`
          : `SELECT b.id FROM branches b JOIN user_branch_roles u ON u.branch_id = b.id AND u.user_id = $1 ORDER BY b.code, b.id`,
        a.isOwner ? [] : [a.userId],
      )
      ids = r.rows.map((x) => x.id)
    } else {
      ids = [...new Set(raw.split(','))]
      if (!ids.every(isUuid)) throw new DomainError('VALIDATION_FAILED', 'branchIds không hợp lệ')
    }
    const branchIds: string[] = []
    const mineOnly: string[] = []
    for (const id of ids) {
      const acc =
        id === current
          ? { member: true, permissions: a.permissions as Set<string> }
          : await this.perms.branchAccess(this.pool, a.userId, id, a.isOwner)
      if (!acc.member || !acc.permissions.has('sales.invoice.view')) {
        if (raw === 'all') continue
        if (!acc.member) throw new DomainError('BRANCH_SCOPE_DENIED', 'Không thuộc chi nhánh này')
        throw new DomainError('PERMISSION_DENIED', 'Không có quyền xem hóa đơn ở chi nhánh này')
      }
      branchIds.push(id)
      if (!a.isOwner && !acc.permissions.has('sales.other_staff.view')) mineOnly.push(id)
    }
    return { branchIds, mineOnly }
  }

  /**
   * KV-043: "File chi tiết" — mỗi dòng hàng 1 dòng cho các hóa đơn đang xem (tối đa 500 hóa đơn / lần).
   * Phạm vi như danh sách (`branchIds`, chỉ xem hóa đơn của mình ở chi nhánh bị giới hạn).
   */
  async exportLines(a: AuthContext, ids: string[], branchIdsRaw?: string) {
    const { branchIds, mineOnly } = await this.listScope(a, branchIdsRaw)
    const r = await this.pool.query<Record<string, string | null>>(
      `SELECT i.code AS invoice_code, i.txn_time, i.status, b.name AS branch_name, c.code AS customer_code,
              COALESCE(c.name, 'Khách lẻ') AS customer_name, p.code AS product_code, p.name AS product_name,
              p.unit_name, l.qty::text, l.unit_price::text, l.line_amount::text,
              (l.line_discount + l.allocated_doc_discount)::text AS discount, l.net_amount::text, l.gross_amount::text,
              l.note
       FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id JOIN products p ON p.id = l.product_id
       JOIN branches b ON b.id = i.branch_id LEFT JOIN customers c ON c.id = i.customer_id
       WHERE i.id = ANY($1::uuid[]) AND i.branch_id = ANY($2::uuid[])
         AND (NOT i.branch_id = ANY($3::uuid[]) OR i.sold_by = $4 OR i.cashier_id = $4)
       ORDER BY i.txn_time DESC, i.code, l.line_no`,
      [ids, branchIds, mineOnly, a.userId],
    )
    return {
      items: r.rows.map((x) => ({
        invoiceCode: x.invoice_code!,
        txnTime: (x.txn_time as unknown as Date).toISOString(),
        status: x.status!,
        branchName: x.branch_name!,
        customerCode: x.customer_code,
        customerName: x.customer_name!,
        productCode: x.product_code!,
        productName: x.product_name!,
        unitName: x.unit_name,
        qty: s(x.qty!),
        unitPrice: s(x.unit_price!),
        lineAmount: s(x.line_amount!),
        discount: s(x.discount!),
        netAmount: s(x.net_amount!),
        grossAmount: s(x.gross_amount!),
        note: x.note,
      })),
    }
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      customerId?: string
      soldBy?: string
      method?: string
      source?: string
      /** KV-016: mã / tên hàng có trong hóa đơn. */
      product?: string
      /** Vòng 5 (KV-026): kênh bán, người tạo (thu ngân), có / không trả hàng, bảng giá. */
      saleChannelId?: string
      createdBy?: string
      returned?: 'yes' | 'no'
      priceBookId?: string
      /** Vòng 7 (KV-026): nhiều chi nhánh — danh sách id cách dấu phẩy hoặc `all` (chi nhánh được xem); trống = chi nhánh đang chọn. */
      branchIds?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    // Thu ngân không có quyền xem giao dịch nhân viên khác chỉ thấy hóa đơn của mình (04 C2) — trừ khi gõ đúng mã hóa đơn
    // (khách cầm hóa đơn quay lại trả hàng ở quầy khác). Nhiều chi nhánh: xét quyền theo từng chi nhánh.
    const { branchIds, mineOnly } = await this.listScope(a, q.branchIds)
    // Điều kiện lọc dùng chung cho trang dữ liệu và dòng tổng (KV-021). $12 = con trỏ trang, chỉ dùng ở truy vấn trang.
    const where = `FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN users u ON u.id = i.sold_by
       WHERE i.branch_id = ANY($1::uuid[])
         AND ($2::date IS NULL OR (i.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (i.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR i.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['i.code', 'c.name', 'c.phone'], '$5')})
         AND ($6::uuid IS NULL OR i.customer_id = $6) AND ($7::uuid[] IS NULL OR i.sold_by = ANY($7))
         AND ($8::text[] IS NULL OR EXISTS (SELECT 1 FROM invoice_payments p WHERE p.invoice_id = i.id AND p.method = ANY($8)))
         AND ($9::text IS NULL OR i.source = $9)
         AND (NOT i.branch_id = ANY($10::uuid[]) OR i.sold_by = $11 OR i.cashier_id = $11 OR upper(i.code) = upper($5))
         AND ($13::text IS NULL OR EXISTS (SELECT 1 FROM invoice_lines il JOIN products pr ON pr.id = il.product_id
               WHERE il.invoice_id = i.id AND ${productMatchSql('pr', '$13')}))
         AND ($14::uuid[] IS NULL OR i.sale_channel_id = ANY($14))
         AND ($15::uuid[] IS NULL OR i.cashier_id = ANY($15))
         AND ($16::text IS NULL OR ($16 = 'yes') = EXISTS (SELECT 1 FROM sales_returns sr
               WHERE sr.invoice_id = i.id AND sr.status <> 'CANCELLED'))
         AND ($17::text[] IS NULL OR COALESCE(i.price_book_id::text, 'general') = ANY($17))`
    const params: unknown[] = [
      branchIds,
      q.from ?? null,
      q.to ?? null,
      q.status || null,
      q.q || null,
      q.customerId ?? null,
      idList(q.soldBy),
      idList(q.method),
      q.source ?? null,
      mineOnly,
      a.userId,
      null,
      q.product?.trim() || null,
      idList(q.saleChannelId),
      idList(q.createdBy),
      q.returned ?? null,
      idList(q.priceBookId?.toLowerCase()),
    ]
    const r = await this.pool.query(
      `SELECT i.id, i.code, i.status, i.txn_time, i.customer_id, c.code AS customer_code, c.name AS customer_name,
         i.total_goods::text, i.line_discount_total::text, i.discount::text, i.total::text, i.paid::text, i.debt::text,
         i.sold_by, u.display_name AS sold_by_name, i.source, i.edited_from_code,
         i.branch_id, (SELECT b.name FROM branches b WHERE b.id = i.branch_id) AS branch_name,
         (SELECT string_agg(sr.code, ', ' ORDER BY sr.code) FROM sales_returns sr
           WHERE sr.invoice_id = i.id AND sr.status <> 'CANCELLED') AS return_codes
       ${where}
         AND ($12::text IS NULL OR (i.txn_time, i.id) < (split_part($12, '|', 1)::timestamptz, split_part($12, '|', 2)::uuid))
       ORDER BY i.txn_time DESC, i.id DESC LIMIT $18`,
      [...params.slice(0, 11), q.cursor ?? null, ...params.slice(12), limit + 1],
    )
    // KV-021: dòng tổng + tổng số hóa đơn theo bộ lọc — chỉ tính ở trang đầu. Hóa đơn đã hủy không cộng vào tổng tiền.
    const sums = q.cursor
      ? null
      : (
          await this.pool.query(
            `SELECT count(*)::int AS n,
               COALESCE(sum(i.total_goods) FILTER (WHERE i.status = 'COMPLETED'), 0)::text AS total_goods,
               COALESCE(sum(i.line_discount_total + i.discount) FILTER (WHERE i.status = 'COMPLETED'), 0)::text AS discount,
               COALESCE(sum(i.total) FILTER (WHERE i.status = 'COMPLETED'), 0)::text AS total,
               COALESCE(sum(i.paid) FILTER (WHERE i.status = 'COMPLETED'), 0)::text AS paid,
               COALESCE(sum(i.debt) FILTER (WHERE i.status = 'COMPLETED'), 0)::text AS debt
             ${where} AND $12::text IS NULL`,
            params,
          )
        ).rows[0]
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        txnTime: (x.txn_time as Date).toISOString(),
        customer: x.customer_id
          ? { id: x.customer_id as string, code: x.customer_code as string, name: x.customer_name as string }
          : null,
        totalGoods: s(x.total_goods),
        discount: s(toD(x.line_discount_total).plus(x.discount)),
        total: s(x.total),
        paid: s(x.paid),
        debt: s(x.debt),
        soldBy: x.sold_by as string,
        soldByName: (x.sold_by_name as string) ?? null,
        source: x.source as string,
        editedFromCode: (x.edited_from_code as string) ?? null,
        returnCodes: (x.return_codes as string) ?? null,
        branchId: x.branch_id as string,
        branchName: (x.branch_name as string) ?? null,
      })),
      ...(sums
        ? {
            total: sums.n as number,
            sums: {
              totalGoods: s(sums.total_goods),
              discount: s(sums.discount),
              total: s(sums.total),
              paid: s(sums.paid),
              debt: s(sums.debt),
            },
          }
        : {}),
      nextCursor:
        r.rows.length > limit && last ? `${(last.txn_time as Date).toISOString()}|${last.id}` : null,
    }
  }

  async get(a: AuthContext, id: string) {
    const x = await this.row(id)
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Hóa đơn thuộc chi nhánh khác')
    // CR-058 (S9): không có quyền xem giao dịch của nhân viên khác → chỉ mở được hóa đơn của mình (như danh sách).
    assertOwnDoc(a, [x.sold_by as string, x.cashier_id as string], 'hóa đơn')
    const showCost = a.permissions.has('cost.view')
    const lines = await this.pool.query(
      `SELECT l.*, p.code AS pcode, p.full_name, p.unit_name FROM invoice_lines l JOIN products p ON p.id = l.product_id
       WHERE l.invoice_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const serials = await serialsOfDoc(this.pool, 'HD', id)
    const comps = await this.pool.query(
      `SELECT c.*, p.code AS pcode, p.full_name FROM invoice_line_components c JOIN products p ON p.id = c.component_product_id
       WHERE c.invoice_line_id = ANY($1::uuid[])`,
      [lines.rows.map((l) => l.id)],
    )
    const sur = await this.pool.query(
      `SELECT s.surcharge_type_id, t.name, s.amount::text, s.refundable FROM invoice_surcharges s JOIN surcharge_types t ON t.id = s.surcharge_type_id
       WHERE s.invoice_id = $1`,
      [id],
    )
    const pays = await this.pool.query(
      `SELECT method, amount::text, fund_id, bank_ref FROM invoice_payments WHERE invoice_id = $1 ORDER BY method`,
      [id],
    )
    const cust = x.customer_id
      ? (await this.pool.query(`SELECT id, code, name, phone FROM customers WHERE id = $1`, [x.customer_id]))
          .rows[0]
      : null
    const link = async (did: unknown) =>
      did
        ? ((await this.pool.query(`SELECT id, code FROM invoices WHERE id = $1`, [did])).rows[0] ?? null)
        : null
    const users = new Map(
      (
        await this.pool.query(`SELECT id, display_name FROM users WHERE id = ANY($1::uuid[])`, [
          [x.sold_by, x.cashier_id, x.created_by].filter(Boolean),
        ])
      ).rows.map((u) => [u.id as string, u.display_name as string]),
    )
    const vouchers = await CashQuery.docVouchers(this.pool, { docType: 'HD', docId: id })
    const channel = x.sale_channel_id
      ? ((await this.pool.query(`SELECT name FROM sale_channels WHERE id = $1`, [x.sale_channel_id])).rows[0]
          ?.name as string | undefined)
      : undefined
    const returns = await this.pool.query<{ id: string; code: string; status: string }>(
      `SELECT id, code, status FROM sales_returns WHERE invoice_id = $1 ORDER BY txn_time`,
      [id],
    )
    return {
      id,
      code: x.code,
      status: x.status,
      txnTime: (x.txn_time as Date).toISOString(),
      branchId: x.branch_id,
      warehouseId: x.warehouse_id as string,
      customer: cust
        ? {
            id: cust.id as string,
            code: cust.code as string,
            name: cust.name as string,
            phone: (cust.phone as string) ?? null, // chủ dự án 06/12: SĐT khách trên chứng từ không che
          }
        : null,
      priceBookId: (x.price_book_id as string) ?? null,
      soldBy: x.sold_by as string,
      soldByName: users.get(x.sold_by as string) ?? null,
      cashierName: users.get(x.cashier_id as string) ?? null,
      saleChannelId: (x.sale_channel_id as string) ?? null,
      saleChannelName: channel ?? null,
      orderId: (x.order_id as string) ?? null,
      returns: returns.rows,
      taxMode: x.tax_mode as string,
      discountRatio: x.discount_ratio === null ? null : s(x.discount_ratio as string),
      promotionId: (x.promotion_id as string) ?? null,
      pointsEarned: s(x.points_earned as string),
      pointsUsed: s(x.points_used as string),
      promotions: (
        await this.pool.query<{ id: string; code: string; name: string }>(
          `SELECT id, code, name FROM promotions WHERE id IN (SELECT promotion_id FROM invoice_lines WHERE invoice_id = $1
             UNION SELECT $2::uuid) ORDER BY code`,
          [id, (x.promotion_id as string) ?? null],
        )
      ).rows,
      note: (x.note as string) ?? null,
      source: x.source as string,
      eInvoiceStatus: x.e_invoice_status as string,
      editedFromCode: (x.edited_from_code as string) ?? null,
      replaces: await link(x.replaces_doc_id),
      replacedBy: await link(x.replaced_by_doc_id),
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      totals: {
        totalGoods: s(x.total_goods as string),
        lineDiscountTotal: s(x.line_discount_total as string),
        discount: s(x.discount as string),
        preTaxTotal: s(x.pre_tax_total as string),
        vatTotal: s(x.vat_total as string),
        grossTotal: s(x.gross_total as string),
        surchargeTotal: s(x.surcharge_total as string),
        cashRounding: s(x.cash_rounding as string),
        total: s(x.total as string),
        paid: s(x.paid as string),
        debt: s(x.debt as string),
        customerGiven: x.customer_given === null ? null : s(x.customer_given as string),
        change: s(x.change_amount as string),
      },
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        productId: l.product_id as string,
        productCode: l.pcode as string,
        productName: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.qty),
        basePrice: s(l.base_price),
        unitPrice: s(l.unit_price),
        lineAmount: s(l.line_amount),
        lineDiscount: s(l.line_discount),
        lineDiscountRatio: l.line_discount_ratio === null ? null : s(l.line_discount_ratio),
        allocatedDocDiscount: s(l.allocated_doc_discount),
        netAmount: s(l.net_amount),
        vatRate: s(l.vat_rate),
        preTaxAmount: s(l.pre_tax_amount),
        vatAmount: s(l.vat_amount),
        grossAmount: s(l.gross_amount),
        netUnitPrice: s(l.net_unit_price),
        qtyReturned: s(l.qty_returned),
        note: (l.note as string) ?? null,
        serials: serials.get(l.id as string) ?? null,
        promotionId: (l.promotion_id as string) ?? null,
        pointsEarned: s(l.points_earned),
        ...(showCost ? { unitCost: s(l.unit_cost), costAmount: s(l.cost_amount) } : {}),
        components: comps.rows
          .filter((c) => c.invoice_line_id === l.id)
          .map((c) => ({
            productId: c.component_product_id as string,
            code: c.pcode as string,
            name: c.full_name as string,
            qtyBase: s(c.qty_base),
            allocatedAmount: s(c.allocated_amount),
          })),
      })),
      surcharges: sur.rows.map((r) => ({
        surchargeTypeId: r.surcharge_type_id as string,
        name: r.name as string,
        amount: s(r.amount),
        refundable: r.refundable as boolean,
      })),
      payments: pays.rows.map((p) => ({
        method: p.method as string,
        amount: s(p.amount),
        fundId: (p.fund_id as string) ?? null,
        bankRef: (p.bank_ref as string) ?? null,
      })),
      vouchers: vouchers.map((v) => ({
        id: v.id,
        code: v.code,
        method: v.method,
        amount: v.amount.toString(),
        txnTime: v.txnTime.toISOString(),
        isReversal: !!v.reversesVoucherId,
      })),
    }
  }
}
