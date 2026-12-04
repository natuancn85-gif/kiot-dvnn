/**
 * Kiểm thử bất biến (12 §8) — chạy hằng đêm và sau mỗi bộ test tích hợp.
 * Sai lệch → trả danh sách cho quản trị; KHÔNG tự sửa.
 * Có sẵn: 1 (tồn), 3 (giá trị kho), 4 (công nợ), 5 (quỹ), 7 (phần tổng hợp ngày), 9 (chạy lại applyStockStep),
 * 9b (S18: giá trị bước dẫn xuất + chỉ số giá vốn của chứng từ khớp sổ kho — bảo đảm bộ tính lại không bỏ sót),
 * 11b, 4c (CR-044: phiếu trả trỏ chứng từ gốc còn hiệu lực, SL trả ≤ SL gốc; nợ sau điều chỉnh = số nợ mới).
 * Module sau đăng ký thêm (2 lô, 6 hóa đơn, 8 serial, 10 combo…) qua InvariantRegistry.register().
 */
import {
  applyStockStep,
  emptyStockState,
  qty,
  reversalStep,
  toD,
  value4,
  type StockState,
} from '@kiot/domain-core'
import type { StockStepKind } from '@kiot/contracts'
import type { Queryable } from './queries'

export interface InvariantProblem {
  invariant: string
  message: string
  details: Record<string, unknown>
}
export interface InvariantCheck {
  id: string
  name: string
  run(db: Queryable): Promise<InvariantProblem[]>
}

export class InvariantRegistry {
  private readonly checks = new Map<string, InvariantCheck>()
  register(c: InvariantCheck): this {
    this.checks.set(c.id, c)
    return this
  }
  list(): InvariantCheck[] {
    return [...this.checks.values()]
  }
  async runAll(db: Queryable, only?: string[]): Promise<InvariantProblem[]> {
    const out: InvariantProblem[] = []
    for (const c of this.checks.values()) if (!only || only.includes(c.id)) out.push(...(await c.run(db)))
    return out
  }
}

const rows = async (
  db: Queryable,
  invariant: string,
  message: string,
  sql: string,
): Promise<InvariantProblem[]> => {
  const r = await db.query<Record<string, unknown>>(sql)
  return r.rows.map((details) => ({ invariant, message, details }))
}

/** Ngày nghiệp vụ trong SQL — khớp businessDate() của domain-core. */
const BDATE = `(txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`

export const invariant1Stock: InvariantCheck = {
  id: '1',
  name: 'Tồn kho = Σ sổ kho theo (hàng, kho)',
  run: (db) =>
    rows(
      db,
      '1',
      'stock_balances.on_hand ≠ Σ qty_change',
      `SELECT COALESCE(b.product_id, m.product_id) AS product_id, COALESCE(b.warehouse_id, m.warehouse_id) AS warehouse_id,
              b.on_hand::text AS on_hand, m.total::text AS ledger
       FROM stock_balances b
       FULL JOIN (SELECT product_id, warehouse_id, SUM(qty_change) AS total FROM stock_movements GROUP BY 1, 2) m
         ON m.product_id = b.product_id AND m.warehouse_id = b.warehouse_id
       WHERE COALESCE(b.on_hand, 0) <> COALESCE(m.total, 0)`,
    ),
}

export const invariant3Value: InvariantCheck = {
  id: '3',
  name: 'Giá trị kho = Σ sổ kho = trạng thái sau dòng cuối; SL 0 ⇒ giá trị 0',
  async run(db) {
    const a = await rows(
      db,
      '3',
      'branch_costs ≠ Σ (qty_change, value_change)',
      `SELECT COALESCE(c.product_id, m.product_id) AS product_id, COALESCE(c.branch_id, m.branch_id) AS branch_id,
              c.on_hand_total::text AS qty, c.stock_value::text AS value, m.q::text AS ledger_qty, m.v::text AS ledger_value
       FROM branch_costs c
       FULL JOIN (SELECT product_id, branch_id, SUM(qty_change) AS q, SUM(value_change) AS v FROM stock_movements GROUP BY 1, 2) m
         ON m.product_id = c.product_id AND m.branch_id = c.branch_id
       WHERE COALESCE(c.on_hand_total, 0) <> COALESCE(m.q, 0) OR COALESCE(c.stock_value, 0) <> COALESCE(m.v, 0)
          OR (c.on_hand_total = 0 AND c.stock_value <> 0)`,
    )
    const b = await rows(
      db,
      '3',
      'branch_costs ≠ trạng thái sau dòng sổ cuối',
      `SELECT c.product_id, c.branch_id, c.on_hand_total::text, c.stock_value::text, c.avg_cost::text,
              l.branch_qty_after::text, l.branch_value_after::text, l.cost_after::text
       FROM branch_costs c
       JOIN LATERAL (SELECT branch_qty_after, branch_value_after, cost_after FROM stock_movements m
                     WHERE m.product_id = c.product_id AND m.branch_id = c.branch_id
                     ORDER BY txn_time DESC, seq DESC LIMIT 1) l ON true
       WHERE NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.product_id = c.product_id AND q.branch_id = c.branch_id)
         AND (c.on_hand_total <> l.branch_qty_after OR c.stock_value <> l.branch_value_after OR c.avg_cost <> l.cost_after)`,
    )
    return [...a, ...b]
  },
}

export const invariant4Debt: InvariantCheck = {
  id: '4',
  name: 'Công nợ = Σ sổ công nợ = Σ còn nợ − Σ khoản có chưa phân bổ',
  async run(db) {
    const stats = `
      SELECT 'CUSTOMER' AS t, customer_id AS id, debt, unallocated_credit FROM customer_stats
      UNION ALL SELECT 'SUPPLIER', supplier_id, debt, unallocated_credit FROM supplier_stats`
    const a = await rows(
      db,
      '4',
      'Số dư đối tác ≠ Σ partner_ledger',
      `SELECT COALESCE(s.t, l.partner_type) AS partner_type, COALESCE(s.id, l.partner_id) AS partner_id,
              s.debt::text AS debt, l.total::text AS ledger
       FROM (${stats}) s
       FULL JOIN (SELECT partner_type, partner_id, SUM(amount_change) AS total FROM partner_ledger
                  WHERE partner_type <> 'DELIVERY' GROUP BY 1, 2) l ON l.partner_type = s.t AND l.partner_id = s.id
       WHERE COALESCE(s.debt, 0) <> COALESCE(l.total, 0)`,
    )
    const b = await rows(
      db,
      '4',
      'Số dư đối tác ≠ Σ còn nợ − Σ khoản có; hoặc khoản có chưa phân bổ lệch',
      `SELECT s.t AS partner_type, s.id AS partner_id, s.debt::text, s.unallocated_credit::text, o.deb::text, o.cre::text
       FROM (${stats}) s
       LEFT JOIN (SELECT partner_type, partner_id,
                         SUM(remaining) FILTER (WHERE side = 'DEBIT') AS deb, SUM(remaining) FILTER (WHERE side = 'CREDIT') AS cre
                  FROM open_debt_items GROUP BY 1, 2) o ON o.partner_type = s.t AND o.partner_id = s.id
       WHERE s.debt <> COALESCE(o.deb, 0) - COALESCE(o.cre, 0) OR s.unallocated_credit <> COALESCE(o.cre, 0)`,
    )
    const c = await rows(
      db,
      '4',
      'Dòng công nợ thiếu đối tác (khách lẻ không được có công nợ — QĐ-13)',
      `SELECT l.id, l.partner_type, l.partner_id FROM partner_ledger l
       WHERE (l.partner_type = 'CUSTOMER' AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.id = l.partner_id))
          OR (l.partner_type = 'SUPPLIER' AND NOT EXISTS (SELECT 1 FROM suppliers s WHERE s.id = l.partner_id))`,
    )
    return [...a, ...b, ...c]
  },
}

export const invariant4bCustomerSales: InvariantCheck = {
  id: '4b',
  name: 'Chỉ số mua của khách (tổng bán, tổng bán trừ trả, số lần mua) = Σ sổ customer_sale_entries',
  run: (db) =>
    rows(
      db,
      '4b',
      'customer_stats ≠ Σ customer_sale_entries',
      `SELECT cs.customer_id, cs.total_invoiced::text, e.inv::text, cs.total_net::text, e.net::text, cs.invoice_count, e.cnt
       FROM customer_stats cs
       LEFT JOIN (SELECT customer_id, SUM(invoiced) AS inv, SUM(net) AS net, SUM(invoice_count) AS cnt
                  FROM customer_sale_entries GROUP BY customer_id) e ON e.customer_id = cs.customer_id
       WHERE e.customer_id IS NOT NULL AND (cs.total_invoiced <> e.inv OR cs.total_net <> e.net OR cs.invoice_count <> e.cnt)`,
    ),
}

/** 11 (CR-009): lũy kế "đã trả" trên dòng gốc = Σ sổ line_return_entries. */
export const invariant11LineReturns: InvariantCheck = {
  id: '11',
  name: 'Đã trả trên dòng chứng từ gốc (qty_returned, refunded_*) = Σ sổ line_return_entries',
  async run(db) {
    const sum = (t: string) =>
      `(SELECT target_line_id, SUM(qty) AS q, SUM(gross) AS g, SUM(pre_tax) AS p, SUM(vat) AS v, SUM(points) AS pt
        FROM line_return_entries WHERE target_table = '${t}' GROUP BY target_line_id)`
    return [
      ...(await rows(
        db,
        '11',
        'invoice_lines: đã trả ≠ Σ sổ',
        `SELECT l.id, l.qty_returned::text, COALESCE(e.q, 0)::text AS q, l.refunded_gross::text, COALESCE(e.g, 0)::text AS g
         FROM invoice_lines l LEFT JOIN ${sum('invoice_lines')} e ON e.target_line_id = l.id
         WHERE l.qty_returned <> COALESCE(e.q, 0) OR l.refunded_gross <> COALESCE(e.g, 0)
            OR l.refunded_pre_tax <> COALESCE(e.p, 0) OR l.refunded_vat <> COALESCE(e.v, 0)
            OR l.refunded_points <> COALESCE(e.pt, 0)`,
      )),
      ...(await rows(
        db,
        '11',
        'invoice_line_components: đã trả ≠ Σ sổ',
        `SELECT c.id, c.qty_returned::text, COALESCE(e.q, 0)::text AS q
         FROM invoice_line_components c LEFT JOIN ${sum('invoice_line_components')} e ON e.target_line_id = c.id
         WHERE c.qty_returned <> COALESCE(e.q, 0)`,
      )),
      ...(await rows(
        db,
        '11',
        'purchase_receipt_lines: đã trả ≠ Σ sổ',
        `SELECT l.id, l.qty_returned::text, COALESCE(e.q, 0)::text AS q
         FROM purchase_receipt_lines l LEFT JOIN ${sum('purchase_receipt_lines')} e ON e.target_line_id = l.id
         WHERE l.qty_returned <> COALESCE(e.q, 0)`,
      )),
    ]
  },
}

/**
 * CR-044 (thử 100 lần T2/T3): sổ vẫn cân nhưng nghiệp vụ sai — chứng từ gốc đã hủy mà phiếu trả vẫn hiệu lực
 * (hủy gốc đã đảo đủ SL → phần đã trả bị cộng / trừ 2 lần), hoặc SL đã trả vượt SL gốc.
 */
export const invariant11bReturnParents: InvariantCheck = {
  id: '11b',
  name: 'Phiếu trả còn hiệu lực chỉ trỏ chứng từ gốc còn hiệu lực; SL đã trả ≤ SL gốc',
  async run(db) {
    const parent = (table: string, col: string, docType: string) =>
      rows(
        db,
        '11b',
        `${docType} đã hủy nhưng còn phiếu trả hiệu lực`,
        `SELECT DISTINCT g.code AS goc, pd.doc_type AS loai_tra, pd.code AS phieu_tra
         FROM line_return_entries e
         JOIN posted_documents pd ON pd.doc_type = e.doc_type AND pd.doc_id = e.doc_id AND pd.status = 'POSTED'
         JOIN ${table} l ON l.id = e.target_line_id
         JOIN posted_documents g ON g.doc_type = '${docType}' AND g.doc_id = l.${col} AND g.status = 'CANCELLED'
         WHERE e.target_table = '${table}' AND e.reverses_entry_id IS NULL`,
      )
    return [
      ...(await parent('invoice_lines', 'invoice_id', 'HD')),
      ...(await parent('purchase_receipt_lines', 'receipt_id', 'PN')),
      // invoice_lines: CSDL đã có CHECK (qty_returned <= qty).
      ...(await rows(
        db,
        '11b',
        'purchase_receipt_lines: SL đã trả vượt SL nhập',
        `SELECT id, qty::text, qty_returned::text FROM purchase_receipt_lines WHERE qty > 0 AND qty_returned > qty`,
      )),
    ]
  },
}

/** CR-044 (lỗi L1): nợ ngay sau phiếu điều chỉnh công nợ = "nợ sau điều chỉnh" ghi trên phiếu. */
export const invariant4cDebtAdjustment: InvariantCheck = {
  id: '4c',
  name: 'Nợ sau phiếu điều chỉnh công nợ = số nợ mới trên phiếu',
  run: (db) =>
    rows(
      db,
      '4c',
      'Nợ sau phiếu điều chỉnh ≠ số nợ mới',
      `SELECT d.code, d.partner_type, d.partner_id, d.new_debt::text, l.balance_after::text
       FROM debt_adjustments d
       JOIN partner_ledger l ON l.doc_type = 'DCN' AND l.doc_id = d.id AND l.reverses_entry_id IS NULL
       WHERE l.balance_after <> d.new_debt`,
    ),
}

export const invariant5Fund: InvariantCheck = {
  id: '5',
  name: 'Quỹ: fund_daily = Σ phiếu thu − Σ phiếu chi theo (quỹ, chi nhánh, ngày), tính cả phiếu đảo',
  run: (db) =>
    rows(
      db,
      '5',
      'fund_daily ≠ Σ cash_vouchers',
      `SELECT COALESCE(f.fund_id, v.fund_id) AS fund_id, COALESCE(f.branch_id, v.branch_id) AS branch_id,
              COALESCE(f.business_date, v.business_date)::text AS date,
              f.total_in::text, f.total_out::text, v.vin::text, v.vout::text
       FROM fund_daily f
       FULL JOIN (SELECT fund_id, branch_id, business_date,
                         SUM(CASE WHEN direction = 'IN' THEN (CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END) ELSE 0 END) AS vin,
                         SUM(CASE WHEN direction = 'OUT' THEN (CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END) ELSE 0 END) AS vout
                  FROM cash_vouchers GROUP BY 1, 2, 3) v
         ON v.fund_id = f.fund_id AND v.branch_id = f.branch_id AND v.business_date = f.business_date
       WHERE COALESCE(f.total_in, 0) <> COALESCE(v.vin, 0) OR COALESCE(f.total_out, 0) <> COALESCE(v.vout, 0)`,
    ),
}

export const invariant7Daily: InvariantCheck = {
  id: '7',
  name: 'Tổng hợp ngày = cộng chi tiết (sổ kho, chỉ số theo chứng từ)',
  async run(db) {
    const stock = await rows(
      db,
      '7',
      'daily_product_stats (cột kho) ≠ Σ sổ kho',
      `WITH m AS (
         SELECT ${BDATE} AS d, branch_id, product_id,
                (CASE WHEN reverses_movement_id IS NULL THEN qty_change < 0 ELSE qty_change > 0 END) AS is_out,
                qty_change, value_change, cost_adjustment FROM stock_movements),
       agg AS (
         SELECT d, branch_id, product_id,
                SUM(CASE WHEN NOT is_out THEN qty_change ELSE 0 END) AS qi, SUM(CASE WHEN NOT is_out THEN value_change ELSE 0 END) AS vi,
                SUM(CASE WHEN is_out THEN -qty_change ELSE 0 END) AS qo, SUM(CASE WHEN is_out THEN -value_change ELSE 0 END) AS vo,
                SUM(cost_adjustment) AS ca
         FROM m GROUP BY 1, 2, 3)
       SELECT COALESCE(s.business_date, a.d)::text AS date, COALESCE(s.branch_id, a.branch_id) AS branch_id,
              COALESCE(s.product_id, a.product_id) AS product_id
       FROM daily_product_stats s FULL JOIN agg a ON a.d = s.business_date AND a.branch_id = s.branch_id AND a.product_id = s.product_id
       WHERE COALESCE(s.qty_in, 0) <> COALESCE(a.qi, 0) OR COALESCE(s.value_in, 0) <> COALESCE(a.vi, 0)
          OR COALESCE(s.qty_out, 0) <> COALESCE(a.qo, 0) OR COALESCE(s.value_out, 0) <> COALESCE(a.vo, 0)
          OR COALESCE(s.cost_adjustment, 0) <> COALESCE(a.ca, 0)`,
    )
    const branch = await rows(
      db,
      '7',
      'daily_branch_metrics ≠ Σ posted_doc_metrics',
      `SELECT COALESCE(d.business_date, p.business_date)::text AS date, COALESCE(d.branch_id, p.branch_id) AS branch_id,
              COALESCE(d.metric, p.metric) AS metric, d.amount::text, p.total::text
       FROM daily_branch_metrics d
       FULL JOIN (SELECT business_date, branch_id, metric, method, SUM(amount) AS total FROM posted_doc_metrics
                  WHERE target = 'BRANCH' GROUP BY 1, 2, 3, 4) p
         ON p.business_date = d.business_date AND p.branch_id = d.branch_id AND p.metric = d.metric AND p.method = d.method
       WHERE COALESCE(d.amount, 0) <> COALESCE(p.total, 0)`,
    )
    // Cột handler khai của daily_product_stats: so từng cột có trong posted_doc_metrics.
    const cols = await db.query<{ metric: string }>(
      `SELECT DISTINCT metric FROM posted_doc_metrics WHERE target = 'PRODUCT'`,
    )
    const prod: InvariantProblem[] = []
    for (const { metric } of cols.rows) {
      if (!/^[a-z_]+$/.test(metric)) continue
      prod.push(
        ...(await rows(
          db,
          '7',
          `daily_product_stats.${metric} ≠ Σ posted_doc_metrics`,
          `SELECT COALESCE(s.business_date, p.business_date)::text AS date, COALESCE(s.product_id, p.product_id) AS product_id
           FROM daily_product_stats s
           FULL JOIN (SELECT business_date, branch_id, product_id, SUM(amount) AS total FROM posted_doc_metrics
                      WHERE target = 'PRODUCT' AND metric = '${metric}' GROUP BY 1, 2, 3) p
             ON p.business_date = s.business_date AND p.branch_id = s.branch_id AND p.product_id = s.product_id
           WHERE (p.total IS NOT NULL OR s.${metric} <> 0) AND COALESCE(s.${metric}, 0) <> COALESCE(p.total, 0)`,
        )),
      )
    }
    return [...stock, ...branch, ...prod]
  },
}

/** 9. Chạy lại applyStockStep từ dòng sổ đầu tiên → cột dẫn xuất phải khớp đến từng số lẻ. */
export function invariant9Replay(opts: { sample?: number } = {}): InvariantCheck {
  return {
    id: '9',
    name: 'Chạy lại applyStockStep khớp cột dẫn xuất',
    async run(db) {
      const pairs = await db.query<{ product_id: string; branch_id: string }>(
        `SELECT product_id, branch_id FROM (
           SELECT DISTINCT m.product_id, m.branch_id FROM stock_movements m
           WHERE NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.product_id = m.product_id AND q.branch_id = m.branch_id)
         ) x ${opts.sample ? `ORDER BY random() LIMIT ${Math.trunc(opts.sample)}` : ''}`,
      )
      const out: InvariantProblem[] = []
      for (const p of pairs.rows) {
        const ms = await db.query<{
          id: string
          warehouse_id: string
          step_kind: StockStepKind
          qty_change: string
          step_value: string | null
          unit_cost: string
          value_change: string
          cost_adjustment: string
          onhand_after: string
          branch_qty_after: string
          branch_value_after: string
          cost_after: string
        }>(
          `SELECT id, warehouse_id, step_kind, qty_change::text, step_value::text, unit_cost::text, value_change::text,
                  cost_adjustment::text, onhand_after::text, branch_qty_after::text, branch_value_after::text, cost_after::text
           FROM stock_movements WHERE product_id = $1 AND branch_id = $2 ORDER BY txn_time, seq`,
          [p.product_id, p.branch_id],
        )
        let s: StockState = emptyStockState()
        const wh = new Map<string, ReturnType<typeof qty>>()
        for (const m of ms.rows) {
          const r = applyStockStep(s, {
            kind: m.step_kind,
            qty: toD(m.qty_change).abs(),
            ...(m.step_value ? { value: m.step_value } : {}),
          })
          s = r.next
          const oh = qty((wh.get(m.warehouse_id) ?? qty(0)).plus(m.qty_change))
          wh.set(m.warehouse_id, oh)
          const bad =
            !r.unitCost.eq(m.unit_cost) ||
            !r.valueChange.eq(m.value_change) ||
            !r.costAdjustment.eq(m.cost_adjustment) ||
            !r.next.qty.eq(m.branch_qty_after) ||
            !r.next.value.eq(m.branch_value_after) ||
            !r.next.lastCost.eq(m.cost_after) ||
            !oh.eq(m.onhand_after)
          if (bad) {
            out.push({
              invariant: '9',
              message: 'Dòng sổ kho lệch khi chạy lại applyStockStep',
              details: { movementId: m.id, productId: p.product_id, branchId: p.branch_id },
            })
            break
          }
        }
      }
      return out
    },
  }
}

/** Chỉ số giá vốn theo chứng từ: Σ chỉ số (hàng, chứng từ) = dấu × Σ value_change sổ kho (S18). */
const COST_METRIC_SIGNS: [string, string, number][] = [
  ['HD', 'cogs', -1],
  ['TEST_OUT', 'cogs', -1],
  ['TH', 'return_cogs', 1],
  ['XH', 'disposal_value', -1],
  ['XD', 'internal_issue_value', -1],
]

/**
 * 9b (S18). Bước có giá trị DẪN XUẤT phải khớp nguồn của nó (sau mọi lần tính lại):
 * - dòng đảo: step_value = reversalStep(dòng gốc);
 * - nhận chuyển (CHN): step_value = |Σ giá trị dòng gửi| (trừ phiếu gắn cờ giá chuyển lệch do khóa sổ);
 * - chỉ số giá vốn của chứng từ (cogs, return_cogs, xuất hủy, xuất dùng, kiểm kho) = Σ giá trị sổ kho của chứng từ
 *   (dòng đảo tính bằng − giá trị dòng gốc — như lúc hủy; phần chênh khi kho âm nằm ở cost_adjustment).
 */
export const invariant9bDerived: InvariantCheck = {
  id: '9b',
  name: 'Giá trị bước dẫn xuất và chỉ số giá vốn chứng từ khớp sổ kho',
  async run(db) {
    const out: InvariantProblem[] = []
    const rev = await db.query<{
      id: string
      step_value: string | null
      step_kind: StockStepKind
      qty_change: string
      value_change: string
    }>(
      `SELECT r.id, r.step_value::text, o.step_kind, o.qty_change::text, o.value_change::text
       FROM stock_movements r JOIN stock_movements o ON o.id = r.reverses_movement_id
       WHERE NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.product_id = r.product_id AND q.branch_id = r.branch_id)`,
    )
    for (const r of rev.rows) {
      const want = reversalStep({ kind: r.step_kind, qty: r.qty_change, valueChange: r.value_change }).value
      if (r.step_value === null || !toD(r.step_value).eq(want))
        out.push({
          invariant: '9b',
          message: 'Dòng đảo có giá trị bước khác dòng gốc',
          details: { movementId: r.id },
        })
    }
    const chn = await db.query<{ id: string; step_value: string | null; v: string | null }>(
      `SELECT m.id, m.step_value::text,
              (SELECT SUM(s.value_change)::text FROM stock_movements s WHERE s.doc_type = 'CH' AND s.doc_id = m.doc_id
                 AND s.doc_line_id = m.doc_line_id AND s.product_id = m.product_id AND s.reverses_movement_id IS NULL) AS v
       FROM stock_movements m JOIN transfers t ON t.id = m.doc_id
       WHERE m.doc_type = 'CHN' AND m.step_kind = 'IN_PRICED' AND m.reverses_movement_id IS NULL
         AND NOT t.price_locked_mismatch
         AND NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.branch_id IN (m.branch_id, t.branch_id)
                           AND q.product_id = m.product_id)`,
    )
    for (const r of chn.rows)
      if (r.v !== null && (r.step_value === null || !toD(r.step_value).eq(value4(toD(r.v).abs()))))
        out.push({
          invariant: '9b',
          message: 'Nhận chuyển hàng có giá trị khác dòng gửi',
          details: { movementId: r.id },
        })
    const values = COST_METRIC_SIGNS.map(([t, m, s]) => `('${t}', '${m}', ${s})`).join(', ')
    out.push(
      ...(await rows(
        db,
        '9b',
        'Chỉ số giá vốn của chứng từ ≠ Σ sổ kho',
        `WITH map(doc_type, metric, sign) AS (VALUES ${values}),
         mv AS (SELECT m.doc_type, m.doc_id, m.branch_id, m.product_id,
                       SUM(CASE WHEN m.reverses_movement_id IS NULL THEN m.value_change ELSE -o.value_change END) * map.sign AS v
                FROM stock_movements m JOIN map ON map.doc_type = m.doc_type
                  LEFT JOIN stock_movements o ON o.id = m.reverses_movement_id
                GROUP BY 1, 2, 3, 4, map.sign),
         mt AS (SELECT p.doc_type, p.doc_id, p.branch_id, p.product_id, SUM(p.amount) AS v
                FROM posted_doc_metrics p JOIN map ON map.doc_type = p.doc_type AND map.metric = p.metric
                WHERE p.target = 'PRODUCT' GROUP BY 1, 2, 3, 4)
         SELECT COALESCE(mv.doc_type, mt.doc_type) AS doc_type, COALESCE(mv.doc_id, mt.doc_id) AS doc_id,
                COALESCE(mv.product_id, mt.product_id) AS product_id, mv.v::text AS stock, mt.v::text AS metric
         FROM mv FULL JOIN mt ON mt.doc_type = mv.doc_type AND mt.doc_id = mv.doc_id AND mt.branch_id = mv.branch_id
                              AND mt.product_id = mv.product_id
         WHERE COALESCE(mv.v, 0) <> COALESCE(mt.v, 0)
           AND NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.product_id = COALESCE(mv.product_id, mt.product_id)
                             AND q.branch_id = COALESCE(mv.branch_id, mt.branch_id))`,
      )),
      ...(await rows(
        db,
        '9b',
        'Chỉ số kiểm kho (thừa − thiếu) ≠ Σ sổ kho',
        `WITH mv AS (SELECT m.doc_id, m.branch_id, m.product_id,
                            SUM(CASE WHEN m.reverses_movement_id IS NULL THEN m.value_change ELSE -o.value_change END) AS v
                     FROM stock_movements m LEFT JOIN stock_movements o ON o.id = m.reverses_movement_id
                     WHERE m.doc_type = 'KK' GROUP BY 1, 2, 3),
         mt AS (SELECT doc_id, branch_id, product_id,
                       SUM(CASE WHEN metric = 'stocktake_gain_value' THEN amount ELSE -amount END) AS v
                FROM posted_doc_metrics WHERE doc_type = 'KK' AND target = 'PRODUCT'
                  AND metric IN ('stocktake_gain_value', 'stocktake_loss_value') GROUP BY 1, 2, 3)
         SELECT COALESCE(mv.doc_id, mt.doc_id) AS doc_id, COALESCE(mv.product_id, mt.product_id) AS product_id,
                mv.v::text AS stock, mt.v::text AS metric
         FROM mv FULL JOIN mt ON mt.doc_id = mv.doc_id AND mt.branch_id = mv.branch_id AND mt.product_id = mv.product_id
         WHERE COALESCE(mv.v, 0) <> COALESCE(mt.v, 0)
           AND NOT EXISTS (SELECT 1 FROM cost_recalc_queue q WHERE q.product_id = COALESCE(mv.product_id, mt.product_id)
                             AND q.branch_id = COALESCE(mv.branch_id, mt.branch_id))`,
      )),
    )
    return out
  },
}

export const defaultInvariants = (opts: { replaySample?: number } = {}): InvariantRegistry =>
  new InvariantRegistry()
    .register(invariant1Stock)
    .register(invariant3Value)
    .register(invariant4Debt)
    .register(invariant4bCustomerSales)
    .register(invariant5Fund)
    .register(invariant11LineReturns)
    .register(invariant11bReturnParents)
    .register(invariant4cDebtAdjustment)
    .register(invariant7Daily)
    .register(invariant9Replay({ ...(opts.replaySample ? { sample: opts.replaySample } : {}) }))
    .register(invariant9bDerived)
