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

  /** Tổng tồn (đơn vị cơ bản) của danh sách hàng trong kho / chi nhánh — dòng tổng danh sách hàng (vòng 7, KV-021). */
  async sumOnHand(
    db: Queryable,
    q: { warehouseId?: string; branchId?: string; productIds: string[] },
  ): Promise<Qty> {
    const r = await db.query<{ s: string }>(
      `SELECT COALESCE(trim_scale(SUM(on_hand)), 0)::text AS s FROM stock_balances
       WHERE product_id = ANY($1::uuid[]) AND ($2::uuid IS NULL OR warehouse_id = $2) AND ($3::uuid IS NULL OR branch_id = $3)`,
      [q.productIds, q.warehouseId ?? null, q.branchId ?? null],
    )
    return qty(r.rows[0]?.s ?? '0')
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
      /** Lọc loại chứng từ (CR-010). Rỗng / không có = mọi loại. */
      docTypes?: string[]
      /** Chỉ dòng hủy chứng từ (true) / chỉ dòng gốc (false) — CR-010. */
      reversals?: boolean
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
         AND ($9::text[] IS NULL OR doc_type = ANY($9::text[]))
         AND ($10::bool IS NULL OR (reverses_movement_id IS NOT NULL) = $10)
       ORDER BY txn_time, seq LIMIT $8`,
      [
        q.productId,
        q.warehouseId ?? null,
        q.branchId ?? null,
        q.from,
        q.to,
        ct,
        cs,
        limit + 1,
        q.docTypes?.length ? q.docTypes : null,
        q.reversals ?? null,
      ],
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

  /**
   * Phát sinh kho SAU một thời điểm, theo từng hàng (CR-010 — kiểm kho: tìm chứng từ xen giữa lúc đếm và lúc cân bằng).
   * Bỏ qua chứng từ `excludeDocId` (chính phiếu kiểm).
   */
  async movementsAfter(
    db: Queryable,
    q: { warehouseId: string; items: { productId: string; after: Date }[]; excludeDocId?: string },
  ): Promise<
    {
      productId: string
      txnTime: Date
      docType: string
      docId: string
      docCode: string
      qtyChange: Qty
      isReversal: boolean
    }[]
  > {
    if (!q.items.length) return []
    const r = await db.query<{
      product_id: string
      txn_time: Date
      doc_type: string
      doc_id: string
      doc_code: string
      qty_change: string
      rev: boolean
    }>(
      `SELECT m.product_id, m.txn_time, m.doc_type, m.doc_id, m.doc_code, m.qty_change::text, m.reverses_movement_id IS NOT NULL AS rev
       FROM stock_movements m
       JOIN unnest($2::uuid[], $3::timestamptz[]) AS x(product_id, after) ON x.product_id = m.product_id
       WHERE m.warehouse_id = $1 AND m.txn_time > x.after AND ($4::uuid IS NULL OR m.doc_id <> $4)
       ORDER BY m.product_id, m.txn_time, m.seq`,
      [q.warehouseId, q.items.map((i) => i.productId), q.items.map((i) => i.after), q.excludeDocId ?? null],
    )
    return r.rows.map((x) => ({
      productId: x.product_id,
      txnTime: x.txn_time,
      docType: x.doc_type,
      docId: x.doc_id,
      docCode: x.doc_code,
      qtyChange: qty(x.qty_change),
      isReversal: x.rev,
    }))
  },

  /** Hàng có tồn ≠ 0 trong kho (CR-010 — kiểm toàn bộ kho: hàng chưa đếm coi là 0). */
  async nonZeroInWarehouse(
    db: Queryable,
    warehouseId: string,
  ): Promise<{ productId: string; onHand: Qty }[]> {
    const r = await db.query<{ product_id: string; on_hand: string }>(
      `SELECT product_id, on_hand::text FROM stock_balances WHERE warehouse_id = $1 AND on_hand <> 0 ORDER BY product_id`,
      [warehouseId],
    )
    return r.rows.map((x) => ({ productId: x.product_id, onHand: qty(x.on_hand) }))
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

export interface AgingRow {
  partnerId: string
  d0_30: Money
  d31_60: Money
  d61_90: Money
  d90p: Money
  unallocatedCredit: Money
}
export interface CustomerStatsView {
  /** Nợ hiện tại (âm = cửa hàng đang giữ tiền của khách). */
  debt: Money
  unallocatedCredit: Money
  points: Decimal
  totalPoints: Decimal
  totalInvoiced: Money
  totalNet: Money
  invoiceCount: number
  lastPurchaseAt: Date | null
  /** Ngày chứng từ còn nợ cũ nhất (hạn mức số ngày nợ). */
  oldestOpenDebtAt: Date | null
}
const emptyCustomerStats = (): CustomerStatsView => ({
  debt: money(0),
  unallocatedCredit: money(0),
  points: toD(0),
  totalPoints: toD(0),
  totalInvoiced: money(0),
  totalNet: money(0),
  invoiceCount: 0,
  lastPurchaseAt: null,
  oldestOpenDebtAt: null,
})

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

  ledger: (db: Queryable, q: Parameters<typeof partnerLedger>[1]) => partnerLedger(db, q),
  /** Gói 3: lịch sử điểm của khách (mới nhất trước). */
  points: (db: Queryable, q: Parameters<typeof pointLedger>[1]) => pointLedger(db, q),

  /**
   * Tuổi nợ theo TỪNG chứng từ còn nợ (06): 0–30, 31–60, 61–90, > 90 ngày tính đến `asOf`; khoản có chưa phân bổ riêng — CR-007.
   */
  async aging(
    db: Queryable,
    q: { type: 'CUSTOMER' | 'SUPPLIER'; branchIds: string[]; asOf: Date; partnerId?: string },
  ): Promise<AgingRow[]> {
    const r = await db.query<Record<string, string>>(
      `SELECT partner_id,
         COALESCE(SUM(remaining) FILTER (WHERE side = 'DEBIT' AND $3::timestamptz - doc_time <= interval '30 days'), 0)::text AS d0,
         COALESCE(SUM(remaining) FILTER (WHERE side = 'DEBIT' AND $3::timestamptz - doc_time > interval '30 days'
                                          AND $3::timestamptz - doc_time <= interval '60 days'), 0)::text AS d31,
         COALESCE(SUM(remaining) FILTER (WHERE side = 'DEBIT' AND $3::timestamptz - doc_time > interval '60 days'
                                          AND $3::timestamptz - doc_time <= interval '90 days'), 0)::text AS d61,
         COALESCE(SUM(remaining) FILTER (WHERE side = 'DEBIT' AND $3::timestamptz - doc_time > interval '90 days'), 0)::text AS d90,
         COALESCE(SUM(remaining) FILTER (WHERE side = 'CREDIT'), 0)::text AS credit
       FROM open_debt_items WHERE partner_type = $1 AND branch_id = ANY($2::uuid[]) AND remaining > 0
         AND ($4::uuid IS NULL OR partner_id = $4)
       GROUP BY partner_id ORDER BY partner_id`,
      [q.type, q.branchIds, q.asOf, q.partnerId ?? null],
    )
    return r.rows.map((x) => ({
      partnerId: x.partner_id!,
      d0_30: money(x.d0!),
      d31_60: money(x.d31!),
      d61_90: money(x.d61!),
      d90p: money(x.d90!),
      unallocatedCredit: money(x.credit!),
    }))
  },

  /** Chỉ số của nhiều khách 1 lần (danh sách, nhóm khách, màn hình bán) — CR-007. Khách chưa có dòng → số 0. */
  async customerStats(
    db: Queryable,
    customerIds: readonly string[],
  ): Promise<Map<string, CustomerStatsView>> {
    const out = new Map<string, CustomerStatsView>()
    if (!customerIds.length) return out
    const r = await db.query<Record<string, string | number | Date | null>>(
      `SELECT customer_id, debt::text, unallocated_credit::text, points::text, total_points::text, total_invoiced::text,
         total_net::text, invoice_count, last_purchase_at, oldest_open_debt_at
       FROM customer_stats WHERE customer_id = ANY($1::uuid[])`,
      [customerIds],
    )
    for (const x of r.rows)
      out.set(x.customer_id as string, {
        debt: money(x.debt as string),
        unallocatedCredit: money(x.unallocated_credit as string),
        points: toD(x.points as string),
        totalPoints: toD(x.total_points as string),
        totalInvoiced: money(x.total_invoiced as string),
        totalNet: money(x.total_net as string),
        invoiceCount: x.invoice_count as number,
        lastPurchaseAt: (x.last_purchase_at as Date) ?? null,
        oldestOpenDebtAt: (x.oldest_open_debt_at as Date) ?? null,
      })
    for (const id of customerIds) if (!out.has(id)) out.set(id, emptyCustomerStats())
    return out
  },

  /** H10 (KV-051): nợ của nhiều NCC 1 lần (danh sách NCC, dòng tổng). NCC chưa có dòng → số 0. */
  async supplierBalances(
    db: Queryable,
    supplierIds: readonly string[],
  ): Promise<Map<string, { debt: Money; unallocatedCredit: Money }>> {
    const out = new Map<string, { debt: Money; unallocatedCredit: Money }>()
    if (!supplierIds.length) return out
    const r = await db.query<{ supplier_id: string; debt: string; unallocated_credit: string }>(
      `SELECT supplier_id, debt::text, unallocated_credit::text FROM supplier_stats WHERE supplier_id = ANY($1::uuid[])`,
      [supplierIds],
    )
    for (const x of r.rows)
      out.set(x.supplier_id, { debt: money(x.debt), unallocatedCredit: money(x.unallocated_credit) })
    for (const id of supplierIds)
      if (!out.has(id)) out.set(id, { debt: money(0), unallocatedCredit: money(0) })
    return out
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

export interface PartnerLedgerView {
  id: string
  seq: string
  txnTime: Date
  docType: string
  docId: string
  docCode: string
  amountChange: Money
  balanceAfter: Money
  isReversal: boolean
}

/** Lịch sử công nợ đối tác (CR-005): dòng sổ công nợ mới nhất trước; cursor = nextCursor trang trước. */
export async function partnerLedger(
  db: Queryable,
  q: { type: 'CUSTOMER' | 'SUPPLIER'; partnerId: string; cursor?: string; limit?: number },
): Promise<{ items: PartnerLedgerView[]; nextCursor: string | null }> {
  const limit = Math.min(q.limit ?? 50, 500)
  const r = await db.query<{
    id: string
    seq: string
    txn_time: Date
    doc_type: string
    doc_id: string
    doc_code: string
    amount_change: string
    balance_after: string
    rev: boolean
  }>(
    `SELECT id, seq::text, txn_time, doc_type, doc_id, doc_code, amount_change::text, balance_after::text,
       reverses_entry_id IS NOT NULL AS rev
     FROM partner_ledger WHERE partner_type = $1 AND partner_id = $2 AND ($3::bigint IS NULL OR seq < $3)
     ORDER BY seq DESC LIMIT $4`,
    [q.type, q.partnerId, q.cursor ?? null, limit + 1],
  )
  const rows = r.rows.slice(0, limit)
  return {
    items: rows.map((x) => ({
      id: x.id,
      seq: x.seq,
      txnTime: x.txn_time,
      docType: x.doc_type,
      docId: x.doc_id,
      docCode: x.doc_code,
      amountChange: money(x.amount_change),
      balanceAfter: money(x.balance_after),
      isReversal: x.rev,
    })),
    nextCursor: r.rows.length > limit ? rows[rows.length - 1]!.seq : null,
  }
}

/** Gói 3 (CR-021): sổ điểm của khách — tích, đổi, trừ khi trả hàng, đảo khi hủy. */
export async function pointLedger(
  db: Queryable,
  q: { customerId: string; cursor?: string; limit?: number },
): Promise<{
  items: {
    id: string
    txnTime: Date
    docType: string
    docId: string
    docCode: string | null
    pointsChange: Decimal
    balanceAfter: Decimal
    reason: string
    isReversal: boolean
  }[]
  nextCursor: string | null
}> {
  const limit = Math.min(q.limit ?? 50, 500)
  const r = await db.query<{
    id: string
    seq: string
    txn_time: Date
    doc_type: string
    doc_id: string
    doc_code: string | null
    points_change: string
    balance_after: string
    reason: string
    rev: boolean
  }>(
    `SELECT l.id, l.seq::text, l.txn_time, l.doc_type, l.doc_id, d.code AS doc_code, l.points_change::text,
       l.balance_after::text, l.reason, l.reverses_entry_id IS NOT NULL AS rev
     FROM point_ledger l LEFT JOIN posted_documents d ON d.doc_type = l.doc_type AND d.doc_id = l.doc_id
     WHERE l.customer_id = $1 AND ($2::bigint IS NULL OR l.seq < $2) ORDER BY l.seq DESC LIMIT $3`,
    [q.customerId, q.cursor ?? null, limit + 1],
  )
  const rows = r.rows.slice(0, limit)
  return {
    items: rows.map((x) => ({
      id: x.id,
      txnTime: x.txn_time,
      docType: x.doc_type,
      docId: x.doc_id,
      docCode: x.doc_code,
      pointsChange: toD(x.points_change),
      balanceAfter: toD(x.balance_after),
      reason: x.reason,
      isReversal: x.rev,
    })),
    nextCursor: r.rows.length > limit ? rows[rows.length - 1]!.seq : null,
  }
}

const VOUCHER_SELECT = `SELECT v.id, v.seq::text, v.code, v.direction, v.fund_id, v.branch_id, v.voucher_type_id, t.name AS type_name,
         v.method, v.amount::text, v.txn_time, v.partner_type, v.partner_id, v.payer_payee_name, v.business_result,
         v.status, v.source_doc_type, v.source_doc_id, v.source_doc_code, v.reverses_voucher_id, v.created_by, v.note,
         v.cancelled_at, v.created_at
       FROM cash_vouchers v JOIN cash_voucher_types t ON t.id = v.voucher_type_id`
const toVoucherView = (x: Record<string, unknown>): CashVoucherView => ({
  id: x.id as string,
  code: x.code as string,
  direction: x.direction as 'IN' | 'OUT',
  fundId: x.fund_id as string,
  branchId: x.branch_id as string,
  voucherTypeId: x.voucher_type_id as string,
  voucherTypeName: x.type_name as string,
  method: x.method as string,
  amount: money(x.amount as string),
  txnTime: x.txn_time as Date,
  partnerType: (x.partner_type as string) ?? null,
  partnerId: (x.partner_id as string) ?? null,
  payerPayeeName: (x.payer_payee_name as string) ?? null,
  businessResult: x.business_result as boolean,
  status: x.status as string,
  sourceDoc: {
    type: x.source_doc_type as string,
    id: x.source_doc_id as string,
    code: x.source_doc_code as string,
  },
  reversesVoucherId: (x.reverses_voucher_id as string) ?? null,
  createdBy: x.created_by as string,
  note: (x.note as string) ?? null,
  cancelledAt: (x.cancelled_at as Date) ?? null,
  createdAt: x.created_at as Date,
})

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

  /** Tồn đầu / thu / chi / tồn cuối trong khoảng ngày [from, to] (CR-005). Phiếu đảo đã trừ sẵn trong fund_daily. */
  async fundSummary(
    db: Queryable,
    q: { fundIds: string[]; branchIds?: string[]; from: string; to: string },
  ): Promise<{ opening: Money; totalIn: Money; totalOut: Money; closing: Money }> {
    const r = await db.query<{ opening: string; tin: string; tout: string }>(
      `SELECT COALESCE(SUM(CASE WHEN business_date < $3::date THEN total_in - total_out END), 0)::text AS opening,
              COALESCE(SUM(CASE WHEN business_date BETWEEN $3::date AND $4::date THEN total_in END), 0)::text AS tin,
              COALESCE(SUM(CASE WHEN business_date BETWEEN $3::date AND $4::date THEN total_out END), 0)::text AS tout
       FROM fund_daily WHERE fund_id = ANY($1::uuid[]) AND ($2::uuid[] IS NULL OR branch_id = ANY($2)) AND business_date <= $4::date`,
      [q.fundIds, q.branchIds?.length ? q.branchIds : null, q.from, q.to],
    )
    const x = r.rows[0]!
    const opening = money(x.opening)
    const totalIn = money(x.tin)
    const totalOut = money(x.tout)
    return { opening, totalIn, totalOut, closing: money(opening.plus(totalIn).minus(totalOut)) }
  },

  /** Sổ quỹ: phiếu thu/chi (tự động + tay + phiếu đảo), mới nhất trước (CR-005). */
  /** Phiếu thu/chi của 1 chứng từ (thanh toán khi nhập / bán, kể cả phiếu đảo khi hủy) — cũ trước. CR-006. */
  async docVouchers(db: Queryable, q: { docType: string; docId: string }): Promise<CashVoucherView[]> {
    const r = await db.query<Record<string, unknown>>(
      `${VOUCHER_SELECT} WHERE v.source_doc_type = $1 AND v.source_doc_id = $2 ORDER BY v.seq`,
      [q.docType, q.docId],
    )
    return r.rows.map(toVoucherView)
  },

  /** Phiếu thu/chi thuộc 1 ca (S16, CR-012) — kể cả phiếu gốc đã hủy và phiếu đảo; cũ trước. */
  async shiftVouchers(db: Queryable, shiftId: string): Promise<CashVoucherView[]> {
    const r = await db.query<Record<string, unknown>>(
      `${VOUCHER_SELECT} WHERE v.shift_id = $1 ORDER BY v.seq`,
      [shiftId],
    )
    return r.rows.map(toVoucherView)
  },

  async vouchers(
    db: Queryable,
    q: {
      fundIds: string[]
      branchIds?: string[]
      from: string
      to: string
      direction?: 'IN' | 'OUT'
      /** Lọc nhiều điều kiện: loại thu chi / người tạo / đối tượng nhận 1 hoặc nhiều giá trị (mảng). */
      voucherTypeId?: string | string[]
      q?: string
      /** Vòng 6 (KV-037): trạng thái, hạch toán KQKD, người tạo, loại đối tượng nộp / nhận. */
      status?: 'COMPLETED' | 'CANCELLED'
      businessResult?: boolean
      createdBy?: string | string[]
      /** CR-061: chỉ phiếu do `userId` lập, trừ các chi nhánh `exceptBranchIds` (ở đó được xem phiếu của người khác). */
      ownOnly?: { userId: string; exceptBranchIds: string[] }
      partnerType?: string | string[]
      cursor?: string
      limit?: number
    },
  ): Promise<{ items: CashVoucherView[]; nextCursor: string | null }> {
    const limit = Math.min(q.limit ?? 50, 500)
    const r = await db.query<Record<string, unknown>>(
      `${VOUCHER_SELECT}
       WHERE v.fund_id = ANY($1::uuid[]) AND ($2::uuid[] IS NULL OR v.branch_id = ANY($2))
         AND v.business_date BETWEEN $3::date AND $4::date
         AND ($5::text IS NULL OR v.direction = $5) AND ($6::uuid[] IS NULL OR v.voucher_type_id = ANY($6))
         AND ($7::text IS NULL OR v.code ILIKE '%' || $7 || '%' OR v.source_doc_code ILIKE '%' || $7 || '%'
              OR v.payer_payee_name ILIKE '%' || $7 || '%' OR v.note ILIKE '%' || $7 || '%')
         AND ($8::bigint IS NULL OR v.seq < $8)
         AND ($10::text IS NULL OR v.status = $10)
         AND ($11::bool IS NULL OR v.business_result = $11)
         AND ($12::uuid[] IS NULL OR v.created_by = ANY($12))
         AND ($13::text[] IS NULL OR ('OTHER' = ANY($13) AND v.partner_type IS NULL) OR v.partner_type = ANY($13))
         AND ($14::uuid IS NULL OR v.created_by = $14 OR v.branch_id = ANY($15::uuid[]))
       ORDER BY v.seq DESC LIMIT $9`,
      [
        q.fundIds,
        q.branchIds?.length ? q.branchIds : null,
        q.from,
        q.to,
        q.direction ?? null,
        asList(q.voucherTypeId),
        q.q || null,
        q.cursor ?? null,
        limit + 1,
        q.status ?? null,
        q.businessResult ?? null,
        asList(q.createdBy),
        asList(q.partnerType),
        q.ownOnly?.userId ?? null,
        q.ownOnly?.exceptBranchIds ?? [],
      ],
    )
    const rows = r.rows.slice(0, limit)
    return {
      items: rows.map(toVoucherView),
      nextCursor: r.rows.length > limit ? (rows[rows.length - 1]!.seq as string) : null,
    }
  },
}

/** Giá trị lọc 1 hoặc nhiều → mảng cho `= ANY($n)`; trống → null (không lọc). */
function asList(v: string | string[] | undefined): string[] | null {
  const xs = (Array.isArray(v) ? v : (v ?? '').split(',')).map((x) => x.trim()).filter(Boolean)
  return xs.length ? [...new Set(xs)] : null
}

export interface CashVoucherView {
  id: string
  code: string
  direction: 'IN' | 'OUT'
  fundId: string
  branchId: string
  voucherTypeId: string
  voucherTypeName: string
  method: string
  amount: Money
  txnTime: Date
  partnerType: string | null
  partnerId: string | null
  payerPayeeName: string | null
  businessResult: boolean
  status: string
  sourceDoc: { type: string; id: string; code: string }
  /** Có = phiếu đảo (hủy chứng từ) — tính là số âm trong sổ quỹ. */
  reversesVoucherId: string | null
  createdBy: string
  note: string | null
  /** Hủy kèm chứng từ gốc lúc nào (phiếu gốc giữ nguyên, phiếu đảo mang ngày hủy). */
  cancelledAt: Date | null
  /** Giờ ghi vào máy chủ (hóa đơn offline có thể đến sau giờ bán). */
  createdAt: Date
}
