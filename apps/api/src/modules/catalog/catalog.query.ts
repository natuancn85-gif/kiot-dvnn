/**
 * Hàm đọc công khai của catalog (S07 việc 4) — module khác (nhập hàng, bán hàng, kho) dùng, không đọc thẳng bảng.
 * Số lượng / giá trả về dạng Decimal có nhãn (Qty, UnitPrice) hoặc chuỗi trong DTO.
 */
import { DomainError } from '@kiot/contracts'
import { GENERAL_PRICE_BOOK, type Qty, type UnitPrice, qty, unitPrice } from '@kiot/domain-core'
import type { Queryable } from '@kiot/posting-engine'
import { productMatchSql, productRankSql } from './search-sql'

export interface ProductForDocument {
  id: string
  code: string
  name: string
  fullName: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  unitName: string
  /** Hệ số về đơn vị cơ bản (thùng = 24). */
  conversionValue: Qty
  /** Hàng đơn vị cơ bản — tồn, giá vốn, sổ kho luôn ghi theo hàng này. */
  baseProductId: string
  basePrice: UnitPrice
  vatRateSale: string | null
  vatRatePurchase: string | null
  isLotTracked: boolean
  isSerialTracked: boolean
  /** CR-035: bắt buộc nhập serial (khi chi nhánh bật Serial/IMEI). */
  serialRequired: boolean
  /** Đang kinh doanh ở chi nhánh (trạng thái chung + ngừng theo chi nhánh + chưa xóa). */
  activeInBranch: boolean
  /** Hiện trên màn hình bán hàng. */
  allowsSale: boolean
  deleted: boolean
  /** Gói 2: nhóm hàng (khuyến mại theo nhóm). */
  categoryId: string | null
  /** Gói 3: hàng được tích điểm. */
  isRewardPoint: boolean
  /** CR-063: được bán số lượng lẻ (hàng cân / đo). */
  allowFractionQty: boolean
}

const SELECT = `
  SELECT p.id, p.code, p.name, p.full_name, p.type, p.unit_name, p.conversion_value::text AS conv,
    COALESCE(p.master_unit_id, p.id) AS base_id, p.base_price::text AS base_price,
    p.vat_rate_sale::text AS vat_sale, p.vat_rate_purchase::text AS vat_purchase,
    p.is_lot_tracked, p.is_serial_tracked, p.serial_required, p.allows_sale, p.category_id, p.is_reward_point, p.allow_fraction_qty, p.deleted_at IS NOT NULL AS deleted,
    (p.status = 'ACTIVE' AND p.deleted_at IS NULL AND COALESCE(base.status, 'ACTIVE') = 'ACTIVE'
      AND COALESCE(pbs.allows_sale, bbs.allows_sale, true)) AS active_in_branch
  FROM products p
  LEFT JOIN products base ON base.id = p.master_unit_id
  LEFT JOIN product_branch_status pbs ON pbs.product_id = p.id AND pbs.branch_id = $2
  LEFT JOIN product_branch_status bbs ON bbs.product_id = p.master_unit_id AND bbs.branch_id = $2`

type Row = Record<string, string | boolean | null>
const toDoc = (x: Row): ProductForDocument => ({
  id: x.id as string,
  code: x.code as string,
  name: x.name as string,
  fullName: x.full_name as string,
  type: x.type as ProductForDocument['type'],
  unitName: x.unit_name as string,
  conversionValue: qty(x.conv as string),
  baseProductId: x.base_id as string,
  basePrice: unitPrice(x.base_price as string),
  vatRateSale: (x.vat_sale as string) ?? null,
  vatRatePurchase: (x.vat_purchase as string) ?? null,
  isLotTracked: x.is_lot_tracked as boolean,
  isSerialTracked: x.is_serial_tracked as boolean,
  serialRequired: x.serial_required === true,
  activeInBranch: x.active_in_branch as boolean,
  allowsSale: x.allows_sale as boolean,
  deleted: x.deleted as boolean,
  categoryId: (x.category_id as string) ?? null,
  isRewardPoint: x.is_reward_point !== false,
  allowFractionQty: x.allow_fraction_qty === true,
})

export interface FormulaComponent {
  componentId: string
  /** Đơn vị cơ bản của thành phần (ghi sổ kho). */
  baseProductId: string
  /** SL thành phần (theo đơn vị của component) trên 1 combo. */
  quantity: Qty
  conversionValue: Qty
  basePrice: UnitPrice
}

export const CatalogQuery = {
  /** Thành phần combo (product_formulas) — bán combo lưu thành phần đóng băng lúc bán (02 B7). S11 / CR-008. */
  async getFormulas(db: Queryable, comboIds: readonly string[]): Promise<Map<string, FormulaComponent[]>> {
    const out = new Map<string, FormulaComponent[]>()
    if (!comboIds.length) return out
    const r = await db.query<Record<string, string>>(
      `SELECT f.product_id, f.component_id, COALESCE(c.master_unit_id, c.id) AS base_id, f.quantity::text AS q,
         c.conversion_value::text AS conv, c.base_price::text AS price
       FROM product_formulas f JOIN products c ON c.id = f.component_id
       WHERE f.product_id = ANY($1::uuid[]) ORDER BY f.product_id, c.code`,
      [comboIds],
    )
    for (const x of r.rows)
      out.set(x.product_id!, [
        ...(out.get(x.product_id!) ?? []),
        {
          componentId: x.component_id!,
          baseProductId: x.base_id!,
          quantity: qty(x.q!),
          conversionValue: qty(x.conv!),
          basePrice: unitPrice(x.price!),
        },
      ])
    return out
  },

  /** Thông tin hàng để lập chứng từ (đơn vị, hệ số, thuế suất, cờ lô/serial). Thiếu id → NOT_FOUND. */
  async getProductsForDocument(
    db: Queryable,
    ids: readonly string[],
    branchId: string,
  ): Promise<Map<string, ProductForDocument>> {
    const uniq = [...new Set(ids)]
    const r = await db.query<Row>(`${SELECT} WHERE p.id = ANY($1::uuid[])`, [uniq, branchId])
    const m = new Map(r.rows.map((x) => [x.id as string, toDoc(x)]))
    const missing = uniq.filter((i) => !m.has(i))
    if (missing.length) throw new DomainError('NOT_FOUND', 'Không tìm thấy hàng hóa', { productIds: missing })
    return m
  },

  /** Tìm hàng theo mã, tên, mã vạch (chỉ hàng chưa xóa). activeOnly: chỉ hàng đang kinh doanh ở chi nhánh. */
  async searchProducts(
    db: Queryable,
    q: string,
    branchId: string,
    o: { limit?: number; activeOnly?: boolean; goodsOnly?: boolean } = {},
  ): Promise<ProductForDocument[]> {
    const term = q.trim()
    if (!term) return []
    // H13: không dấu, nhiều từ, xếp hạng như KiotViet (search-sql.ts). $1 = chuỗi gõ; $2 giữ chỗ chi nhánh cho SELECT.
    const r = await db.query<Row>(
      `${SELECT}
       WHERE p.deleted_at IS NULL AND ($3::bool = false OR p.type = 'GOODS') AND ${productMatchSql('p', '$1')}
       ORDER BY ${productRankSql('p', '$1')}, p.status = 'ACTIVE' DESC, length(p.full_name), p.code LIMIT $4`,
      [term, branchId, o.goodsOnly ?? false, (o.limit ?? 20) * 2],
    )
    const out = r.rows.map(toDoc).filter((x) => !o.activeOnly || x.activeInBranch)
    return out.slice(0, o.limit ?? 20)
  },

  /** Tìm đúng 1 hàng theo mã hoặc mã vạch (quét mã). */
  async lookup(db: Queryable, codeOrBarcode: string, branchId: string): Promise<ProductForDocument | null> {
    const r = await db.query<Row>(
      `${SELECT}
       WHERE p.deleted_at IS NULL AND (lower(p.code) = lower($1) OR p.barcode = $1
             OR EXISTS (SELECT 1 FROM product_barcodes b WHERE b.product_id = p.id AND b.barcode = $1))
       LIMIT 1`,
      [codeOrBarcode.trim(), branchId],
    )
    return r.rows[0] ? toDoc(r.rows[0]) : null
  },
}

export const PriceQuery = {
  /**
   * Giá theo bảng giá. bookId = 'GENERAL' → giá chung (products.base_price).
   * Hàng không có trong bảng → không có trong Map (bên gọi áp quy tắc "ngoài bảng giá").
   */
  async getPrices(
    db: Queryable,
    bookId: string,
    productIds: readonly string[],
  ): Promise<Map<string, UnitPrice>> {
    const ids = [...new Set(productIds)]
    const r =
      bookId === GENERAL_PRICE_BOOK
        ? await db.query<{ id: string; price: string }>(
            `SELECT id, base_price::text AS price FROM products WHERE id = ANY($1::uuid[])`,
            [ids],
          )
        : await db.query<{ id: string; price: string }>(
            `SELECT product_id AS id, price::text AS price FROM price_book_items WHERE price_book_id = $1 AND product_id = ANY($2::uuid[])`,
            [bookId, ids],
          )
    return new Map(r.rows.map((x) => [x.id, unitPrice(x.price)]))
  },
}
