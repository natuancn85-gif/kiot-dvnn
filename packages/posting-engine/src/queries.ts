/**
 * Hàm đọc công khai của bộ ghi sổ (hợp đồng mục 4.3). Module khác dùng các hàm này, không đọc thẳng bảng sổ.
 */
import type pg from 'pg'
import {
  type Decimal,
  type Money,
  type Qty,
  type UnitCost,
  type Value4,
  businessDate,
  money,
  qty,
  toD,
  unitCost,
  value4,
} from '@kiot/domain-core'

export type Queryable = Pick<pg.Pool, 'query'> | Pick<pg.PoolClient, 'query'>

export interface OnHandRow {
  productId: string
  warehouseId: string
  branchId: string
  onHand: Qty
  reserved: Qty
  available: Qty
}

export interface StockMovementView {
  id: string
  seq: string
  txnTime: Date
  docType: string
  docId: string
  docCode: string
  docVersion: number
  warehouseId: string
  qtyChange: Qty
  unitCost: UnitCost
  valueChange: Value4
  costAdjustment: Value4
  onHandAfter: Qty
  partnerType: string | null
  partnerId: string | null
  isReversal: boolean
}

export const StockQuery = {
  /** Tồn theo kho. excludeReserved = true khi thiết lập không cho bán hàng khách đã đặt (tồn khả dụng = tồn − khách đặt). */
  async onHand(
    db: Queryable,
    q: { warehouseId?: string; branchId?: string; productIds: string[]; excludeReserved?: boolean },
  ): Promise<OnHandRow[]> {
    const r = await db.query<{
      product_id: string
      warehouse_id: string
      branch_id: string
      on_hand: string
      reserved: string
    }>(
      `SELECT product_id, warehouse_id, branch_id, on_hand::text, reserved::text FROM stock_balances
       WHERE product_id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR warehouse_id = $2) AND ($3::uuid IS NULL OR branch_id = $3)
       ORDER BY product_id, warehouse_id`,
      [q.productIds, q.warehouseId ?? null, q.branchId ?? null],
    )
    return r.rows.map((x) => ({
      productId: x.product_id,
      warehouseId: x.warehouse_id,
      branchId: x.branch_id,
      onHand: qty(x.on_hand),
      reserved: qty(x.reserved),
      available: qty(q.excludeReserved ? toD(x.on_hand).minus(x.reserved) : x.on_hand),
    }))
  },

  /** Số mặt hàng có tồn ≠ 0 trong kho (CR-002 — platform kiểm trước khi xóa kho). */
  async nonZeroCount(db: Queryable, warehouseId: string): Promise<number> {
    const r = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM stock_balances WHERE warehouse_id = $1 AND on_hand <> 0`,
      [warehouseId],
    )
    return r.rows[0]?.n ?? 0
  },

  /** Thẻ kho: theo (txn_time, seq); cursor = giá trị nextCursor của trang trước. */
  async stockCard(
    db: Queryable,
    q: {
      productId: string
      warehouseId?: string
      branchId?: string
      from: Date
      to: Date
      cursor?: string
      limit?: number
    },
  ): Promise<{ items: StockMovementView[]; nextCursor: string | null }> {
    const limit = Math.min(q.limit ?? 100, 1000)
    const [ct, cs] = q.cursor ? (q.cursor.split('~') as [string, string]) : [null, null]
    const r = await db.query<{
      id: string
      seq: string
      txn_time: Date
      doc_type: string
      doc_id: string
      doc_code: string
      doc_version: number
      warehouse_id: string
      qty_change: string
      unit_cost: string
      value_change: string
      cost_adjustment: string
      onhand_after: string
      partner_type: string | null
      partner_id: string | null
      reverses_movement_id: string | null
    }>(
      `SELECT id, seq::text, txn_time, doc_type, doc_id, doc_code, doc_version, warehouse_id, qty_change::text, unit_cost::text,
              value_change::text, cost_adjustment::text, onhand_after::text, partner_type, partner_id, reverses_movement_id
       FROM stock_movements
       WHERE product_id = $1 AND ($2::uuid IS NULL OR warehouse_id = $2) AND ($3::uuid IS NULL OR branch_id = $3)
         AND txn_time >= $4 AND txn_time < $5
         AND ($6::timestamptz IS NULL OR (txn_time, seq) > ($6::timestamptz, $7::bigint))
       ORDER BY txn_time, seq LIMIT $8`,
      [q.productId, q.warehouseId ?? null, q.branchId ?? null, q.from, q.to, ct, cs, limit + 1],
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: rows.map((x) => ({
        id: x.id,
        seq: x.seq,
        txnTime: x.txn_time,
        docType: x.doc_type,
        docId: x.doc_id,
        docCode: x.doc_code,
        docVersion: x.doc_version,
        warehouseId: x.warehouse_id,
        qtyChange: qty(x.qty_change),
        unitCost: unitCost(x.unit_cost),
        valueChange: value4(x.value_change),
        costAdjustment: value4(x.cost_adjustment),
        onHandAfter: qty(x.onhand_after),
        partnerType: x.partner_type,
        partnerId: x.partner_id,
        isReversal: x.reverses_movement_id !== null,
      })),
      nextCursor: r.rows.length > limit && last ? `${last.txn_time.toISOString()}~${last.seq}` : null,
    }
  },

  async branchCost(
    db: Queryable,
    q: { branchId: string; productIds: string[] },
  ): Promise<
    { productId: string; avgCost: UnitCost; onHand: Qty; value: Value4; isRecalculating: boolean }[]
  > {
    const r = await db.query<{
      product_id: string
      avg_cost: string
      on_hand_total: string
      stock_value: string
      is_recalculating: boolean
    }>(
      `SELECT product_id, avg_cost::text, on_hand_total::text, stock_value::text, is_recalculating FROM branch_costs
       WHERE branch_id = $1 AND product_id = ANY($2::uuid[]) ORDER BY product_id`,
      [q.branchId, q.productIds],
    )
    return r.rows.map((x) => ({
      productId: x.product_id,
      avgCost: unitCost(x.avg_cost),
      onHand: qty(x.on_hand_total),
      value: value4(x.stock_value),
      isRecalculating: x.is_recalculating,
    }))
  },
}

export const PartnerQuery = {
  async balance(
    db: Queryable,
    q: { type: 'CUSTOMER' | 'SUPPLIER'; partnerId: string },
  ): Promise<{ debt: Money; unallocatedCredit: Money; points?: Decimal }> {
    if (q.type === 'CUSTOMER') {
      const r = await db.query<{ debt: string; unallocated_credit: string; points: string }>(
        `SELECT debt::text, unallocated_credit::text, points::text FROM customer_stats WHERE customer_id = $1`,
        [q.partnerId],
      )
      const x = r.rows[0]
      return x
        ? { debt: money(x.debt), unallocatedCredit: money(x.unallocated_credit), points: toD(x.points) }
        : { debt: money(0), unallocatedCredit: money(0), points: toD(0) }
    }
    const r = await db.query<{ debt: string; unallocated_credit: string }>(
      `SELECT debt::text, unallocated_credit::text FROM supplier_stats WHERE supplier_id = $1`,
      [q.partnerId],
    )
    const x = r.rows[0]
    return x
      ? { debt: money(x.debt), unallocatedCredit: money(x.unallocated_credit) }
      : { debt: money(0), unallocatedCredit: money(0) }
  },

  /** Chứng từ còn nợ / khoản có chưa phân bổ — tuổi nợ tính theo từng chứng từ. */
  async openDocuments(
    db: Queryable,
    q: { type: 'CUSTOMER' | 'SUPPLIER'; partnerId: string },
  ): Promise<
    {
      docType: string
      docId: string
      code: string
      txnTime: Date
      side: 'DEBIT' | 'CREDIT'
      original: Money
      remaining: Money
    }[]
  > {
    const r = await db.query<{
      doc_type: string
      doc_id: string
      doc_code: string
      doc_time: Date
      side: 'DEBIT' | 'CREDIT'
      original_amount: string
      remaining: string
    }>(
      `SELECT doc_type, doc_id, doc_code, doc_time, side, original_amount::text, remaining::text FROM open_debt_items
       WHERE partner_type = $1 AND partner_id = $2 AND remaining > 0 ORDER BY doc_time, doc_code`,
      [q.type, q.partnerId],
    )
    return r.rows.map((x) => ({
      docType: x.doc_type,
      docId: x.doc_id,
      code: x.doc_code,
      txnTime: x.doc_time,
      side: x.side,
      original: money(x.original_amount),
      remaining: money(x.remaining),
    }))
  },
}

export const CashQuery = {
  /** Số dư quỹ đến hết ngày của `at` = Σ fund_daily (số dư đầu kỳ nhập bằng phiếu thu "Số dư đầu kỳ"). */
  async fundBalance(db: Queryable, q: { fundId: string; branchId?: string; at: Date }): Promise<Money> {
    const r = await db.query<{ bal: string }>(
      `SELECT COALESCE(SUM(total_in - total_out), 0)::text AS bal FROM fund_daily
       WHERE fund_id = $1 AND ($2::uuid IS NULL OR branch_id = $2) AND business_date <= $3::date`,
      [q.fundId, q.branchId ?? null, businessDate(q.at)],
    )
    return money(r.rows[0]!.bal)
  },
}
