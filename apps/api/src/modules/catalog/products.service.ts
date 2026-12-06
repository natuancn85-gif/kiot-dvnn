/**
 * Hàng hóa (02 B1): hàng thường / dịch vụ; đơn vị quy đổi = mỗi đơn vị 1 dòng products (master_unit_id + hệ số);
 * thuộc tính; nhiều mã vạch; ngừng kinh doanh chung / theo chi nhánh; xóa = ẩn + "{DEL}" (chặn khi tồn ≠ 0).
 * Tồn, giá vốn, sổ kho chỉ ở đơn vị cơ bản.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Decimal, toD } from '@kiot/domain-core'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool } from '../../db.provider'
import { assertGeneralPriceScope } from './general-price-scope'
import {
  AuditService,
  type AuthContext,
  PermissionService,
  PlatformCodes,
  SettingsService,
  decodeCursor,
  encodeCursor,
  newId,
  idList,
  pageLimit,
  type Page,
} from '../platform'
import { CatalogQuery } from './catalog.query'
import { PriceBookUpdater } from './price-updater'
import { allowedCategoryIds } from './product-group-scope'
import { productMatchSql, productRankSql } from './search-sql'

export interface UnitInput {
  id?: string
  unitName: string
  conversionValue: string
  basePrice: string
  barcode?: string | null
  code?: string
}
export interface ProductInput {
  code?: string
  barcode?: string | null
  name: string
  type?: 'GOODS' | 'SERVICE' | 'COMBO'
  categoryId: string
  brandId?: string | null
  masterProductId?: string | null
  unitName?: string
  basePrice: string
  weight?: string | null
  allowsSale?: boolean
  isRewardPoint?: boolean
  allowFractionQty?: boolean
  isLotTracked?: boolean
  lotRequired?: boolean
  isSerialTracked?: boolean
  serialRequired?: boolean
  vatRateSale?: string | null
  vatRatePurchase?: string | null
  vatCategorySale?: 'RATE' | 'KCT' | 'KKKNT' | null
  applyTaxReduction?: boolean
  minQty?: string | null
  maxQty?: string | null
  description?: string | null
  attributes?: { name: string; value: string }[]
  barcodes?: string[]
  units?: UnitInput[]
  shelfIds?: string[]
  /** Gói 4: thành phần combo (bắt buộc khi type = COMBO) — hàng thường / dịch vụ, SL theo đơn vị của thành phần. */
  components?: { productId: string; quantity: string }[]
}
export interface ComboComponentDto {
  productId: string
  code: string
  name: string
  unitName: string
  quantity: string
  basePrice: string
}

export interface UnitDto {
  id: string
  code: string
  unitName: string
  conversionValue: string
  basePrice: string
  barcode: string | null
  status: string
}
export interface ProductDto {
  id: string
  code: string
  createdAt: string
  barcode: string | null
  name: string
  fullName: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  categoryId: string
  categoryName: string
  brandId: string | null
  brandName: string | null
  masterProductId: string | null
  masterUnitId: string | null
  unitName: string
  conversionValue: string
  basePrice: string
  weight: string | null
  allowsSale: boolean
  isRewardPoint: boolean
  allowFractionQty: boolean
  isLotTracked: boolean
  lotRequired: boolean
  isSerialTracked: boolean
  serialRequired: boolean
  vatRateSale: string | null
  vatRatePurchase: string | null
  vatCategorySale: string | null
  applyTaxReduction: boolean
  minQty: string | null
  maxQty: string | null
  description: string | null
  /** Ảnh đại diện (Gói 1 — migration 0011). */
  imageUrl: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  units: UnitDto[]
  attributes: { name: string; value: string }[]
  barcodes: string[]
  inactiveBranchIds: string[]
  shelfIds: string[]
  /** Gói 4: thành phần combo ([] với hàng thường). */
  components: ComboComponentDto[]
  /** Tồn (đơn vị cơ bản) ở kho / chi nhánh lọc — khi có warehouseId hoặc stock=… */
  onHand?: string
  /** Giá vốn bình quân ở chi nhánh đang làm việc — chỉ khi có quyền cost.view. */
  cost?: string
}

const COLS = `p.*, p.conversion_value::text AS conv, p.base_price::text AS price, p.weight::text AS w,
  p.vat_rate_sale::text AS vs, p.vat_rate_purchase::text AS vp, p.min_qty::text AS mn, p.max_qty::text AS mx,
  c.name AS category_name, b.name AS brand_name,
  COALESCE((SELECT json_agg(json_build_object('id', u.id, 'code', u.code, 'unitName', u.unit_name, 'conversionValue', u.conversion_value::text,
      'basePrice', u.base_price::text, 'barcode', u.barcode, 'status', u.status) ORDER BY u.conversion_value)
    FROM products u WHERE u.master_unit_id = p.id AND u.deleted_at IS NULL), '[]'::json) AS units,
  COALESCE((SELECT json_agg(json_build_object('name', a.name, 'value', a.value) ORDER BY a.name) FROM product_attributes a WHERE a.product_id = p.id), '[]'::json) AS attributes,
  COALESCE((SELECT json_agg(x.barcode ORDER BY x.barcode) FROM product_barcodes x WHERE x.product_id = p.id), '[]'::json) AS barcodes,
  COALESCE((SELECT json_agg(s.branch_id) FROM product_branch_status s WHERE s.product_id = p.id AND NOT s.allows_sale), '[]'::json) AS inactive_branches,
  COALESCE((SELECT json_agg(DISTINCT sh.shelf_id) FROM product_shelves sh WHERE sh.product_id = p.id), '[]'::json) AS shelf_ids,
  COALESCE((SELECT json_agg(json_build_object('productId', f.component_id, 'code', fc.code, 'name', fc.full_name, 'unitName', fc.unit_name,
      'quantity', f.quantity::text, 'basePrice', fc.base_price::text) ORDER BY fc.code)
    FROM product_formulas f JOIN products fc ON fc.id = f.component_id WHERE f.product_id = p.id), '[]'::json) AS components`

const FROM = `FROM products p JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id`

/** Vòng 5 (KV-020): cột sắp xếp danh sách hàng (giá trị cố định — không ghép chuỗi người dùng gửi lên). */
const SORTS = {
  code: { expr: 'p.code', type: 'text' },
  name: { expr: 'lower(p.full_name)', type: 'text' },
  price: { expr: 'p.base_price', type: 'numeric' },
  created: { expr: 'p.created_at', type: 'timestamptz' },
} as const

const s = (v: unknown) => (v === null || v === undefined ? null : String(v))
const toDto = (x: Record<string, unknown>): ProductDto => ({
  id: x.id as string,
  code: x.code as string,
  barcode: s(x.barcode),
  name: x.name as string,
  fullName: x.full_name as string,
  type: x.type as ProductDto['type'],
  categoryId: x.category_id as string,
  categoryName: x.category_name as string,
  brandId: s(x.brand_id),
  brandName: s(x.brand_name),
  masterProductId: s(x.master_product_id),
  masterUnitId: s(x.master_unit_id),
  unitName: x.unit_name as string,
  conversionValue: x.conv as string,
  basePrice: x.price as string,
  weight: s(x.w),
  allowsSale: x.allows_sale as boolean,
  isRewardPoint: x.is_reward_point as boolean,
  allowFractionQty: x.allow_fraction_qty === true,
  isLotTracked: x.is_lot_tracked as boolean,
  lotRequired: x.lot_required as boolean,
  isSerialTracked: x.is_serial_tracked as boolean,
  serialRequired: x.serial_required as boolean,
  vatRateSale: s(x.vs),
  vatRatePurchase: s(x.vp),
  vatCategorySale: s(x.vat_category_sale),
  applyTaxReduction: x.apply_tax_reduction as boolean,
  minQty: s(x.mn),
  maxQty: s(x.mx),
  description: s(x.description),
  imageUrl: (x.image_url as string | null) ?? null,
  status: x.status as ProductDto['status'],
  createdAt: (x.created_at as Date).toISOString(),
  deleted: x.deleted_at !== null,
  units: x.units as UnitDto[],
  attributes: x.attributes as ProductDto['attributes'],
  barcodes: x.barcodes as string[],
  inactiveBranchIds: x.inactive_branches as string[],
  shelfIds: x.shelf_ids as string[],
  components: ((x.components as ComboComponentDto[] | undefined) ?? []).map((c) => ({
    ...c,
    quantity: toD(c.quantity).toString(),
    basePrice: toD(c.basePrice).toString(),
  })),
})

const fullNameOf = (name: string, attrs: { value: string }[] = []) =>
  attrs.length ? `${name.trim()} - ${attrs.map((a) => a.value.trim()).join(' - ')}` : name.trim()

const isInt = (d: Decimal) => d.isInteger()
/** CR-063: đơn vị cân / đo — hàng mới có đơn vị này mặc định được bán số lượng lẻ (cùng danh sách với migration 0034). */
const MEASURE_UNITS = new Set(
  'kg,kí,ký,kilo,kilogam,g,gam,gram,gr,lạng,cân,yến,tạ,tấn,l,lít,lit,ml,m,mét,met,cm,m2,m3'.split(','),
)

@Injectable()
export class ProductsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly codes: PlatformCodes,
    private readonly settings: SettingsService,
    private readonly updater: PriceBookUpdater,
    private readonly perms: PermissionService,
  ) {}

  // ───────────── Đọc ─────────────
  async get(id: string, a?: AuthContext, db: DbPool | DbClient = this.pool): Promise<ProductDto> {
    const r = await db.query(`SELECT ${COLS} ${FROM} WHERE p.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy hàng hóa')
    const dto = toDto(r.rows[0])
    if (a) await this.decorate([dto], a, {})
    return dto
  }

  /** Gắn tồn + giá vốn (theo quyền) cho danh sách. */
  private async decorate(list: ProductDto[], a: AuthContext, o: { warehouseId?: string }) {
    if (!list.length) return
    const combos = list.filter((p) => p.type === 'COMBO')
    const formulas = await CatalogQuery.getFormulas(
      this.pool,
      combos.map((p) => p.id),
    )
    const baseIds = [
      ...new Set([
        ...list.map((p) => p.masterUnitId ?? p.id),
        ...[...formulas.values()].flat().map((c) => c.baseProductId),
      ]),
    ]
    if (a.branchId) {
      // Vòng 7 (KV-025): vị trí theo chi nhánh đang làm (form sửa hàng ghi lại đúng chi nhánh này).
      const sh = await this.pool.query<{ product_id: string; ids: string[] }>(
        `SELECT product_id, array_agg(shelf_id ORDER BY shelf_id) AS ids FROM product_shelves
         WHERE product_id = ANY($1::uuid[]) AND branch_id = $2 GROUP BY product_id`,
        [list.map((p) => p.id), a.branchId],
      )
      const shm = new Map(sh.rows.map((x) => [x.product_id, x.ids]))
      for (const p of list) p.shelfIds = shm.get(p.id) ?? []
      const rows = await StockQuery.onHand(this.pool, {
        productIds: baseIds,
        warehouseId: o.warehouseId,
        branchId: o.warehouseId ? undefined : a.branchId,
      })
      const sum = new Map<string, Decimal>()
      for (const r of rows) sum.set(r.productId, (sum.get(r.productId) ?? toD(0)).plus(r.onHand))
      for (const p of list) {
        const base = sum.get(p.masterUnitId ?? p.id) ?? toD(0)
        p.onHand = p.masterUnitId
          ? base.div(p.conversionValue).toDecimalPlaces(4).toString()
          : base.toString()
      }
      // Combo: tồn = số combo ráp được từ tồn thành phần (nhỏ nhất); không âm.
      for (const p of combos) {
        const fs = formulas.get(p.id) ?? []
        const n = fs.map((c) =>
          (sum.get(c.baseProductId) ?? toD(0)).div(c.quantity.times(c.conversionValue)).floor(),
        )
        p.onHand = n.length ? n.reduce((m, x) => (x.lt(m) ? x : m)).toString() : '0'
        if (toD(p.onHand).isNegative()) p.onHand = '0'
      }
      if (a.permissions.has('cost.view')) {
        const costs = await StockQuery.branchCost(this.pool, { branchId: a.branchId, productIds: baseIds })
        const m = new Map(costs.map((c) => [c.productId, c.avgCost]))
        for (const p of list) {
          const c = m.get(p.masterUnitId ?? p.id)
          if (c) p.cost = (p.masterUnitId ? c.times(p.conversionValue) : c).toDecimalPlaces(6).toString()
        }
        // Combo: giá vốn = Σ giá vốn thành phần × SL.
        for (const p of combos)
          p.cost = (formulas.get(p.id) ?? [])
            .reduce(
              (t, c) => t.plus((m.get(c.baseProductId) ?? toD(0)).times(c.quantity.times(c.conversionValue))),
              toD(0),
            )
            .toDecimalPlaces(6)
            .toString()
      }
    }
  }

  async list(
    a: AuthContext,
    q: {
      q?: string
      categoryId?: string
      brandId?: string
      type?: string
      status?: string
      warehouseId?: string
      stock?: 'in' | 'out' | 'below_min' | 'above_max'
      includeUnits?: boolean
      /** Vòng 5 (KV-019): hàng đã nhập từ NCC này (phiếu nhập hoàn thành). */
      supplierId?: string
      /** Vòng 5 (KV-019): thời gian tạo (ngày, giờ VN). */
      createdFrom?: string
      createdTo?: string
      /** Vòng 5 (KV-019): bán trực tiếp có / không. */
      allowsSale?: boolean
      /** Lọc nhiều điều kiện (KV-057): vị trí (kệ) ở chi nhánh đang làm — 1 hoặc nhiều id. */
      shelfId?: string
      /** Vòng 5 (KV-020): sắp xếp — `code` (mặc định), `name`, `price`, `created`; tiền tố `-` = giảm dần. */
      sort?: string
      /** Vòng 5 (KV-021): trả `total` (số hàng theo bộ lọc) ở trang đầu. */
      withTotal?: boolean
      cursor?: string
      limit?: string
    },
  ): Promise<Page<ProductDto> & { total?: number; sums?: Record<string, string> }> {
    const limit = pageLimit(q.limit)
    const sortKey = (q.sort ?? 'code').replace(/^-/, '') as keyof typeof SORTS
    const sort = SORTS[sortKey] ?? SORTS.code
    const desc = (q.sort ?? '').startsWith('-')
    const cur = decodeCursor<{ code: string; v?: string | null }>(q.cursor)
    // H13: tìm không dấu, nhiều từ, xếp hạng (search-sql.ts). Có từ khóa → lấy hết kết quả theo hạng (≤ 1.000), chia trang theo vị trí.
    const term = q.q?.trim() || null
    // Lọc tồn: tính trên tồn của chi nhánh / kho (đơn vị cơ bản), qua StockQuery cho từng trang → lấy dư rồi lọc.
    const stockFilter = q.stock && a.branchId ? q.stock : undefined
    const where = `WHERE p.deleted_at IS NULL AND ($1::bool OR p.master_unit_id IS NULL)
           AND ($2::text IS NULL OR ${productMatchSql('p', '$2')})
           AND ($3::uuid[] IS NULL OR p.category_id IN (
                 WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = ANY($3) UNION ALL SELECT c2.id FROM categories c2 JOIN t ON c2.parent_id = t.id)
                 SELECT id FROM t))
           AND ($4::uuid[] IS NULL OR p.brand_id = ANY($4)) AND ($5::text[] IS NULL OR p.type = ANY($5))
           AND ($6::text IS NULL OR $6 = 'ALL' OR p.status = $6)
           AND ($7::uuid[] IS NULL OR EXISTS (SELECT 1 FROM purchase_receipt_lines rl JOIN purchase_receipts r ON r.id = rl.receipt_id
                 WHERE r.supplier_id = ANY($7) AND r.status = 'COMPLETED' AND rl.base_product_id = COALESCE(p.master_unit_id, p.id)))
           AND ($8::date IS NULL OR (p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $8)
           AND ($9::date IS NULL OR (p.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $9)
           AND ($10::bool IS NULL OR p.allows_sale = $10)
           AND ($11::uuid[] IS NULL OR EXISTS (SELECT 1 FROM product_shelves sh WHERE sh.shelf_id = ANY($11)
                 AND sh.branch_id = $12 AND sh.product_id IN (p.id, COALESCE(p.master_unit_id, p.id))))
           AND ($13::uuid[] IS NULL OR p.category_id = ANY($13))`
    const params: unknown[] = [
      q.includeUnits ?? false,
      term,
      idList(q.categoryId),
      idList(q.brandId),
      idList(q.type),
      q.status ?? 'ACTIVE',
      idList(q.supplierId),
      q.createdFrom ?? null,
      q.createdTo ?? null,
      q.allowsSale ?? null,
      idList(q.shelfId),
      a.branchId ?? null,
      await allowedCategoryIds(this.pool, a), // CR-050: nhóm hàng được xem (tab Phân quyền khác)
    ]
    if (term) return this.listRanked(a, q, where, params, sort.expr, desc, limit, stockFilter)
    const cmp = desc ? '<' : '>'
    const dir = desc ? 'DESC' : 'ASC'
    const out: ProductDto[] = []
    const sortV = new Map<string, string>()
    let after: { code: string; v: string | null } | null = cur
      ? { code: cur.code, v: cur.v ?? cur.code }
      : null
    let more = true
    while (out.length <= limit && more) {
      const r = await this.pool.query(
        `SELECT ${COLS}, (${sort.expr})::text AS sort_v ${FROM}
         ${where}
           AND ($14::text IS NULL OR ((${sort.expr}), p.code) ${cmp} ($14::${sort.type}, $15::text))
         ORDER BY ${sort.expr} ${dir}, p.code ${dir} LIMIT $16`,
        [...params, after?.v ?? null, after?.code ?? null, limit + 1],
      )
      const page = r.rows.map(toDto)
      for (const x of r.rows) sortV.set(x.id as string, x.sort_v as string)
      more = r.rows.length > limit
      if (!page.length) break
      const lastRow = r.rows[Math.min(r.rows.length, limit) - 1] ?? r.rows[r.rows.length - 1]
      after = { code: lastRow.code as string, v: lastRow.sort_v as string }
      const pageRows = page.slice(0, limit)
      await this.decorate(pageRows, a, { warehouseId: q.warehouseId })
      for (const p of pageRows) {
        if (stockFilter) {
          const oh = toD(p.onHand ?? '0')
          if (stockFilter === 'in' && !oh.gt(0)) continue
          if (stockFilter === 'out' && oh.gt(0)) continue
          if (stockFilter === 'below_min' && !(p.minQty !== null && oh.lt(p.minQty))) continue
          if (stockFilter === 'above_max' && !(p.maxQty !== null && oh.gt(p.maxQty))) continue
        }
        out.push(p)
      }
      if (!stockFilter) break
    }
    const items = out.slice(0, limit)
    const hasMore = out.length > limit || more
    const lastItem = items[items.length - 1]
    // Tổng số hàng theo bộ lọc (không tính bộ lọc tồn — tồn tính sau theo từng trang).
    const total =
      q.withTotal && !q.cursor && !stockFilter
        ? ((await this.pool.query(`SELECT count(*)::int AS n FROM products p ${where}`, params)).rows[0]
            ?.n as number)
        : undefined
    // Vòng 7 (KV-021): dòng tổng tồn kho (đơn vị cơ bản, hàng thường — không tính đơn vị quy đổi, combo, dịch vụ).
    let sums: Record<string, string> | undefined
    if (total !== undefined && a.branchId) {
      const ids = (
        await this.pool.query<{ id: string }>(
          `SELECT p.id FROM products p ${where} AND p.master_unit_id IS NULL AND p.type = 'GOODS'`,
          params,
        )
      ).rows.map((x) => x.id)
      const onHand = ids.length
        ? await StockQuery.sumOnHand(this.pool, {
            productIds: ids,
            warehouseId: q.warehouseId,
            branchId: q.warehouseId ? undefined : a.branchId,
          })
        : '0'
      sums = { onHand: onHand.toString() }
    }
    return {
      items,
      nextCursor:
        hasMore && lastItem
          ? encodeCursor({ code: lastItem.code, v: sortV.get(lastItem.id) ?? lastItem.code })
          : null,
      ...(total !== undefined ? { total } : {}),
      ...(sums ? { sums } : {}),
    }
  }

  /** H13: danh sách khi có từ khóa — xếp theo hạng khớp rồi theo cột sắp xếp; con trỏ = vị trí. */
  private async listRanked(
    a: AuthContext,
    q: { cursor?: string; withTotal?: boolean; warehouseId?: string },
    where: string,
    params: unknown[],
    sortExpr: string,
    desc: boolean,
    limit: number,
    stockFilter?: 'in' | 'out' | 'below_min' | 'above_max',
  ): Promise<Page<ProductDto> & { total?: number; sums?: Record<string, string> }> {
    const dir = desc ? 'DESC' : 'ASC'
    const r = await this.pool.query(
      `SELECT ${COLS} ${FROM} ${where}
       ORDER BY ${productRankSql('p', '$2')}, ${sortExpr} ${dir}, p.code ${dir} LIMIT 1000`,
      params,
    )
    let rows = r.rows.map(toDto)
    if (stockFilter) {
      await this.decorate(rows, a, { warehouseId: q.warehouseId })
      rows = rows.filter((p) => {
        const oh = toD(p.onHand ?? '0')
        if (stockFilter === 'in') return oh.gt(0)
        if (stockFilter === 'out') return !oh.gt(0)
        if (stockFilter === 'below_min') return p.minQty !== null && oh.lt(p.minQty)
        return p.maxQty !== null && oh.gt(p.maxQty)
      })
    }
    const from = decodeCursor<{ i: number }>(q.cursor)?.i ?? 0
    const items = rows.slice(from, from + limit)
    if (!stockFilter) await this.decorate(items, a, { warehouseId: q.warehouseId })
    const next = from + limit
    const first = q.withTotal && !q.cursor
    let sums: Record<string, string> | undefined
    if (first && a.branchId) {
      const ids = rows.filter((p) => !p.masterUnitId && p.type === 'GOODS').map((p) => p.id)
      const onHand = ids.length
        ? await StockQuery.sumOnHand(this.pool, {
            productIds: ids,
            warehouseId: q.warehouseId,
            branchId: q.warehouseId ? undefined : a.branchId,
          })
        : '0'
      sums = { onHand: onHand.toString() }
    }
    return {
      items,
      nextCursor: next < rows.length ? encodeCursor({ i: next }) : null,
      ...(first ? { total: rows.length } : {}),
      ...(sums ? { sums } : {}),
    }
  }

  // ───────────── Kiểm dữ liệu ─────────────
  private async validate(tx: DbClient, b: ProductInput, existingIds: string[], keepCodes: string[] = []) {
    if (b.type === 'COMBO') await this.validateCombo(tx, b, existingIds)
    else if (b.components?.length)
      throw new DomainError('VALIDATION_FAILED', 'Chỉ hàng combo mới có thành phần')
    if (toD(b.basePrice).isNegative()) throw new DomainError('VALIDATION_FAILED', 'Giá bán không được âm')
    await this.assertCodesFree(
      tx,
      [b.code, ...(b.units ?? []).map((u) => u.code)].filter((c) => !c || !keepCodes.includes(c.trim())),
      existingIds,
    )
    // FOR SHARE (CR-056): giữ nhóm hàng tới hết giao dịch → lệnh xóa nhóm (FOR UPDATE rồi đếm hàng) phải chờ.
    const cat = await tx.query(`SELECT 1 FROM categories WHERE id = $1 AND deleted_at IS NULL FOR SHARE`, [
      b.categoryId,
    ])
    if (!cat.rowCount) throw new DomainError('VALIDATION_FAILED', 'Nhóm hàng không tồn tại')
    if (b.isLotTracked && !(await this.settings.get<boolean>('lot_tracking_enabled', null, tx)))
      throw new DomainError('VALIDATION_FAILED', 'Chưa bật quản lý Lô – Hạn sử dụng trong Thiết lập')
    const units = b.units ?? []
    const seen = new Set<string>()
    for (const u of units) {
      const c = toD(u.conversionValue)
      if (!c.gt(1))
        throw new DomainError('VALIDATION_FAILED', `Đơn vị "${u.unitName}": hệ số quy đổi phải lớn hơn 1`)
      if (b.isSerialTracked && !isInt(c))
        throw new DomainError(
          'VALIDATION_FAILED',
          `Hàng theo dõi Serial/IMEI: hệ số quy đổi của "${u.unitName}" phải là số nguyên`,
        )
      const key = u.unitName.trim().toLowerCase()
      if (!key || key === (b.unitName ?? '').trim().toLowerCase() || seen.has(key))
        throw new DomainError('VALIDATION_FAILED', `Tên đơn vị "${u.unitName}" bị trùng`)
      seen.add(key)
      if (toD(u.basePrice).isNegative()) throw new DomainError('VALIDATION_FAILED', 'Giá bán không được âm')
    }
    // CR-035: Serial/IMEI bật theo chi nhánh — đánh dấu hàng theo dõi serial khi ít nhất 1 chi nhánh đã bật.
    if (
      b.isSerialTracked &&
      !(
        await tx.query(
          `SELECT 1 FROM settings WHERE key = 'serial_tracking_enabled' AND scope = 'BRANCH' AND value = 'true'::jsonb LIMIT 1`,
        )
      ).rowCount
    )
      throw new DomainError('VALIDATION_FAILED', 'Chưa chi nhánh nào bật quản lý Serial/IMEI trong Thiết lập')
    if ((b.type ?? 'GOODS') === 'SERVICE' && (b.isLotTracked || b.isSerialTracked || units.length))
      throw new DomainError('VALIDATION_FAILED', 'Dịch vụ không có tồn kho, lô, serial, đơn vị quy đổi')
    // Cắt khoảng trắng TRƯỚC khi kiểm trùng (CR-056) — lúc lưu cũng cắt, nên " 893… " phải trùng với "893…".
    const all = [b.barcode, ...(b.barcodes ?? []), ...units.map((u) => u.barcode)]
      .map((x) => x?.trim())
      .filter((x): x is string => !!x)
    if (new Set(all).size !== all.length)
      throw new DomainError('VALIDATION_FAILED', 'Mã vạch bị trùng trong cùng hàng')
    if (all.length) {
      const r = await tx.query<{ barcode: string; code: string }>(
        `SELECT barcode, code FROM products WHERE barcode = ANY($1::text[]) AND deleted_at IS NULL AND NOT (id = ANY($2::uuid[]))
         UNION ALL SELECT x.barcode, p.code FROM product_barcodes x JOIN products p ON p.id = x.product_id
           WHERE x.barcode = ANY($1::text[]) AND NOT (p.id = ANY($2::uuid[]))`,
        [all, existingIds],
      )
      if (r.rows.length)
        throw new DomainError(
          'DUPLICATE_VALUE',
          `Mã vạch ${r.rows[0]!.barcode} đã dùng cho hàng ${r.rows[0]!.code}`,
          { barcode: r.rows[0]!.barcode },
        )
    }
  }

  /** Gói 4: combo = nhiều hàng bán chung 1 giá; không tồn riêng (xuất kho theo thành phần), không đơn vị quy đổi / lô / serial. */
  /**
   * CR-044 (T7): mã hàng không phân biệt hoa / thường — "sp002" trùng "SP002" (quét / tìm mã không phân biệt).
   * Chỉ kiểm lúc tạo / sửa (dữ liệu cũ có thể đã trùng kiểu này nên không đặt ràng buộc CSDL).
   */
  private async assertCodesFree(tx: DbClient, codes: (string | null | undefined)[], existingIds: string[]) {
    const cs = codes.map((c) => c?.trim()).filter((c): c is string => !!c)
    const lower = cs.map((c) => c.toLowerCase())
    const dup = lower.find((c, i) => lower.indexOf(c) !== i)
    if (dup) throw new DomainError('DUPLICATE_VALUE', `Mã hàng "${cs[lower.indexOf(dup)]}" bị nhập 2 lần`)
    if (!cs.length) return
    // CR-059: khóa theo từng mã (không phân biệt hoa / thường) tới hết giao dịch → 2 người tạo "sp01" / "SP01" cùng lúc phải
    // lần lượt, kể cả khi chỉ mục duy nhất `lower(code)` chưa tạo được vì dữ liệu cũ đã trùng.
    for (const c of [...new Set(lower)].sort())
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext('product-code:' || $1))`, [c])
    const r = await tx.query<{ code: string; name: string }>(
      `SELECT code, full_name AS name FROM products WHERE lower(code) = ANY($1::text[]) AND NOT (id = ANY($2::uuid[])) LIMIT 1`,
      [lower, existingIds],
    )
    const x = r.rows[0]
    if (x)
      throw new DomainError(
        'DUPLICATE_VALUE',
        `Mã hàng ${x.code} đã có (${x.name}) — mã không phân biệt hoa / thường`,
      )
  }

  private async validateCombo(tx: DbClient, b: ProductInput, existingIds: string[]) {
    const comps = b.components ?? []
    if (!comps.length) throw new DomainError('VALIDATION_FAILED', 'Combo cần ít nhất 1 hàng thành phần')
    if (comps.length > 50) throw new DomainError('VALIDATION_FAILED', 'Combo tối đa 50 hàng thành phần')
    if (b.units?.length || b.isLotTracked || b.isSerialTracked)
      throw new DomainError('VALIDATION_FAILED', 'Combo không có đơn vị quy đổi, lô, serial')
    const ids = comps.map((c) => c.productId)
    if (new Set(ids).size !== ids.length)
      throw new DomainError('VALIDATION_FAILED', 'Combo có hàng thành phần bị trùng')
    if (ids.some((x) => existingIds.includes(x)))
      throw new DomainError('VALIDATION_FAILED', 'Combo không chứa chính nó')
    for (const c of comps)
      if (!toD(c.quantity || '0').gt(0))
        throw new DomainError('VALIDATION_FAILED', 'Số lượng thành phần phải > 0')
    const r = await tx.query<{ id: string; code: string; type: string; deleted: boolean }>(
      // FOR SHARE (CR-056): hàng thành phần không bị xóa (remove khóa FOR UPDATE) trong lúc combo đang lưu.
      `SELECT id, code, type, deleted_at IS NOT NULL AS deleted FROM products WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE`,
      [ids],
    )
    if (r.rowCount !== ids.length || r.rows.some((x) => x.deleted))
      throw new DomainError('VALIDATION_FAILED', 'Có hàng thành phần không tồn tại / đã xóa')
    const bad = r.rows.find((x) => x.type === 'COMBO')
    if (bad) throw new DomainError('VALIDATION_FAILED', `${bad.code} là combo — combo không lồng combo`)
  }

  private async writeChildren(tx: DbClient, id: string, b: ProductInput) {
    if (b.components) {
      await tx.query(
        `DELETE FROM product_formulas WHERE product_id = $1 AND NOT (component_id = ANY($2::uuid[]))`,
        [id, b.components.map((c) => c.productId)],
      )
      for (const c of b.components)
        await tx.query(
          `INSERT INTO product_formulas(id, product_id, component_id, quantity) VALUES ($1,$2,$3,$4)
           ON CONFLICT (product_id, component_id) DO UPDATE SET quantity = EXCLUDED.quantity
           WHERE product_formulas.quantity <> EXCLUDED.quantity`,
          [newId(), id, c.productId, c.quantity],
        )
    }
    if (b.attributes) {
      await tx.query(
        `DELETE FROM product_attributes WHERE product_id = $1 AND NOT (name = ANY($2::text[]))`,
        [id, b.attributes.map((x) => x.name.trim())],
      )
      for (const at of b.attributes)
        await tx.query(
          `INSERT INTO product_attributes(id, product_id, name, value) VALUES ($1,$2,$3,$4)
           ON CONFLICT (product_id, name) DO UPDATE SET value = EXCLUDED.value WHERE product_attributes.value <> EXCLUDED.value`,
          [newId(), id, at.name.trim(), at.value.trim()],
        )
    }
    if (b.barcodes) {
      const list = b.barcodes.map((x) => x.trim()).filter(Boolean)
      await tx.query(
        `DELETE FROM product_barcodes WHERE product_id = $1 AND NOT (barcode = ANY($2::text[]))`,
        [id, list],
      )
      for (const bc of list)
        await tx.query(
          `INSERT INTO product_barcodes(id, product_id, barcode) VALUES ($1,$2,$3) ON CONFLICT (barcode) DO NOTHING`,
          [newId(), id, bc],
        )
    }
  }

  private async recordPrice(
    tx: DbClient,
    productId: string,
    oldPrice: string | null,
    newPrice: string,
    by: string,
  ) {
    if (oldPrice !== null && toD(oldPrice).eq(newPrice)) return false
    await tx.query(
      `INSERT INTO price_history(price_book_id, product_id, old_price, new_price, changed_by) VALUES (NULL,$1,$2,$3,$4)`,
      [productId, oldPrice, newPrice, by],
    )
    return true
  }

  /**
   * Thương hiệu gắn cho hàng phải còn dùng (CR-056). Giữ khóa FOR SHARE tới hết giao dịch → lệnh xóa thương hiệu
   * (khóa FOR UPDATE rồi mới đếm hàng) phải chờ, không thể xóa lọt khi hàng này đang lưu.
   */
  private async assertBrandUsable(tx: DbClient, brandId: string | null | undefined) {
    if (!brandId) return
    const r = await tx.query(`SELECT 1 FROM brands WHERE id = $1 AND deleted_at IS NULL FOR SHARE`, [brandId])
    if (!r.rowCount)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Thương hiệu đã chọn vừa bị xóa — tải lại trang rồi chọn thương hiệu khác',
        { field: 'brandId' },
      )
  }

  // ───────────── Ghi ─────────────
  async create(tx: DbClient, a: AuthContext, b: ProductInput, o: { bulk?: boolean } = {}): Promise<string> {
    await this.validate(tx, b, [])
    await this.assertBrandUsable(tx, b.brandId)
    const id = newId()
    const code = b.code?.trim() || (await this.codes.next(tx, 'SP'))
    const fullName = fullNameOf(b.name, b.attributes)
    await tx.query(
      `INSERT INTO products(id, code, barcode, name, full_name, type, category_id, brand_id, master_product_id, unit_name, base_price, weight,
         allows_sale, is_reward_point, is_lot_tracked, lot_required, is_serial_tracked, serial_required, vat_rate_sale, vat_rate_purchase,
         vat_category_sale, apply_tax_reduction, min_qty, max_qty, description, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$26)`,
      [
        id,
        code,
        b.barcode?.trim() || null,
        b.name.trim(),
        fullName,
        b.type ?? 'GOODS',
        b.categoryId,
        b.brandId ?? null,
        b.masterProductId ?? null,
        b.unitName?.trim() ?? '',
        b.basePrice,
        b.weight ?? null,
        b.allowsSale ?? true,
        b.isRewardPoint ?? true,
        b.isLotTracked ?? false,
        b.lotRequired ?? false,
        b.isSerialTracked ?? false,
        b.serialRequired ?? false,
        b.vatRateSale ?? null,
        b.vatRatePurchase ?? null,
        b.vatCategorySale ?? null,
        b.applyTaxReduction ?? false,
        b.minQty ?? null,
        b.maxQty ?? null,
        b.description ?? null,
        a.userId,
      ],
    )
    // CR-063: cờ bán số lượng lẻ — chỉ của chính hàng này (đơn vị quy đổi lốc / thùng luôn bán số nguyên). Hàng mới không
    // nói rõ: đơn vị cân / đo (kg, lít, mét…) thì bật sẵn.
    await tx.query(`UPDATE products SET allow_fraction_qty = $2 WHERE id = $1`, [
      id,
      b.allowFractionQty ?? MEASURE_UNITS.has((b.unitName ?? '').trim().toLowerCase()),
    ])
    await this.writeChildren(tx, id, b)
    await this.recordPrice(tx, id, null, b.basePrice, a.userId)
    for (const u of b.units ?? []) await this.insertUnit(tx, a, id, b, u)
    await this.setShelves(tx, id, a.branchId, b.shelfIds)
    if (!o.bulk) {
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'CREATE',
        entityType: 'product',
        entityId: id,
        entityCode: code,
        after: { ...b, code },
      })
      await this.updater.markDependents(tx, 'GENERAL')
    }
    return id
  }

  private async insertUnit(tx: DbClient, a: AuthContext, baseId: string, b: ProductInput, u: UnitInput) {
    const uid = newId()
    const code = u.code?.trim() || (await this.codes.next(tx, 'SP'))
    await tx.query(
      `INSERT INTO products(id, code, barcode, name, full_name, type, category_id, brand_id, master_product_id, master_unit_id, unit_name,
         conversion_value, base_price, allows_sale, is_reward_point, is_lot_tracked, lot_required, is_serial_tracked, serial_required,
         vat_rate_sale, vat_rate_purchase, vat_category_sale, apply_tax_reduction, description, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$25)`,
      [
        uid,
        code,
        u.barcode?.trim() || null,
        b.name.trim(),
        fullNameOf(b.name, b.attributes),
        b.type ?? 'GOODS',
        b.categoryId,
        b.brandId ?? null,
        b.masterProductId ?? null,
        baseId,
        u.unitName.trim(),
        u.conversionValue,
        u.basePrice,
        b.allowsSale ?? true,
        b.isRewardPoint ?? true,
        b.isLotTracked ?? false,
        b.lotRequired ?? false,
        b.isSerialTracked ?? false,
        b.serialRequired ?? false,
        b.vatRateSale ?? null,
        b.vatRatePurchase ?? null,
        b.vatCategorySale ?? null,
        b.applyTaxReduction ?? false,
        b.description ?? null,
        a.userId,
      ],
    )
    await this.recordPrice(tx, uid, null, u.basePrice, a.userId)
    return uid
  }

  private async setShelves(tx: DbClient, id: string, branchId: string | undefined, shelfIds?: string[]) {
    if (!shelfIds || !branchId) return
    await tx.query(`DELETE FROM product_shelves WHERE product_id = $1 AND branch_id = $2`, [id, branchId])
    for (const sh of shelfIds)
      await tx.query(
        `INSERT INTO product_shelves(product_id, branch_id, shelf_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [id, branchId, sh],
      )
  }

  /**
   * Sửa hàng (đơn vị cơ bản): thông tin chung áp cho mọi đơn vị; units = danh sách mới (có id = sửa, không id = thêm,
   * thiếu = ẩn đơn vị đó). Đổi hệ số không làm sai chứng từ cũ (chứng từ lưu hệ số lúc lập).
   */
  async update(
    tx: DbClient,
    a: AuthContext,
    id: string,
    b: ProductInput,
    o: { bulk?: boolean } = {},
  ): Promise<void> {
    // Khóa hàng + các đơn vị quy đổi TRƯỚC khi đọc (CR-056): sửa và xóa cùng lúc phải lần lượt, bên sau thấy dữ liệu mới.
    await this.lockFamily(tx, id)
    const before = await this.get(id, undefined, tx)
    if (before.deleted) throw new DomainError('NOT_FOUND', 'Hàng hóa đã bị xóa')
    if (before.masterUnitId)
      throw new DomainError('VALIDATION_FAILED', 'Sửa đơn vị quy đổi từ hàng đơn vị cơ bản')
    if (b.type && b.type !== before.type)
      throw new DomainError('VALIDATION_FAILED', 'Không đổi loại hàng sau khi tạo')
    const unitIds = before.units.map((u) => u.id)
    await this.validate(
      tx,
      { ...b, type: before.type },
      [id, ...unitIds],
      [before.code, ...before.units.map((u) => u.code)],
    )
    await tx.query(`SELECT 1 FROM products WHERE id = $1 FOR UPDATE`, [id])
    // Chỉ kiểm khi ĐỔI thương hiệu — hàng cũ còn gắn thương hiệu đã xóa vẫn sửa các thông tin khác được.
    if (b.brandId && b.brandId !== before.brandId) await this.assertBrandUsable(tx, b.brandId)
    // CR-035: bỏ theo dõi serial khi còn serial trong kho / đang chuyển → chặn (như KiotViet).
    if (before.isSerialTracked && b.isSerialTracked === false) {
      const left = await tx.query(
        `SELECT 1 FROM product_serials WHERE product_id = $1 AND status IN ('IN_STOCK','IN_TRANSIT') LIMIT 1`,
        [id],
      )
      if (left.rowCount)
        throw new DomainError(
          'VALIDATION_FAILED',
          'Hàng còn Serial/IMEI trong kho — bán / xuất hết trước khi bỏ quản lý theo serial',
        )
    }
    const fullName = fullNameOf(b.name, b.attributes ?? before.attributes)
    const code = b.code?.trim() || before.code
    await tx.query(
      `UPDATE products SET code = $2, barcode = $3, name = $4, full_name = $5, category_id = $6, brand_id = $7, master_product_id = $8,
         unit_name = $9, base_price = $10, weight = $11, allows_sale = $12, is_reward_point = $13, is_lot_tracked = $14, lot_required = $15,
         is_serial_tracked = $16, serial_required = $17, vat_rate_sale = $18, vat_rate_purchase = $19, vat_category_sale = $20,
         apply_tax_reduction = $21, min_qty = $22, max_qty = $23, description = $24, updated_by = $25, updated_at = now() WHERE id = $1`,
      [
        id,
        code,
        b.barcode === undefined ? before.barcode : b.barcode?.trim() || null,
        b.name.trim(),
        fullName,
        b.categoryId,
        b.brandId === undefined ? before.brandId : b.brandId,
        b.masterProductId === undefined ? before.masterProductId : b.masterProductId,
        b.unitName?.trim() ?? before.unitName,
        b.basePrice,
        b.weight === undefined ? before.weight : b.weight,
        b.allowsSale ?? before.allowsSale,
        b.isRewardPoint ?? before.isRewardPoint,
        b.isLotTracked ?? before.isLotTracked,
        b.lotRequired ?? before.lotRequired,
        b.isSerialTracked ?? before.isSerialTracked,
        b.serialRequired ?? before.serialRequired,
        b.vatRateSale === undefined ? before.vatRateSale : b.vatRateSale,
        b.vatRatePurchase === undefined ? before.vatRatePurchase : b.vatRatePurchase,
        b.vatCategorySale === undefined ? before.vatCategorySale : b.vatCategorySale,
        b.applyTaxReduction ?? before.applyTaxReduction,
        b.minQty === undefined ? before.minQty : b.minQty,
        b.maxQty === undefined ? before.maxQty : b.maxQty,
        b.description === undefined ? before.description : b.description,
        a.userId,
      ],
    )
    // CR-063: cờ bán số lượng lẻ — chỉ của chính hàng này (đơn vị quy đổi lốc / thùng luôn bán số nguyên).
    if (b.allowFractionQty !== undefined)
      await tx.query(`UPDATE products SET allow_fraction_qty = $2 WHERE id = $1`, [id, b.allowFractionQty])
    await this.writeChildren(tx, id, b)
    let priceChanged = await this.recordPrice(tx, id, before.basePrice, b.basePrice, a.userId)
    // CR-058 (PB1): giá bán chung áp cho MỌI chi nhánh → đổi giá của hàng đã có cần quyền sửa hàng ở mọi chi nhánh.
    let oldPriceChanged = priceChanged
    // Thông tin chung chép xuống các đơn vị.
    await tx.query(
      `UPDATE products u SET name = p.name, full_name = p.full_name, category_id = p.category_id, brand_id = p.brand_id,
         master_product_id = p.master_product_id, allows_sale = p.allows_sale, is_reward_point = p.is_reward_point,
         is_lot_tracked = p.is_lot_tracked, lot_required = p.lot_required, is_serial_tracked = p.is_serial_tracked,
         serial_required = p.serial_required, vat_rate_sale = p.vat_rate_sale, vat_rate_purchase = p.vat_rate_purchase,
         vat_category_sale = p.vat_category_sale, apply_tax_reduction = p.apply_tax_reduction, updated_by = $2, updated_at = now()
       FROM products p WHERE p.id = $1 AND u.master_unit_id = p.id AND u.deleted_at IS NULL`,
      [id, a.userId],
    )
    if (b.units) {
      const keep = new Set(b.units.filter((u) => u.id).map((u) => u.id!))
      // Bỏ đơn vị quy đổi = xóa hàng đơn vị đó, làm đủ bước như `remove` (CR-056): chặn khi combo đang dùng,
      // nhả mã, gỡ mã vạch phụ + giá trong bảng giá.
      const gone = before.units.filter((u) => !keep.has(u.id)).map((u) => u.id)
      if (gone.length) {
        await this.assertNotInCombo(tx, gone)
        await this.softDelete(tx, a, gone)
      }
      for (const u of b.units) {
        if (!u.id) {
          await this.insertUnit(tx, a, id, b, u)
          priceChanged = true
          continue
        }
        const old = before.units.find((x) => x.id === u.id)
        if (!old) throw new DomainError('VALIDATION_FAILED', 'Đơn vị không thuộc hàng này')
        await tx.query(
          `UPDATE products SET unit_name = $2, conversion_value = $3, base_price = $4, barcode = $5, code = $6, updated_by = $7, updated_at = now() WHERE id = $1`,
          [
            u.id,
            u.unitName.trim(),
            u.conversionValue,
            u.basePrice,
            u.barcode?.trim() || null,
            u.code?.trim() || old.code,
            a.userId,
          ],
        )
        if (await this.recordPrice(tx, u.id, old.basePrice, u.basePrice, a.userId))
          priceChanged = oldPriceChanged = true
      }
    }
    await this.setShelves(tx, id, a.branchId, b.shelfIds)
    // Đổi giá chung (cả khi nhập Excel) → cần quyền ở mọi chi nhánh (CR-058 PB1).
    if (oldPriceChanged) await assertGeneralPriceScope(this.perms, tx, a, 'catalog.product.update')
    if (o.bulk) {
      // CR-058 (PR7): nhập Excel cập nhật hàng có sẵn — đổi giá bán thì vẫn ghi lịch sử từng hàng (còn lại ghi 1 dòng tổng).
      if (oldPriceChanged)
        await this.audit.write(tx, a, {
          module: 'catalog',
          action: 'UPDATE',
          entityType: 'product',
          entityId: id,
          entityCode: code,
          before: { basePrice: before.basePrice },
          after: { basePrice: b.basePrice, source: 'import' },
        })
      return
    }
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'UPDATE',
      entityType: 'product',
      entityId: id,
      entityCode: code,
      before,
      after: b,
    })
    if (priceChanged) await this.updater.markDependents(tx, 'GENERAL')
  }

  /** Đặt / bỏ ảnh đại diện (áp cho cả đơn vị quy đổi để máy bán hiện ảnh ở mọi đơn vị). */
  async setImage(tx: DbClient, a: AuthContext, id: string, url: string | null) {
    const r = await tx.query<{ code: string; image_url: string | null }>(
      `SELECT code, image_url FROM products WHERE id = $1 AND deleted_at IS NULL AND master_unit_id IS NULL FOR UPDATE`,
      [id],
    )
    const old = r.rows[0]
    if (!old) throw new DomainError('NOT_FOUND', 'Không tìm thấy hàng hóa (chọn hàng đơn vị cơ bản)')
    await tx.query(
      `UPDATE products SET image_url = $2, updated_by = $3, updated_at = now() WHERE id = $1 OR master_unit_id = $1`,
      [id, url, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'UPDATE',
      entityType: 'product',
      entityId: id,
      entityCode: old.code,
      before: { imageUrl: old.image_url },
      after: { imageUrl: url },
    })
  }

  /** CR-056: đổi / bỏ thương hiệu cho nhiều hàng cùng lúc (cả các đơn vị quy đổi) — để dọn thương hiệu trước khi xóa. */
  async setBrand(tx: DbClient, a: AuthContext, ids: string[], brandId: string | null): Promise<number> {
    if (!ids.length) throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 hàng hóa')
    await this.assertBrandUsable(tx, brandId)
    const r = await tx.query<{ id: string; code: string; brand_id: string | null }>(
      `SELECT id, code, brand_id FROM products
       WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL AND master_unit_id IS NULL ORDER BY id FOR UPDATE`,
      [ids],
    )
    if (r.rows.length < new Set(ids).size)
      throw new DomainError(
        'NOT_FOUND',
        `${new Set(ids).size - r.rows.length} hàng hóa không tồn tại hoặc đã bị xóa`,
      )
    let n = 0
    for (const p of r.rows) {
      if (p.brand_id === brandId) continue
      await tx.query(
        `UPDATE products SET brand_id = $2, updated_by = $3, updated_at = now() WHERE id = $1 OR master_unit_id = $1`,
        [p.id, brandId, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'UPDATE',
        entityType: 'product',
        entityId: p.id,
        entityCode: p.code,
        before: { brandId: p.brand_id },
        after: { brandId },
      })
      n++
    }
    return n
  }

  /** KV-041: đổi nhóm hàng cho nhiều hàng cùng lúc (cả các đơn vị quy đổi). Trả số hàng đã đổi. */
  async setCategory(tx: DbClient, a: AuthContext, ids: string[], categoryId: string): Promise<number> {
    if (!ids.length) throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 hàng hóa') // CR-044 (T7)
    const c = await tx.query(`SELECT 1 FROM categories WHERE id = $1 AND deleted_at IS NULL FOR SHARE`, [
      categoryId,
    ])
    if (!c.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm hàng')
    const r = await tx.query<{ id: string; code: string; category_id: string | null }>(
      `SELECT id, code, category_id FROM products
       WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL AND master_unit_id IS NULL ORDER BY id FOR UPDATE`,
      [ids],
    )
    // CR-044 (T7): id không có / đã xóa / là đơn vị quy đổi → báo rõ, không trả "updated: 0" im lặng.
    if (r.rows.length < new Set(ids).size)
      throw new DomainError(
        'NOT_FOUND',
        `${new Set(ids).size - r.rows.length} hàng hóa không tồn tại hoặc đã bị xóa`,
      )
    for (const p of r.rows) {
      if (p.category_id === categoryId) continue
      await tx.query(
        `UPDATE products SET category_id = $2, updated_by = $3, updated_at = now() WHERE id = $1 OR master_unit_id = $1`,
        [p.id, categoryId, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'UPDATE',
        entityType: 'product',
        entityId: p.id,
        entityCode: p.code,
        before: { categoryId: p.category_id },
        after: { categoryId },
      })
    }
    return r.rows.length
  }

  /** Ngừng / cho kinh doanh: không có branchIds = toàn hệ thống; có = theo chi nhánh. Áp cho cả các đơn vị quy đổi. */
  async setActive(
    tx: DbClient,
    a: AuthContext,
    id: string,
    active: boolean,
    branchIds?: string[],
    o: { bulk?: boolean } = {},
  ): Promise<void> {
    const p = await this.get(id, undefined, tx)
    if (p.deleted) throw new DomainError('NOT_FOUND', 'Hàng hóa đã bị xóa')
    const ids = [p.masterUnitId ?? p.id, ...(p.masterUnitId ? [] : p.units.map((u) => u.id))]
    if (!branchIds?.length) {
      await tx.query(
        `UPDATE products SET status = $2, updated_by = $3, updated_at = now() WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [ids, active ? 'ACTIVE' : 'INACTIVE', a.userId],
      )
      if (active)
        await tx.query(
          `DELETE FROM product_branch_status WHERE product_id = ANY($1::uuid[]) AND NOT allows_sale`,
          [ids],
        )
    } else
      for (const pid of ids)
        for (const b of branchIds)
          await tx.query(
            `INSERT INTO product_branch_status(product_id, branch_id, allows_sale) VALUES ($1,$2,$3)
             ON CONFLICT (product_id, branch_id) DO UPDATE SET allows_sale = EXCLUDED.allows_sale`,
            [pid, b, active],
          )
    if (o.bulk) return
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: active ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'product',
      entityId: id,
      entityCode: p.code,
      after: { branchIds: branchIds ?? 'ALL' },
    })
  }

  /** Xóa = ẩn; chặn khi tồn ≠ 0 ở bất kỳ kho nào. Tên đổi thành "… {DEL}" để chứng từ cũ hiện rõ; mã + mã vạch được giải phóng. */
  /** Khóa FOR UPDATE hàng `id`, hàng đơn vị cơ bản của nó và mọi đơn vị quy đổi (thứ tự id → không khóa chéo). */
  private async lockFamily(tx: DbClient, id: string) {
    await tx.query(
      `SELECT 1 FROM products p
       WHERE p.id = $1 OR p.master_unit_id = $1 OR p.id = (SELECT master_unit_id FROM products WHERE id = $1)
          OR p.master_unit_id = (SELECT master_unit_id FROM products WHERE id = $1)
       ORDER BY p.id FOR UPDATE`,
      [id],
    )
  }

  /** Gói 4: hàng đang là thành phần của combo chưa xóa → chặn (combo bán ra sẽ thiếu thành phần). */
  private async assertNotInCombo(tx: DbClient, ids: string[]) {
    const inCombo = await tx.query<{ code: string }>(
      `SELECT c.code FROM product_formulas f JOIN products c ON c.id = f.product_id
       WHERE f.component_id = ANY($1::uuid[]) AND c.deleted_at IS NULL ORDER BY c.code LIMIT 5`,
      [ids],
    )
    if (inCombo.rowCount)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Hàng đang nằm trong combo ${inCombo.rows.map((x) => x.code).join(', ')} — sửa combo trước khi xóa`,
      )
  }

  /** Xóa mềm: nhả mã ({DEL}), bỏ mã vạch, gỡ mã vạch phụ + giá trong bảng giá. Dùng chung cho xóa hàng và bỏ đơn vị quy đổi. */
  private async softDelete(tx: DbClient, a: AuthContext, ids: string[]) {
    await tx.query(
      `UPDATE products SET deleted_at = now(), status = 'INACTIVE', barcode = NULL,
         name = name || ' {DEL}', full_name = full_name || ' {DEL}', code = code || '{DEL}' || substr(id::text, 1, 8),
         updated_by = $2, updated_at = now()
       WHERE id = ANY($1::uuid[])`,
      [ids, a.userId],
    )
    await tx.query(`DELETE FROM product_barcodes WHERE product_id = ANY($1::uuid[])`, [ids])
    await tx.query(`DELETE FROM price_book_items WHERE product_id = ANY($1::uuid[])`, [ids])
  }

  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    await this.lockFamily(tx, id) // CR-056: xóa và sửa cùng lúc phải lần lượt
    const p = await this.get(id, undefined, tx)
    if (p.deleted) throw new DomainError('NOT_FOUND', 'Hàng hóa đã bị xóa')
    const baseId = p.masterUnitId ?? p.id
    await this.assertNotInCombo(tx, p.masterUnitId ? [p.id] : [p.id, ...p.units.map((u) => u.id)])
    const stock = (await StockQuery.onHand(tx, { productIds: [baseId] })).filter((r) => !r.onHand.isZero())
    if (stock.length)
      throw new DomainError('VALIDATION_FAILED', 'Hàng còn tồn kho — kiểm kho đưa tồn về 0 trước khi xóa', {
        warehouses: stock.map((x) => ({ warehouseId: x.warehouseId, onHand: x.onHand.toString() })),
      })
    // CR-058 (PR3): hàng đang trên đường chuyển kho có tồn 2 đầu = 0 nhưng sắp vào kho nhận → chưa xóa được.
    const moving = await tx.query<{ code: string }>(
      `SELECT DISTINCT t.code FROM transfers t JOIN transfer_lines l ON l.transfer_id = t.id
       WHERE t.status = 'IN_TRANSIT' AND l.base_product_id = $1 ORDER BY t.code LIMIT 5`,
      [baseId],
    )
    if (moving.rowCount)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Hàng đang trên đường chuyển kho (phiếu ${moving.rows.map((x) => x.code).join(', ')}) — nhận hoặc hủy phiếu chuyển trước khi xóa`,
      )
    await this.softDelete(tx, a, p.masterUnitId ? [p.id] : [p.id, ...p.units.map((u) => u.id)])
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'DELETE',
      entityType: 'product',
      entityId: id,
      entityCode: p.code,
      before: p,
    })
  }
}
