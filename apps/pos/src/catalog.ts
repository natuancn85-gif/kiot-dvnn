/**
 * Danh mục trên máy (đọc từ IndexedDB vào bộ nhớ sau mỗi lượt đồng bộ): tìm hàng theo mã / tên / mã vạch (bỏ dấu),
 * giá theo bảng giá, bảng giá áp dụng được (QĐ-07), tồn kho, khách của chi nhánh (QĐ-09), thiết lập, quỹ, thu khác.
 * Mọi số giữ dạng CHUỖI; tính toán qua domain-core.
 */
import { SETTING_DEFS, type SettingKey } from '@kiot/contracts'
import {
  type Decimal,
  GENERAL_PRICE_BOOK,
  type PriceBookMeta,
  type Promotion,
  hangKhop,
  isPriceBookApplicable,
  toD,
  tuKhoa,
} from '@kiot/domain-core'
import { db } from './db'

type Row = Record<string, unknown>
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v))

/** Bỏ dấu tiếng Việt + chữ thường để tìm "banh quy" ra "Bánh quy". */
export const fold = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

export interface PosProduct {
  id: string
  code: string
  name: string
  fullName: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  categoryId: string
  unitName: string
  conversionValue: string
  /** Hàng đơn vị cơ bản (tồn ghi theo hàng này). */
  baseId: string
  /** Nhóm biến thể (thuộc tính) — gom 1 ô khi tìm. */
  masterProductId: string | null
  basePrice: string
  vatRateSale: string | null
  barcodes: string[]
  /** Ảnh đại diện (Gói 1); null = chưa có ảnh. */
  imageUrl: string | null
  /** Đang kinh doanh ở chi nhánh + cho bán trực tiếp. */
  sellable: boolean
  /** CR-063: được bán số lượng lẻ (hàng cân / đo). */
  allowFraction: boolean
  /** CR-035: hàng theo dõi Serial/IMEI (chỉ có tác dụng khi chi nhánh bật `serial_tracking_enabled`). */
  serialTracked: boolean
  serialRequired: boolean
  search: string
}
export interface PosCustomer {
  id: string
  code: string
  name: string
  phone: string | null
  subPhone: string | null
  debt: string
  /** Gói 3: điểm hiện có (đệm — số chính xác kiểm ở máy chủ). */
  points: string
  debtLimit: string | null
  debtDaysLimit: number | null
  oldestOpenDebtAt: string | null
  groupIds: string[]
  /** Thông tin thêm hiện ở danh sách F4 (KV01). */
  address?: string | null
  birthDate?: string | null
  search: string
  /** Khách tạo trên máy lúc mất mạng (S19) — máy chủ tạo thật / gộp theo SĐT khi đồng bộ. */
  temp?: boolean
}
export interface PosPriceBook extends PriceBookMeta {
  name: string
  outsideRule: 'ALLOW_WARN' | 'DENY'
}
export interface PosFund {
  id: string
  type: 'CASH' | 'BANK' | 'WALLET'
  name: string
  bankName: string | null
  accountNumber: string | null
}
export interface PosSurchargeType {
  id: string
  code: string
  name: string
  value: string | null
  valueRatio: string | null
  autoApply: boolean
  refundable: boolean
}
export interface PosWarehouse {
  id: string
  name: string
  isDefault: boolean
}

export class Catalog {
  products = new Map<string, PosProduct>()
  /** mã hàng (chữ thường) / mã vạch → hàng */
  private exact = new Map<string, PosProduct>()
  private prices = new Map<string, string>()
  private stock = new Map<string, string>()
  private settingRows = new Map<string, unknown>()
  customers = new Map<string, PosCustomer>()
  /** Nhóm khách dùng được ở chi nhánh (chọn khi thêm khách ở F4 — KV01). */
  customerGroups: { id: string; name: string }[] = []
  priceBooks: PosPriceBook[] = []
  funds: PosFund[] = []
  surchargeTypes: PosSurchargeType[] = []
  warehouses: PosWarehouse[] = []
  categories: { id: string; name: string }[] = []
  branch: { name: string; address: string | null; phone: string | null } = {
    name: '',
    address: null,
    phone: null,
  }
  /** Khuyến mại đang bật (Gói 2) — lọc theo giờ / chi nhánh / nhóm khách lúc tính giỏ (activePromotions). */
  promotions: Promotion[] = []
  /** Thành phần combo (để hiện; máy chủ đóng băng lúc bán). */
  formulas = new Map<string, { componentId: string; quantity: string }[]>()

  constructor(readonly branchId: string) {}

  static async load(branchId: string): Promise<Catalog> {
    const all = await db.rows.toArray()
    const by = new Map<string, Row[]>()
    for (const r of all) {
      const list = by.get(r.entity) ?? []
      list.push(r.data)
      by.set(r.entity, list)
    }
    const c = Catalog.fromRows(branchId, by)
    // Hóa đơn offline chưa được máy chủ nhận: trừ vào tồn đệm (S19) — tồn tải về chưa tính các hóa đơn này.
    const pending = await db.queue.where('status').anyOf('PENDING', 'SENDING').toArray()
    for (const q of pending)
      for (const s of q.stock ?? []) c.adjustStock(s.warehouseId, s.productId, toD(s.qty).neg())
    return c
  }

  /** Cộng / trừ tồn đệm (đơn vị cơ bản). */
  adjustStock(warehouseId: string, baseProductId: string, delta: Decimal): void {
    const k = `${warehouseId}:${baseProductId}`
    this.stock.set(
      k,
      toD(this.stock.get(k) ?? '0')
        .plus(delta)
        .toString(),
    )
  }

  /** Dựng từ dòng các bảng đồng bộ (dùng cả trong test). */
  static fromRows(branchId: string, by: ReadonlyMap<string, Row[]>): Catalog {
    const c = new Catalog(branchId)
    c.build(by)
    return c
  }

  private build(by: ReadonlyMap<string, Row[]>) {
    const t = (e: string) => by.get(e) ?? []
    const branchStatus = new Map(
      t('product_branch_status')
        .filter((r) => r.branch_id === this.branchId)
        .map((r) => [str(r.product_id), r.allows_sale === true]),
    )
    const barcodes = new Map<string, string[]>()
    for (const b of t('product_barcodes')) {
      const list = barcodes.get(str(b.product_id)) ?? []
      list.push(str(b.barcode))
      barcodes.set(str(b.product_id), list)
    }
    const raw = new Map(t('products').map((p) => [str(p.id), p]))
    for (const p of raw.values()) {
      const id = str(p.id)
      const baseId = str(p.master_unit_id) || id
      const base = raw.get(baseId)
      const active =
        p.status === 'ACTIVE' &&
        !p.deleted_at &&
        (!base || base.status === 'ACTIVE') &&
        (branchStatus.get(id) ?? branchStatus.get(baseId) ?? true)
      const codes = [str(p.barcode), ...(barcodes.get(id) ?? [])].filter(Boolean)
      const prod: PosProduct = {
        id,
        code: str(p.code),
        name: str(p.name),
        fullName: str(p.full_name) || str(p.name),
        type: str(p.type) as PosProduct['type'],
        categoryId: str(p.category_id),
        unitName: str(p.unit_name),
        conversionValue: str(p.conversion_value) || '1',
        baseId,
        masterProductId: strOrNull(p.master_product_id),
        basePrice: str(p.base_price) || '0',
        vatRateSale: strOrNull(p.vat_rate_sale),
        barcodes: codes,
        imageUrl: strOrNull(p.image_url),
        sellable: active && p.allows_sale === true,
        allowFraction: p.allow_fraction_qty === true,
        serialTracked: p.is_serial_tracked === true,
        serialRequired: p.serial_required === true,
        search: fold(`${str(p.code)} ${str(p.full_name) || str(p.name)} ${codes.join(' ')}`),
      }
      this.products.set(id, prod)
      if (prod.sellable) {
        this.exact.set(prod.code.toLowerCase(), prod)
        for (const b of codes) this.exact.set(b.toLowerCase(), prod)
      }
    }
    for (const r of t('price_book_items'))
      this.prices.set(`${str(r.price_book_id)}:${str(r.product_id)}`, str(r.price))
    const scopes = new Map<string, PriceBookMeta['scopes']>()
    for (const s of t('price_book_scopes')) {
      const list = scopes.get(str(s.price_book_id)) ?? []
      list.push({ type: str(s.scope_type) as 'BRANCH', id: str(s.scope_id) })
      scopes.set(str(s.price_book_id), list)
    }
    this.priceBooks = t('price_books')
      .filter((b) => !str(b.name).includes('{DEL}'))
      .map((b) => ({
        id: str(b.id),
        name: str(b.name),
        status: str(b.status) as 'ACTIVE',
        startAt: strOrNull(b.start_at),
        endAt: strOrNull(b.end_at),
        outsideRule: (str(b.outside_rule) || 'ALLOW_WARN') as 'ALLOW_WARN',
        scopes: scopes.get(str(b.id)) ?? [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    for (const s of t('stock_balances'))
      if (s.branch_id === this.branchId)
        this.stock.set(`${str(s.warehouse_id)}:${str(s.product_id)}`, str(s.on_hand))
    for (const s of t('settings'))
      if (s.branch_id === null || s.branch_id === undefined || s.branch_id === this.branchId)
        this.settingRows.set(`${str(s.scope)}:${str(s.key)}`, s.value)
    const stats = new Map(t('customer_stats').map((s) => [str(s.customer_id), s]))
    const groups = new Map<string, string[]>()
    for (const m of t('customer_group_members')) {
      if (m.removed === true) continue
      const list = groups.get(str(m.customer_id)) ?? []
      list.push(str(m.group_id))
      groups.set(str(m.customer_id), list)
    }
    this.customerGroups = t('customer_groups')
      .filter(
        (g) =>
          !g.deleted_at &&
          (g.branch_scope === null ||
            g.branch_scope === undefined ||
            (Array.isArray(g.branch_scope)
              ? (g.branch_scope as unknown[]).includes(this.branchId)
              : String(g.branch_scope).includes(this.branchId))),
      )
      .map((g) => ({ id: str(g.id), name: str(g.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    for (const c of t('customers')) {
      if (c.branch_id !== this.branchId || c.deleted_at || c.status !== 'ACTIVE' || c.merged_into_id) continue
      const st = stats.get(str(c.id))
      this.customers.set(str(c.id), {
        id: str(c.id),
        code: str(c.code),
        name: str(c.name),
        phone: strOrNull(c.phone),
        subPhone: strOrNull(c.sub_phone),
        debt: st ? str(st.debt) : '0',
        points: st ? str(st.points ?? '0') : '0',
        debtLimit: strOrNull(c.debt_limit),
        debtDaysLimit:
          c.debt_days_limit === null || c.debt_days_limit === undefined
            ? null
            : (c.debt_days_limit as number),
        oldestOpenDebtAt: st ? strOrNull(st.oldest_open_debt_at) : null,
        groupIds: groups.get(str(c.id)) ?? [],
        address: strOrNull(c.address),
        birthDate: strOrNull(c.birth_date),
        search: fold(`${str(c.code)} ${str(c.name)} ${str(c.phone)} ${str(c.sub_phone)}`),
        ...(c.temp === true ? { temp: true } : {}),
      })
    }
    const fundBranches = new Set(
      t('cash_fund_branches')
        .filter((r) => r.branch_id === this.branchId)
        .map((r) => str(r.fund_id)),
    )
    this.funds = t('cash_funds')
      .filter(
        (f) =>
          f.status === 'ACTIVE' &&
          (f.type === 'CASH' ? f.branch_id === this.branchId : fundBranches.has(str(f.id))),
      )
      .map((f) => ({
        id: str(f.id),
        type: str(f.type) as PosFund['type'],
        name: str(f.name),
        bankName: strOrNull(f.bank_name),
        accountNumber: strOrNull(f.account_number),
      }))
    this.surchargeTypes = t('surcharge_types')
      .filter((s) => {
        const scope = s.branch_scope as string[] | null
        return s.status === 'ACTIVE' && (!scope || scope.includes(this.branchId))
      })
      .map((s) => ({
        id: str(s.id),
        code: str(s.code),
        name: str(s.name),
        value: strOrNull(s.value),
        valueRatio: strOrNull(s.value_ratio),
        autoApply: s.auto_apply === true,
        refundable: s.refundable === true,
      }))
    const iso = (v: unknown) => (v ? new Date(str(v)).toISOString() : null)
    this.promotions = t('promotions')
      .filter((x) => x.status === 'ACTIVE')
      .map((x) => ({
        id: str(x.id),
        code: str(x.code),
        name: str(x.name),
        kind: str(x.kind) as Promotion['kind'],
        status: 'ACTIVE' as const,
        startAt: iso(x.start_at),
        endAt: iso(x.end_at),
        branchIds: (x.branch_ids as string[] | null) ?? null,
        customerGroupIds: (x.customer_group_ids as string[] | null) ?? null,
        rules: (typeof x.rules === 'string' ? JSON.parse(x.rules) : (x.rules ?? {})) as Promotion['rules'],
      }))
    this.warehouses = t('warehouses')
      .filter((w) => w.branch_id === this.branchId && w.status === 'ACTIVE' && w.allows_direct_sale === true)
      .map((w) => ({ id: str(w.id), name: str(w.name), isDefault: w.is_default === true }))
      .sort((a, b) =>
        a.isDefault === b.isDefault ? a.name.localeCompare(b.name, 'vi') : a.isDefault ? -1 : 1,
      )
    this.categories = t('categories')
      .filter((c) => !c.deleted_at)
      .map((c) => ({ id: str(c.id), name: str(c.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    const br = t('branches').find((b) => b.id === this.branchId)
    if (br) this.branch = { name: str(br.name), address: strOrNull(br.address), phone: strOrNull(br.phone) }
    for (const f of t('product_formulas')) {
      const list = this.formulas.get(str(f.product_id)) ?? []
      list.push({ componentId: str(f.component_id), quantity: str(f.quantity) })
      this.formulas.set(str(f.product_id), list)
    }
  }

  get size(): number {
    return this.products.size
  }

  /** Đúng mã hàng / mã vạch (quét mã). */
  lookup(code: string): PosProduct | undefined {
    return this.exact.get(code.trim().toLowerCase())
  }

  /**
   * Tìm như KiotViet (H13): mã, tên (bỏ dấu, nhiều từ, thứ tự nào cũng được), mã vạch. Xếp hạng `hangKhop` (domain-core, giống máy
   * chủ): đúng mã / mã vạch → mã bắt đầu bằng từ khóa → tên bắt đầu bằng cụm → tên chứa cụm → các từ là đầu từ → còn lại; cùng hạng thì
   * tên ngắn trước, rồi theo mã.
   */
  search(q: string, limit = 20): PosProduct[] {
    if (!tuKhoa(q).length) return []
    const hit: { p: PosProduct; r: number }[] = []
    for (const p of this.products.values()) {
      if (!p.sellable) continue
      const r = hangKhop({ code: p.code, name: p.fullName, barcodes: p.barcodes }, q)
      if (r !== null) hit.push({ p, r })
    }
    hit.sort(
      (a, b) => a.r - b.r || a.p.fullName.length - b.p.fullName.length || a.p.code.localeCompare(b.p.code),
    )
    return hit.slice(0, limit).map((x) => x.p)
  }

  /** Các đơn vị bán của cùng hàng (để đổi đơn vị trên dòng). */
  unitsOf(p: PosProduct): PosProduct[] {
    return [...this.products.values()]
      .filter((x) => x.baseId === p.baseId && x.sellable)
      .sort((a, b) => toD(a.conversionValue).comparedTo(toD(b.conversionValue)))
  }

  /** Giá theo bảng giá; undefined = hàng ngoài bảng giá. */
  price(productId: string, bookId: string): string | undefined {
    if (bookId === GENERAL_PRICE_BOOK) return this.products.get(productId)?.basePrice
    return this.prices.get(`${bookId}:${productId}`)
  }

  applicableBooks(ctx: { userId: string; customerGroupIds: readonly string[]; at: Date }): PosPriceBook[] {
    return this.priceBooks.filter((b) => isPriceBookApplicable(b, { ...ctx, branchId: this.branchId }))
  }

  /** Tồn của hàng (đơn vị cơ bản) ở kho. */
  onHand(warehouseId: string, baseProductId: string): string {
    return this.stock.get(`${warehouseId}:${baseProductId}`) ?? '0'
  }

  /**
   * Gói 4: thành phần combo theo đơn vị cơ bản (hàng ghi tồn + SL cơ bản cho 1 combo). Hàng thường → chính nó.
   * Dùng trừ tồn đệm khi bán offline và tính "tồn" combo = số combo ráp được.
   */
  stockParts(p: PosProduct): { baseId: string; qtyPerUnit: string }[] {
    if (p.type !== 'COMBO')
      return p.type === 'GOODS' ? [{ baseId: p.baseId, qtyPerUnit: p.conversionValue }] : []
    return (this.formulas.get(p.id) ?? []).flatMap((f) => {
      const c = this.products.get(f.componentId)
      return c && c.type === 'GOODS'
        ? [{ baseId: c.baseId, qtyPerUnit: toD(f.quantity).times(c.conversionValue).toString() }]
        : []
    })
  }

  /** Tồn theo đơn vị của hàng (combo: số combo ráp được, làm tròn xuống). */
  available(warehouseId: string, p: PosProduct): string {
    const parts = this.stockParts(p)
    if (!parts.length) return '0'
    const n = parts.map((x) => toD(this.onHand(warehouseId, x.baseId)).div(x.qtyPerUnit))
    const m = n.reduce((a, b) => (b.lt(a) ? b : a))
    return (p.type === 'COMBO' ? (m.lt(0) ? toD(0) : m.floor()) : m.toDecimalPlaces(4)).toString()
  }

  setting<T = unknown>(key: SettingKey): T {
    const def = SETTING_DEFS[key]
    const k = `${def.scope}:${key}`
    return (this.settingRows.has(k) ? this.settingRows.get(k) : def.default) as T
  }

  /** Khách: SĐT / mã / tên không dấu, nhiều từ; đúng SĐT / mã lên đầu. */
  searchCustomers(q: string, limit = 20): PosCustomer[] {
    const words = tuKhoa(q)
    if (!words.length) return []
    const raw = q.trim().toLowerCase()
    const out: PosCustomer[] = []
    for (const c of this.customers.values()) if (words.every((w) => c.search.includes(w))) out.push(c)
    const exact = (c: PosCustomer) =>
      c.code.toLowerCase() === raw || c.search.split(' ').includes(raw) ? 0 : 1
    return out.sort((a, b) => exact(a) - exact(b) || a.name.localeCompare(b.name, 'vi')).slice(0, limit)
  }

  cashFund(): PosFund | undefined {
    return this.funds.find((f) => f.type === 'CASH')
  }
}
