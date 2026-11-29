/**
 * Cập nhật bảng giá phụ thuộc CHẠY NỀN (02 B2 [ĐX]): đổi giá gốc → đánh dấu is_updating cho bảng phụ thuộc
 * (cùng giao dịch) → sau commit gọi kick() → tính lại từng bảng (cấp thấp trước) trong giao dịch riêng → bỏ cờ.
 * Tiến trình chết giữa chừng: lúc khởi động quét bảng còn is_updating và chạy lại.
 */
import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Decimal, toD } from '@kiot/domain-core'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { PriceSources } from './price-sources'
import { type BaseSource, type FormulaType, type Rounding, applyFormula, dependentsOf } from './pricing'

interface BookRow {
  id: string
  name: string
  base_source: BaseSource | null
  base_price_book_id: string | null
  formula_type: FormulaType | null
  formula_value: string | null
  rounding: Rounding
  auto_update: boolean
  auto_add_products: boolean
  formula_level: number
  updated_by: string | null
  created_by: string | null
}

@Injectable()
export class PriceBookUpdater implements OnApplicationBootstrap {
  private running: Promise<void> | null = null
  private again = false

  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}

  onApplicationBootstrap(): void {
    this.kick()
  }

  /** Trong giao dịch đổi giá: đánh dấu mọi bảng tự cập nhật lấy giá (trực tiếp / gián tiếp) từ nguồn vừa đổi. */
  async markDependents(tx: DbClient, changed: string | 'GENERAL'): Promise<string[]> {
    const r = await tx.query(
      `SELECT id, name, base_source, base_price_book_id, auto_update FROM price_books WHERE status = 'ACTIVE'`,
    )
    const deps = dependentsOf(
      r.rows.map((x) => ({
        id: x.id,
        name: x.name,
        baseSource: x.base_source,
        basePriceBookId: x.base_price_book_id,
        autoUpdate: x.auto_update,
      })),
      changed,
    )
    if (deps.length)
      await tx.query(
        `UPDATE price_books SET is_updating = true WHERE id = ANY($1::uuid[]) AND NOT is_updating`,
        [deps],
      )
    return deps
  }

  /** Chạy nền (không chờ). */
  kick(): void {
    if (this.running) {
      this.again = true
      return
    }
    this.running = this.loop()
      .catch((e) => console.warn('[bảng giá] lỗi cập nhật nền:', (e as Error).message))
      .finally(() => {
        this.running = null
        if (this.again) {
          this.again = false
          this.kick()
        }
      })
  }

  /** Chờ chạy xong (test, hoặc trước khi tắt). */
  async flush(): Promise<void> {
    while (this.running) await this.running
  }

  private async loop(): Promise<void> {
    for (let guard = 0; guard < 100; guard++) {
      const next = await this.pool.query<{ id: string }>(
        `SELECT id FROM price_books WHERE is_updating ORDER BY formula_level, id LIMIT 1`,
      )
      if (!next.rows[0]) return
      await withTx(this.pool, async (tx) => {
        const b = (
          await tx.query<BookRow>(
            `SELECT * FROM price_books WHERE id = $1 AND is_updating FOR UPDATE SKIP LOCKED`,
            [next.rows[0]!.id],
          )
        ).rows[0]
        if (!b) return
        if (b.auto_update && (b.base_source === 'GENERAL' || b.base_source === 'PRICEBOOK'))
          await this.recompute(tx, b, { addMissing: b.auto_add_products })
        await tx.query(`UPDATE price_books SET is_updating = false WHERE id = $1`, [b.id])
        await this.markDependents(tx, b.id)
      })
    }
  }

  /**
   * Tính lại giá của 1 bảng theo công thức. addMissing: thêm hàng có trong nguồn mà bảng chưa có.
   * costBranchId: nguồn giá vốn (áp 1 lần). Trả số dòng đổi giá.
   */
  async recompute(
    tx: DbClient,
    b: BookRow,
    o: { addMissing: boolean; costBranchId?: string; actorId?: string },
  ): Promise<number> {
    let base: { id: string; price: Decimal }[]
    if (b.base_source === 'GENERAL') {
      const r = await tx.query<{ id: string; p: string }>(
        `SELECT id, base_price::text AS p FROM products WHERE deleted_at IS NULL AND type <> 'COMBO'`,
      )
      base = r.rows.map((x) => ({ id: x.id, price: toD(x.p) }))
    } else if (b.base_source === 'PRICEBOOK') {
      const r = await tx.query<{ id: string; p: string }>(
        `SELECT i.product_id AS id, i.price::text AS p FROM price_book_items i JOIN products p ON p.id = i.product_id
         WHERE i.price_book_id = $1 AND p.deleted_at IS NULL`,
        [b.base_price_book_id],
      )
      base = r.rows.map((x) => ({ id: x.id, price: toD(x.p) }))
    } else if (b.base_source === 'COST') {
      if (!o.costBranchId) throw new DomainError('VALIDATION_FAILED', 'Chọn chi nhánh lấy giá vốn')
      const prods = await tx.query<{ id: string; base_id: string; conv: string }>(
        `SELECT id, COALESCE(master_unit_id, id) AS base_id, conversion_value::text AS conv FROM products WHERE deleted_at IS NULL AND type = 'GOODS'`,
      )
      const costs = await StockQuery.branchCost(tx, {
        branchId: o.costBranchId,
        productIds: [...new Set(prods.rows.map((x) => x.base_id))],
      })
      const m = new Map(costs.map((c) => [c.productId, c.avgCost]))
      base = prods.rows
        .filter((x) => m.has(x.base_id))
        .map((x) => ({ id: x.id, price: m.get(x.base_id)!.times(x.conv) }))
    } else {
      const src = PriceSources.lastPurchase()
      if (!src) throw new DomainError('VALIDATION_FAILED', 'Chưa có nguồn "giá nhập cuối" (module Nhập hàng)')
      if (!o.costBranchId) throw new DomainError('VALIDATION_FAILED', 'Chọn chi nhánh lấy giá nhập cuối')
      const prods = await tx.query<{ id: string; base_id: string; conv: string }>(
        `SELECT id, COALESCE(master_unit_id, id) AS base_id, conversion_value::text AS conv FROM products WHERE deleted_at IS NULL AND type = 'GOODS'`,
      )
      const m = await src(tx, o.costBranchId, [...new Set(prods.rows.map((x) => x.base_id))])
      base = prods.rows
        .filter((x) => m.has(x.base_id))
        .map((x) => ({ id: x.id, price: m.get(x.base_id)!.times(x.conv) }))
    }

    const cur = await tx.query<{ product_id: string; price: string }>(
      `SELECT product_id, price::text AS price FROM price_book_items WHERE price_book_id = $1`,
      [b.id],
    )
    const existing = new Map(cur.rows.map((x) => [x.product_id, x.price]))
    const ids: string[] = []
    const prices: string[] = []
    const hist: { id: string; old: string | null; neu: string }[] = []
    for (const it of base) {
      if (!existing.has(it.id) && !o.addMissing) continue
      const p = applyFormula(
        it.price,
        b.formula_type,
        b.formula_value === null ? null : toD(b.formula_value),
        b.rounding,
      ).toString()
      const old = existing.get(it.id) ?? null
      if (old !== null && toD(old).eq(p)) continue
      ids.push(it.id)
      prices.push(p)
      hist.push({ id: it.id, old, neu: p })
    }
    if (!ids.length) return 0
    await tx.query(
      `INSERT INTO price_book_items(price_book_id, product_id, price) SELECT $1, x.id, x.price
       FROM unnest($2::uuid[], $3::numeric[]) AS x(id, price)
       ON CONFLICT (price_book_id, product_id) DO UPDATE SET price = EXCLUDED.price`,
      [b.id, ids, prices],
    )
    const by = o.actorId ?? b.updated_by ?? b.created_by
    if (by)
      await tx.query(
        `INSERT INTO price_history(price_book_id, product_id, old_price, new_price, changed_by)
         SELECT $1, x.id, x.old, x.neu, $5 FROM unnest($2::uuid[], $3::numeric[], $4::numeric[]) AS x(id, old, neu)`,
        [b.id, hist.map((h) => h.id), hist.map((h) => h.old), hist.map((h) => h.neu), by],
      )
    return ids.length
  }
}
