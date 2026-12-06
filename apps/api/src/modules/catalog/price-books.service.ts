/**
 * Bảng giá (02 B2): bảng giá chung = products.base_price; bảng khác có hiệu lực, phạm vi (chi nhánh / nhóm khách / người tạo),
 * công thức từ nguồn khác (chống vòng lặp, tối đa 2 cấp), làm tròn, tự cập nhật chạy nền, quy tắc bán ngoài bảng giá.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { GENERAL_PRICE_BOOK, toD } from '@kiot/domain-core'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool } from '../../db.provider'
import {
  AuditService,
  type AuthContext,
  PermissionService,
  decodeCursor,
  encodeCursor,
  newId,
  pageLimit,
  type Page,
} from '../platform'
import { assertGeneralPriceScope } from './general-price-scope'
import { PriceBookUpdater } from './price-updater'
import { allowedCategoryIds } from './product-group-scope'
import { type BaseSource, type FormulaType, type Rounding, applyFormula, computeLevels } from './pricing'
import { productMatchSql } from './search-sql'

export interface PriceBookInput {
  name: string
  startAt?: string | null
  endAt?: string | null
  status?: 'ACTIVE' | 'INACTIVE'
  baseSource?: BaseSource | null
  basePriceBookId?: string | null
  formulaType?: FormulaType | null
  formulaValue?: string | null
  rounding?: Rounding
  autoUpdate?: boolean
  autoAddProducts?: boolean
  outsideRule?: 'ALLOW_WARN' | 'DENY'
  scopes?: { type: 'BRANCH' | 'CUSTOMER_GROUP' | 'USER'; id: string }[]
}

export interface PriceBookDto {
  id: string
  name: string
  startAt: string | null
  endAt: string | null
  status: 'ACTIVE' | 'INACTIVE'
  /** Hết hạn / chưa tới hạn → hiện đỏ, không được tự chọn. */
  effective: boolean
  baseSource: BaseSource | null
  basePriceBookId: string | null
  formulaLevel: number
  formulaType: FormulaType | null
  formulaValue: string | null
  rounding: Rounding
  autoUpdate: boolean
  autoAddProducts: boolean
  outsideRule: 'ALLOW_WARN' | 'DENY'
  isUpdating: boolean
  scopes: { type: 'BRANCH' | 'CUSTOMER_GROUP' | 'USER'; id: string }[]
  itemCount: number
}

export interface PriceItemDto {
  productId: string
  code: string
  name: string
  unitName: string
  generalPrice: string
  price: string | null
  cost?: string
  onHand?: string
  lastPurchasePrice?: string | null
}

const iso = (d: unknown) => (d ? (d as Date).toISOString() : null)
const toDto = (x: Record<string, unknown>): PriceBookDto => ({
  id: x.id as string,
  name: x.name as string,
  startAt: iso(x.start_at),
  endAt: iso(x.end_at),
  status: x.status as PriceBookDto['status'],
  effective: x.effective as boolean,
  baseSource: (x.base_source as BaseSource) ?? null,
  basePriceBookId: (x.base_price_book_id as string) ?? null,
  formulaLevel: x.formula_level as number,
  formulaType: (x.formula_type as FormulaType) ?? null,
  formulaValue: (x.fv as string) ?? null,
  rounding: x.rounding as Rounding,
  autoUpdate: x.auto_update as boolean,
  autoAddProducts: x.auto_add_products as boolean,
  outsideRule: x.outside_rule as PriceBookDto['outsideRule'],
  isUpdating: x.is_updating as boolean,
  scopes: x.scopes as PriceBookDto['scopes'],
  itemCount: x.item_count as number,
})

const SELECT = `SELECT b.*, b.formula_value::text AS fv,
  (b.status = 'ACTIVE' AND (b.start_at IS NULL OR b.start_at <= now()) AND (b.end_at IS NULL OR b.end_at >= now())) AS effective,
  COALESCE((SELECT json_agg(json_build_object('type', s.scope_type, 'id', s.scope_id)) FROM price_book_scopes s WHERE s.price_book_id = b.id), '[]'::json) AS scopes,
  (SELECT count(*)::int FROM price_book_items i WHERE i.price_book_id = b.id) AS item_count
  FROM price_books b`

@Injectable()
export class PriceBooksService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly updater: PriceBookUpdater,
    private readonly perms: PermissionService,
  ) {}

  /**
   * CR-048: bảng giá áp cho chi nhánh nào (phạm vi BRANCH) thì chỉ người có quyền `key` ở mọi chi nhánh đó tạo / sửa / xóa được;
   * bảng không giới hạn chi nhánh = toàn chuỗi → cần quyền ở mọi chi nhánh. Bảng giá chung (= giá bán của hàng) không xét ở đây.
   */
  private scope(
    db: DbPool | DbClient,
    a: AuthContext,
    key: string,
    ...books: (PriceBookInput['scopes'] | null)[]
  ): Promise<void> {
    return this.perms.assertBranchScope(
      db,
      a,
      key,
      ...books.map((sc) => {
        const ids = (sc ?? []).filter((x) => x.type === 'BRANCH').map((x) => x.id)
        return ids.length ? ids : null
      }),
    )
  }

  async list(q: { status?: string; q?: string } = {}): Promise<PriceBookDto[]> {
    const r = await this.pool.query(
      `${SELECT} WHERE b.name NOT LIKE '%{DEL}%' AND ($1::text IS NULL OR b.status = $1) AND ($2::text IS NULL OR b.name ILIKE '%' || $2 || '%') ORDER BY b.name`,
      [q.status ?? null, q.q || null],
    )
    return r.rows.map(toDto)
  }

  async get(id: string, db: DbPool | DbClient = this.pool): Promise<PriceBookDto> {
    const r = await db.query(`${SELECT} WHERE b.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng giá')
    return toDto(r.rows[0])
  }

  /** Kiểm công thức + tính lại cấp của mọi bảng (vòng lặp / quá 2 cấp → lỗi). Trả cấp mới theo id. */
  private async checkFormula(tx: DbClient, id: string, b: PriceBookInput): Promise<Map<string, number>> {
    if (b.startAt && b.endAt && b.startAt > b.endAt)
      throw new DomainError('VALIDATION_FAILED', 'Ngày kết thúc phải sau ngày bắt đầu')
    const src = b.baseSource ?? null
    if ((src === 'PRICEBOOK') !== !!b.basePriceBookId)
      throw new DomainError('VALIDATION_FAILED', 'Chọn bảng giá gốc')
    if (!src && (b.formulaType || b.autoUpdate || b.autoAddProducts))
      throw new DomainError('VALIDATION_FAILED', 'Công thức / tự cập nhật cần chọn nguồn giá gốc')
    if ((src === 'COST' || src === 'LAST_PURCHASE') && (b.autoUpdate || b.autoAddProducts))
      throw new DomainError(
        'VALIDATION_FAILED',
        'Nguồn giá vốn / giá nhập cuối không dùng được "tự cập nhật" và "tự thêm hàng"',
      )
    if (b.formulaType && !b.formulaValue) throw new DomainError('VALIDATION_FAILED', 'Nhập giá trị công thức')
    const all = await tx.query(
      `SELECT id, name, base_source, base_price_book_id FROM price_books WHERE name NOT LIKE '%{DEL}%'`,
    )
    const nodes = all.rows
      .filter((x) => x.id !== id)
      .map((x) => ({
        id: x.id,
        name: x.name,
        baseSource: x.base_source,
        basePriceBookId: x.base_price_book_id,
      }))
    nodes.push({ id, name: b.name, baseSource: src, basePriceBookId: b.basePriceBookId ?? null })
    return computeLevels(nodes)
  }

  private async writeScopes(tx: DbClient, id: string, scopes?: PriceBookInput['scopes']) {
    if (!scopes) return
    await tx.query(`DELETE FROM price_book_scopes WHERE price_book_id = $1`, [id])
    for (const s of scopes)
      await tx.query(
        `INSERT INTO price_book_scopes(id, price_book_id, scope_type, scope_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [newId(), id, s.type, s.id],
      )
  }

  private async saveLevels(tx: DbClient, levels: Map<string, number>) {
    for (const [bid, l] of levels)
      await tx.query(`UPDATE price_books SET formula_level = $2 WHERE id = $1 AND formula_level <> $2`, [
        bid,
        l,
      ])
  }

  async create(tx: DbClient, a: AuthContext, b: PriceBookInput): Promise<string> {
    const id = newId()
    await this.scope(tx, a, 'catalog.price_book.create', b.scopes)
    const levels = await this.checkFormula(tx, id, b)
    await tx.query(
      `INSERT INTO price_books(id, name, start_at, end_at, status, base_source, base_price_book_id, formula_level, formula_type, formula_value,
         rounding, auto_update, auto_add_products, outside_rule, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)`,
      [
        id,
        b.name.trim(),
        b.startAt ?? null,
        b.endAt ?? null,
        b.status ?? 'ACTIVE',
        b.baseSource ?? null,
        b.basePriceBookId ?? null,
        levels.get(id) ?? 0,
        b.formulaType ?? null,
        b.formulaValue ?? null,
        b.rounding ?? 'NONE',
        b.autoUpdate ?? false,
        b.autoAddProducts ?? false,
        b.outsideRule ?? 'ALLOW_WARN',
        a.userId,
      ],
    )
    await this.writeScopes(tx, id, b.scopes)
    // Bảng có công thức + tự thêm hàng: lấy ngay toàn bộ hàng của nguồn.
    if (b.baseSource && (b.baseSource === 'GENERAL' || b.baseSource === 'PRICEBOOK') && b.autoAddProducts)
      await tx.query(`UPDATE price_books SET is_updating = true WHERE id = $1`, [id])
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'CREATE',
      entityType: 'price_book',
      entityId: id,
      entityCode: b.name,
      after: b,
    })
    return id
  }

  async update(tx: DbClient, a: AuthContext, id: string, b: PriceBookInput): Promise<void> {
    // CR-058 (PB3): khóa bảng giá TRƯỚC khi đọc bản cũ — 2 người sửa cùng lúc phải lần lượt.
    await tx.query(`SELECT 1 FROM price_books WHERE id = $1 FOR UPDATE`, [id])
    const before = await this.get(id, tx)
    await this.scope(tx, a, 'catalog.price_book.update', before.scopes, b.scopes ?? before.scopes)
    const merged: PriceBookInput = {
      ...b,
      baseSource: b.baseSource === undefined ? before.baseSource : b.baseSource,
      basePriceBookId: b.basePriceBookId === undefined ? before.basePriceBookId : b.basePriceBookId,
      autoUpdate: b.autoUpdate ?? before.autoUpdate,
      autoAddProducts: b.autoAddProducts ?? before.autoAddProducts,
      formulaType: b.formulaType === undefined ? before.formulaType : b.formulaType,
      formulaValue: b.formulaValue === undefined ? before.formulaValue : b.formulaValue,
    }
    const levels = await this.checkFormula(tx, id, merged)
    await tx.query(
      `UPDATE price_books SET name = $2, start_at = $3, end_at = $4, status = $5, base_source = $6, base_price_book_id = $7,
         formula_type = $8, formula_value = $9, rounding = $10, auto_update = $11, auto_add_products = $12, outside_rule = $13,
         updated_by = $14, updated_at = now() WHERE id = $1`,
      [
        id,
        b.name.trim(),
        b.startAt === undefined ? before.startAt : b.startAt,
        b.endAt === undefined ? before.endAt : b.endAt,
        b.status ?? before.status,
        merged.baseSource ?? null,
        merged.basePriceBookId ?? null,
        merged.formulaType ?? null,
        merged.formulaValue ?? null,
        b.rounding ?? before.rounding,
        merged.autoUpdate,
        merged.autoAddProducts,
        b.outsideRule ?? before.outsideRule,
        a.userId,
      ],
    )
    await this.saveLevels(tx, levels)
    await this.writeScopes(tx, id, b.scopes)
    const formulaChanged =
      merged.baseSource !== before.baseSource ||
      merged.basePriceBookId !== before.basePriceBookId ||
      merged.formulaType !== before.formulaType ||
      (merged.formulaValue ?? null) !== before.formulaValue ||
      (b.rounding ?? before.rounding) !== before.rounding
    if (merged.autoUpdate && formulaChanged)
      await tx.query(`UPDATE price_books SET is_updating = true WHERE id = $1`, [id])
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'UPDATE',
      entityType: 'price_book',
      entityId: id,
      entityCode: b.name,
      before,
      after: b,
    })
  }

  /** Xóa = ngừng + đổi tên "{DEL}" + bỏ hết dòng giá (máy bán nhận tombstone). Chặn khi có bảng khác lấy giá từ bảng này. */
  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const b = await this.get(id, tx)
    await this.scope(tx, a, 'catalog.price_book.delete', b.scopes)
    const deps = await tx.query(
      `SELECT name FROM price_books WHERE base_price_book_id = $1 AND name NOT LIKE '%{DEL}%'`,
      [id],
    )
    if (deps.rowCount)
      throw new DomainError(
        'ENTITY_IN_USE',
        `Bảng giá đang là nguồn của: ${deps.rows.map((x) => x.name).join(', ')}`,
      )
    await tx.query(`DELETE FROM price_book_items WHERE price_book_id = $1`, [id])
    await tx.query(`DELETE FROM price_book_scopes WHERE price_book_id = $1`, [id])
    await tx.query(
      `UPDATE price_books SET status = 'INACTIVE', name = name || ' {DEL}' || substr(id::text, 1, 8), auto_update = false, updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'DELETE',
      entityType: 'price_book',
      entityId: id,
      entityCode: b.name,
    })
  }

  // ───────────── Dòng giá ─────────────
  async items(
    a: AuthContext,
    id: string,
    q: {
      q?: string
      categoryId?: string
      belowCost?: boolean
      onlyInBook?: boolean
      cursor?: string
      limit?: string
    },
  ): Promise<Page<PriceItemDto>> {
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ code: string }>(q.cursor)
    const general = id === GENERAL_PRICE_BOOK
    const allowed = await allowedCategoryIds(this.pool, a) // CR-061: nhóm hàng được xem
    const r = await this.pool.query(
      `SELECT p.id, p.code, p.full_name, p.unit_name, p.base_price::text AS gp, COALESCE(p.master_unit_id, p.id) AS base_id,
         p.conversion_value::text AS conv, ${general ? 'p.base_price::text' : 'i.price::text'} AS price
       FROM products p LEFT JOIN price_book_items i ON i.product_id = p.id AND i.price_book_id = $1::uuid
       WHERE p.deleted_at IS NULL AND p.type <> 'COMBO'
         AND ($2::text IS NULL OR ${productMatchSql('p', '$2')})
         AND ($3::uuid IS NULL OR p.category_id IN (WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = $3
               UNION ALL SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id) SELECT id FROM t))
         AND ($4::text IS NULL OR p.code > $4)
         AND ($6::uuid[] IS NULL OR COALESCE(p.category_id,
               (SELECT m.category_id FROM products m WHERE m.id = p.master_unit_id)) = ANY($6))
         ${general || !q.onlyInBook ? '' : 'AND i.product_id IS NOT NULL'}
       ORDER BY p.code LIMIT $5`,
      [
        general ? null : id,
        q.q?.trim() || null,
        q.categoryId ?? null,
        cur?.code ?? null,
        q.belowCost ? 1000 : limit + 1,
        allowed,
      ],
    )
    let rows = r.rows.map((x) => ({
      productId: x.id as string,
      code: x.code as string,
      name: x.full_name as string,
      unitName: x.unit_name as string,
      generalPrice: x.gp as string,
      price: (x.price as string) ?? null,
      baseId: x.base_id as string,
      conv: x.conv as string,
    }))
    const canCost = a.permissions.has('cost.view') && !!a.branchId
    const costMap = new Map<string, string>()
    // H11 (KV-055): tồn chi nhánh đang làm (theo đơn vị của dòng) + giá nhập cuối (theo quyền giá vốn).
    const onHandMap = new Map<string, string>()
    const lastMap = new Map<string, string>()
    if (a.branchId && rows.length) {
      const costs = await StockQuery.branchCost(this.pool, {
        branchId: a.branchId,
        productIds: [...new Set(rows.map((x) => x.baseId))],
      })
      const m = new Map(costs.map((c) => [c.productId, c]))
      for (const x of rows) {
        const c = m.get(x.baseId)
        onHandMap.set(
          x.productId,
          toD(c?.onHand.toString() ?? 0)
            .div(x.conv)
            .toDecimalPlaces(4)
            .toString(),
        )
        if (canCost && c) costMap.set(x.productId, c.avgCost.times(x.conv).toDecimalPlaces(6).toString())
      }
      if (canCost) {
        const last = await this.pool.query<{ product_id: string; price: string }>(
          `SELECT DISTINCT ON (l.product_id) l.product_id, l.unit_price::text AS price
             FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.id = l.receipt_id
            WHERE l.product_id = ANY($1) AND r.branch_id = $2 AND r.status = 'COMPLETED'
            ORDER BY l.product_id, r.txn_time DESC, r.id DESC`,
          [rows.map((x) => x.productId), a.branchId],
        )
        for (const x of last.rows) lastMap.set(x.product_id, toD(x.price).toString())
      }
    }
    if (q.belowCost) {
      if (!canCost)
        throw new DomainError('PERMISSION_DENIED', 'Cần quyền xem giá vốn', { missing: ['cost.view'] })
      rows = rows.filter(
        (x) => x.price !== null && costMap.has(x.productId) && toD(x.price).lt(costMap.get(x.productId)!),
      )
    }
    const more = rows.length > limit
    const page = rows.slice(0, limit)
    return {
      items: page.map(({ baseId: _b, conv: _c, ...x }) => ({
        ...x,
        ...(onHandMap.has(x.productId) ? { onHand: onHandMap.get(x.productId)! } : {}),
        ...(canCost && costMap.has(x.productId) ? { cost: costMap.get(x.productId)! } : {}),
        ...(canCost ? { lastPurchasePrice: lastMap.get(x.productId) ?? null } : {}),
      })),
      nextCursor: more ? encodeCursor({ code: page[page.length - 1]!.code }) : null,
    }
  }

  /** Sửa giá từng dòng; price = null → bỏ hàng khỏi bảng. Bảng giá chung → sửa products.base_price. Ghi lịch sử giá. */
  async setItems(
    tx: DbClient,
    a: AuthContext,
    id: string,
    items: { productId: string; price: string | null }[],
  ): Promise<number> {
    const general = id === GENERAL_PRICE_BOOK
    if (!general) {
      const b = await this.get(id, tx)
      if (b.name.includes('{DEL}')) throw new DomainError('NOT_FOUND', 'Bảng giá đã bị xóa')
      await this.scope(tx, a, 'catalog.price_book.update', b.scopes)
    }
    let changed = 0
    for (const it of items) {
      if (it.price !== null && toD(it.price).isNegative())
        throw new DomainError('VALIDATION_FAILED', 'Giá không được âm')
      if (general) {
        if (it.price === null) throw new DomainError('VALIDATION_FAILED', 'Bảng giá chung không bỏ hàng được')
        const old = (
          await tx.query(
            `SELECT base_price::text AS p FROM products WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
            [it.productId],
          )
        ).rows[0]
        if (!old) throw new DomainError('NOT_FOUND', 'Không tìm thấy hàng hóa', { productId: it.productId })
        if (toD(old.p).eq(it.price)) continue
        // CR-058 (PB1): giá bán chung áp cho mọi chi nhánh → cần quyền ở mọi chi nhánh.
        if (!changed) await assertGeneralPriceScope(this.perms, tx, a, 'catalog.price_book.update')
        await tx.query(
          `UPDATE products SET base_price = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
          [it.productId, it.price, a.userId],
        )
        await tx.query(
          `INSERT INTO price_history(price_book_id, product_id, old_price, new_price, changed_by) VALUES (NULL,$1,$2,$3,$4)`,
          [it.productId, old.p, it.price, a.userId],
        )
        changed++
        continue
      }
      const old = (
        await tx.query(
          `SELECT price::text AS p FROM price_book_items WHERE price_book_id = $1 AND product_id = $2 FOR UPDATE`,
          [id, it.productId],
        )
      ).rows[0]
      if (it.price === null) {
        if (old) {
          await tx.query(`DELETE FROM price_book_items WHERE price_book_id = $1 AND product_id = $2`, [
            id,
            it.productId,
          ])
          changed++
        }
        continue
      }
      if (old && toD(old.p).eq(it.price)) continue
      await tx.query(
        `INSERT INTO price_book_items(price_book_id, product_id, price) VALUES ($1,$2,$3)
         ON CONFLICT (price_book_id, product_id) DO UPDATE SET price = EXCLUDED.price`,
        [id, it.productId, it.price],
      )
      await tx.query(
        `INSERT INTO price_history(price_book_id, product_id, old_price, new_price, changed_by) VALUES ($1,$2,$3,$4,$5)`,
        [id, it.productId, old?.p ?? null, it.price, a.userId],
      )
      changed++
    }
    if (changed) {
      await this.updater.markDependents(tx, general ? 'GENERAL' : id)
      await this.audit.write(tx, a, {
        module: 'catalog',
        action: 'UPDATE',
        entityType: 'price_book_items',
        entityId: general ? null : id,
        entityCode: general ? GENERAL_PRICE_BOOK : null,
        after: { items },
      })
    }
    return changed
  }

  /** Thêm hàng vào bảng (từng hàng / theo nhóm / tất cả): giá = công thức nếu có, không thì giá chung. */
  async addItems(
    tx: DbClient,
    a: AuthContext,
    id: string,
    sel: { productIds?: string[]; categoryId?: string; all?: boolean },
  ): Promise<number> {
    const b = await this.get(id, tx)
    await this.scope(tx, a, 'catalog.price_book.update', b.scopes)
    const r = await tx.query<{ id: string; gp: string }>(
      `SELECT p.id, p.base_price::text AS gp FROM products p
       WHERE p.deleted_at IS NULL AND p.type <> 'COMBO'
         AND NOT EXISTS (SELECT 1 FROM price_book_items i WHERE i.price_book_id = $1 AND i.product_id = p.id)
         AND ($2::bool OR p.id = ANY($3::uuid[]) OR ($4::uuid IS NOT NULL AND p.category_id IN (
               WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = $4 UNION ALL SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id) SELECT id FROM t)))`,
      [id, sel.all ?? false, sel.productIds ?? [], sel.categoryId ?? null],
    )
    if (!r.rows.length) return 0
    let base = new Map(r.rows.map((x) => [x.id, x.gp]))
    if (b.baseSource === 'PRICEBOOK') {
      const src = await tx.query<{ product_id: string; p: string }>(
        `SELECT product_id, price::text AS p FROM price_book_items WHERE price_book_id = $1 AND product_id = ANY($2::uuid[])`,
        [b.basePriceBookId, [...base.keys()]],
      )
      base = new Map(src.rows.map((x) => [x.product_id, x.p]))
    }
    const items = [...base].map(([productId, p]) => ({
      productId,
      price: (b.baseSource === 'GENERAL' || b.baseSource === 'PRICEBOOK'
        ? applyFormula(
            toD(p),
            b.formulaType,
            b.formulaValue === null ? null : toD(b.formulaValue),
            b.rounding,
          )
        : toD(p)
      ).toString(),
    }))
    return this.setItems(tx, a, id, items)
  }

  /** Áp công thức cho toàn bảng (sau khi người dùng xác nhận). Giá vốn: cần chi nhánh nguồn. */
  async applyFormula(
    tx: DbClient,
    a: AuthContext,
    id: string,
    o: { addMissing?: boolean; costBranchId?: string },
  ): Promise<number> {
    const raw = (await tx.query(`SELECT * FROM price_books WHERE id = $1 FOR UPDATE`, [id])).rows[0]
    if (!raw) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng giá')
    if (!raw.base_source) throw new DomainError('VALIDATION_FAILED', 'Bảng giá chưa có công thức')
    await this.scope(tx, a, 'catalog.price_book.update', (await this.get(id, tx)).scopes)
    // CR-058 (PB2): công thức theo giá vốn / giá nhập cuối đọc số của `costBranchId` → cần quyền xem giá vốn Ở CHI NHÁNH ĐÓ
    // (không thì lập bảng giá "theo giá vốn" là đọc được giá vốn của chi nhánh bất kỳ).
    if ((raw.base_source === 'COST' || raw.base_source === 'LAST_PURCHASE') && o.costBranchId && !a.isOwner) {
      const perms =
        o.costBranchId === a.branchId
          ? a.permissions
          : (await this.perms.branchAccess(tx, a.userId, o.costBranchId, false)).permissions
      if (!perms.has('cost.view'))
        throw new DomainError('PERMISSION_DENIED', 'Cần quyền xem giá vốn ở chi nhánh lấy giá', {
          missing: ['cost.view'],
        })
    }
    const n = await this.updater.recompute(tx, raw, {
      addMissing: o.addMissing ?? raw.auto_add_products,
      costBranchId: o.costBranchId,
      actorId: a.userId,
    })
    if (n) await this.updater.markDependents(tx, id)
    await this.audit.write(tx, a, {
      module: 'catalog',
      action: 'UPDATE',
      entityType: 'price_book',
      entityId: id,
      entityCode: raw.name,
      after: { applyFormula: true, changed: n },
    })
    return n
  }

  /** Xem song song tối đa 5 bảng (có thể gồm 'GENERAL'). */
  async compare(a: AuthContext, ids: string[], q: { q?: string; cursor?: string; limit?: string }) {
    if (!ids.length || ids.length > 5) throw new DomainError('VALIDATION_FAILED', 'Chọn từ 1 đến 5 bảng giá')
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ code: string }>(q.cursor)
    const books = ids.filter((x) => x !== GENERAL_PRICE_BOOK)
    const r = await this.pool.query(
      `SELECT p.id, p.code, p.full_name, p.unit_name, p.base_price::text AS gp,
         COALESCE((SELECT json_object_agg(i.price_book_id, i.price::text) FROM price_book_items i
                   WHERE i.product_id = p.id AND i.price_book_id = ANY($1::uuid[])), '{}'::json) AS prices
       FROM products p WHERE p.deleted_at IS NULL AND p.type <> 'COMBO'
         AND ($2::text IS NULL OR ${productMatchSql('p', '$2')})
         AND ($3::text IS NULL OR p.code > $3)
         AND ($5::uuid[] IS NULL OR COALESCE(p.category_id,
               (SELECT m.category_id FROM products m WHERE m.id = p.master_unit_id)) = ANY($5))
       ORDER BY p.code LIMIT $4`,
      [books, q.q?.trim() || null, cur?.code ?? null, limit + 1, await allowedCategoryIds(this.pool, a)],
    )
    const more = r.rows.length > limit
    const page = r.rows.slice(0, limit)
    return {
      items: page.map((x) => ({
        productId: x.id,
        code: x.code,
        name: x.full_name,
        unitName: x.unit_name,
        prices: Object.fromEntries(
          ids.map((b) => [
            b,
            b === GENERAL_PRICE_BOOK ? x.gp : ((x.prices as Record<string, string>)[b] ?? null),
          ]),
        ),
      })),
      nextCursor: more ? encodeCursor({ code: page[page.length - 1]!.code }) : null,
    }
  }

  /** Bảng giá vừa dùng theo người + máy (QĐ-07) — bản lưu máy chủ. */
  async setUserDevicePref(a: AuthContext, deviceId: string, lastPriceBookId: string | null): Promise<void> {
    // CR-045: máy bán chỉ lưu cho chính máy của phiên.
    if (a.deviceId && deviceId !== a.deviceId)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ lưu được bảng giá cho máy bán đang dùng')
    const book = lastPriceBookId === GENERAL_PRICE_BOOK ? null : lastPriceBookId
    await this.pool.query(
      `INSERT INTO user_device_prefs(user_id, device_id, last_price_book_id, updated_at) VALUES ($1,$2,$3, now())
       ON CONFLICT (user_id, device_id) DO UPDATE SET last_price_book_id = EXCLUDED.last_price_book_id, updated_at = now()`,
      [a.userId, deviceId, book],
    )
  }
}
