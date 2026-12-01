/**
 * Bộ tính lại giá vốn (S18 — tài liệu 12 §5): khi 1 dòng sổ kho chen vào quá khứ (đổi giờ chứng từ, hóa đơn offline muộn),
 * chạy lại `applyStockStep` cho mọi dòng sau đó của (hàng × chi nhánh) và cập nhật mọi cột dẫn xuất:
 * - sổ kho: step_value (dòng dẫn xuất), unit_cost, value_change, cost_adjustment, onhand_after, *_after;
 * - giá vốn dòng chứng từ (invoice_lines, transfer_lines…) — cùng cách tính với lúc ghi sổ (writeLineCosts);
 * - tổng hợp ngày theo hàng (value_in/out, cost_adjustment) và chỉ số giá vốn của chứng từ (cogs, return_cogs…) ở đúng ngày;
 * - lan truyền qua phiếu chuyển: giá chuyển đổi → tính lại chi nhánh nhận từ lúc nhận.
 *
 * Dòng có step_value DẪN XUẤT (không lấy số đã lưu):
 * - dòng đảo (hủy / sửa)            → reversalStep(dòng gốc hiện tại);
 * - nhận hàng chuyển (CHN, IN_PRICED) → |Σ giá trị dòng gửi (CH) cùng dòng phiếu| (trừ phiếu đã gắn cờ "giá chuyển lệch do khóa sổ");
 * - trả hàng (TH, IN_PRICED)         → SL × giá vốn dòng hóa đơn gốc (6 số lẻ) — như lúc lập phiếu trả.
 * Hàm KHÔNG đổi SL, không đổi tồn kho từng kho (chỉ thứ tự → onhand_after).
 */
import { randomUUID } from 'node:crypto'
import type { StockStepKind } from '@kiot/contracts'
import {
  D,
  type Decimal,
  type StockState,
  applyStockStep,
  businessDate,
  emptyStockState,
  qty,
  reversalStep,
  toD,
  unitCost,
  value4,
} from '@kiot/domain-core'
import { writeLineCosts } from './commit'
import type { LineCostTable, PlanStockLine, Tx } from './types'

/** Owner chốt (01/12/2026): ≤ 500 dòng sổ cần tính lại → chạy ngay trong giao dịch; nhiều hơn → chạy nền. */
export const RECALC_INLINE_LIMIT = 500
/** Mỗi lượt của worker nền. */
export const RECALC_BATCH = 500

export interface RecalcTarget {
  productId: string
  branchId: string
  fromTime: Date
}

interface MoveRow {
  id: string
  seq: string
  warehouse_id: string
  doc_type: string
  doc_id: string
  doc_line_id: string | null
  txn_time: Date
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
  reverses_movement_id: string | null
}
const MOVE_COLS = `id, seq::text, warehouse_id, doc_type, doc_id, doc_line_id, txn_time, step_kind, qty_change::text,
  step_value::text, unit_cost::text, value_change::text, cost_adjustment::text, onhand_after::text,
  branch_qty_after::text, branch_value_after::text, cost_after::text, reverses_movement_id`

/** Con trỏ của 1 lần tính lại (giữ giữa các lượt của worker). */
export interface RecalcCursor {
  state: StockState
  onHand: Map<string, Decimal>
  after: { time: Date; seq: string }
}

/** Kết quả gom của 1 lần tính lại — ghi ra ở flushEffects(). */
export class RecalcEffects {
  rows = 0
  changed = 0
  /** date|branch|product → cột → chênh lệch (cột sổ kho của daily_product_stats). */
  readonly daily = new Map<string, Map<string, Decimal>>()
  /** Chứng từ có dòng đổi giá trị: docType|docId → hàng bị ảnh hưởng. */
  readonly docs = new Map<string, { docType: string; docId: string; products: Set<string> }>()
  /** Dòng gửi chuyển hàng đổi giá trị: docId|docLineId|productId. */
  readonly sends = new Set<string>()

  addDaily(date: string, branchId: string, productId: string, col: string, v: Decimal) {
    if (v.isZero()) return
    const k = `${date}|${branchId}|${productId}`
    const m = this.daily.get(k) ?? new Map<string, Decimal>()
    m.set(col, (m.get(col) ?? new D(0)).plus(v))
    this.daily.set(k, m)
  }
}

export const cloneCursor = (c: RecalcCursor): RecalcCursor => ({
  state: c.state,
  onHand: new Map(c.onHand),
  after: c.after,
})

/** Dòng đầu tiên chưa tính: mốc bắt đầu + trạng thái của dòng liền trước from_time. */
export async function startCursor(tx: Tx, t: RecalcTarget): Promise<RecalcCursor> {
  const prev = await tx.query<{ q: string; v: string; c: string }>(
    `SELECT branch_qty_after::text AS q, branch_value_after::text AS v, cost_after::text AS c FROM stock_movements
     WHERE product_id = $1 AND branch_id = $2 AND txn_time < $3 ORDER BY txn_time DESC, seq DESC LIMIT 1`,
    [t.productId, t.branchId, t.fromTime],
  )
  const p = prev.rows[0]
  const state: StockState = p
    ? { qty: qty(p.q), value: value4(p.v), lastCost: unitCost(p.c) }
    : emptyStockState()
  const wh = await tx.query<{ warehouse_id: string; oh: string }>(
    `SELECT DISTINCT ON (warehouse_id) warehouse_id, onhand_after::text AS oh FROM stock_movements
     WHERE product_id = $1 AND branch_id = $2 AND txn_time < $3 ORDER BY warehouse_id, txn_time DESC, seq DESC`,
    [t.productId, t.branchId, t.fromTime],
  )
  return {
    state,
    onHand: new Map(wh.rows.map((r) => [r.warehouse_id, toD(r.oh)])),
    after: { time: t.fromTime, seq: '0' },
  }
}

/** step_value của dòng: dẫn xuất (đảo / nhận chuyển / trả hàng) hoặc số đã lưu. */
async function stepValue(tx: Tx, r: MoveRow, productId: string): Promise<Decimal | undefined> {
  if (r.reverses_movement_id) {
    const o = await tx.query<{ step_kind: StockStepKind; qty_change: string; value_change: string }>(
      `SELECT step_kind, qty_change::text, value_change::text FROM stock_movements WHERE id = $1`,
      [r.reverses_movement_id],
    )
    const g = o.rows[0]
    if (g) return reversalStep({ kind: g.step_kind, qty: g.qty_change, valueChange: g.value_change }).value
  } else if (r.step_kind === 'IN_PRICED' && r.doc_type === 'CHN' && r.doc_line_id) {
    const s = await tx.query<{ v: string | null; locked: boolean | null }>(
      `SELECT (SELECT SUM(value_change)::text FROM stock_movements WHERE doc_type = 'CH' AND doc_id = $1
                 AND doc_line_id = $2 AND product_id = $3 AND reverses_movement_id IS NULL) AS v,
              (SELECT price_locked_mismatch FROM transfers WHERE id = $1) AS locked`,
      [r.doc_id, r.doc_line_id, productId],
    )
    const x = s.rows[0]
    if (x?.v != null && !x.locked) return value4(toD(x.v).abs())
  } else if (r.step_kind === 'IN_PRICED' && r.doc_type === 'TH' && r.doc_line_id) {
    const s = await tx.query<{ v: string | null; q: string | null }>(
      `SELECT SUM(m.value_change)::text AS v, SUM(m.qty_change)::text AS q
       FROM sales_return_lines l JOIN stock_movements m ON m.doc_line_id = l.invoice_line_id
       WHERE l.id = $1 AND m.doc_type = 'HD' AND m.product_id = $2 AND m.reverses_movement_id IS NULL AND m.qty_change < 0`,
      [r.doc_line_id, productId],
    )
    const x = s.rows[0]
    if (x?.v != null && x.q != null && !toD(x.q).isZero()) {
      const unit = toD(x.v).div(toD(x.q)).toDecimalPlaces(6)
      return value4(toD(r.qty_change).abs().times(unit))
    }
  }
  return r.step_value === null ? undefined : toD(r.step_value)
}

const eq = (a: string | null, b: Decimal | undefined) =>
  a === null || b === undefined ? a === null && b === undefined : toD(a).eq(b)

/**
 * Chạy lại tối đa `limit` dòng tiếp theo (không giới hạn khi bỏ trống). Ghi ngay từng dòng đổi (dòng sau đọc dòng gốc mới).
 * Trả về số dòng đã đọc; < limit nghĩa là đã tới cuối sổ.
 */
export async function replayRows(
  tx: Tx,
  t: Pick<RecalcTarget, 'productId' | 'branchId'>,
  cur: RecalcCursor,
  fx: RecalcEffects,
  limit?: number,
): Promise<number> {
  const r = await tx.query<MoveRow>(
    `SELECT ${MOVE_COLS} FROM stock_movements
     WHERE product_id = $1 AND branch_id = $2 AND (txn_time > $3 OR (txn_time = $3 AND seq > $4))
     ORDER BY txn_time, seq ${limit ? `LIMIT ${Math.trunc(limit)}` : ''}`,
    [t.productId, t.branchId, cur.after.time, cur.after.seq],
  )
  for (const m of r.rows) {
    const value = await stepValue(tx, m, t.productId)
    const q = toD(m.qty_change)
    const res = applyStockStep(cur.state, { kind: m.step_kind, qty: q.abs(), ...(value ? { value } : {}) })
    const oh = (cur.onHand.get(m.warehouse_id) ?? new D(0)).plus(q)
    cur.onHand.set(m.warehouse_id, oh)
    cur.state = res.next
    cur.after = { time: m.txn_time, seq: m.seq }
    fx.rows++
    const dv = res.valueChange.minus(m.value_change)
    const da = res.costAdjustment.minus(m.cost_adjustment)
    const same =
      eq(m.step_value, value) &&
      toD(m.unit_cost).eq(res.unitCost) &&
      dv.isZero() &&
      da.isZero() &&
      toD(m.onhand_after).eq(oh) &&
      toD(m.branch_qty_after).eq(res.next.qty) &&
      toD(m.branch_value_after).eq(res.next.value) &&
      toD(m.cost_after).eq(res.next.lastCost)
    if (same) continue
    fx.changed++
    await tx.query(
      `UPDATE stock_movements SET step_value = $2, unit_cost = $3, value_change = $4, cost_adjustment = $5, onhand_after = $6,
         branch_qty_after = $7, branch_value_after = $8, cost_after = $9 WHERE id = $1`,
      [
        m.id,
        value?.toString() ?? null,
        res.unitCost.toString(),
        res.valueChange.toString(),
        res.costAdjustment.toString(),
        oh.toString(),
        res.next.qty.toString(),
        res.next.value.toString(),
        res.next.lastCost.toString(),
      ],
    )
    if (dv.isZero() && da.isZero() && toD(m.unit_cost).eq(res.unitCost)) continue
    // Tổng hợp ngày theo hàng: dòng đảo nằm ở nhóm của dòng gốc (như lúc ghi sổ).
    const date = businessDate(m.txn_time)
    const out = m.reverses_movement_id ? q.gt(0) : q.lt(0)
    if (out) fx.addDaily(date, t.branchId, t.productId, 'value_out', dv.neg())
    else fx.addDaily(date, t.branchId, t.productId, 'value_in', dv)
    fx.addDaily(date, t.branchId, t.productId, 'cost_adjustment', da)
    const k = `${m.doc_type}|${m.doc_id}`
    const d = fx.docs.get(k) ?? { docType: m.doc_type, docId: m.doc_id, products: new Set<string>() }
    d.products.add(t.productId)
    fx.docs.set(k, d)
    if (m.doc_type === 'CH' && !m.reverses_movement_id && m.doc_line_id)
      fx.sends.add(`${m.doc_id}|${m.doc_line_id}|${t.productId}`)
  }
  return r.rows.length
}

/**
 * Cột dẫn xuất từ giá vốn của từng loại chứng từ — cùng cách tính với handler lúc ghi sổ:
 * - `lineCostTable`: bảng giá vốn dòng (như plan.lineCostTable);
 * - `costStat`: chỉ số posted_doc_metrics (target PRODUCT) lấy từ SL + giá trị dòng sổ kho gốc (dòng đảo = − chỉ số dòng gốc).
 */
export interface RecalcDocRule {
  lineCostTable?: LineCostTable
  costStat?: (q: Decimal, vc: Decimal) => [string, Decimal]
}
const RULES = new Map<string, RecalcDocRule>([
  ['HD', { lineCostTable: 'invoice_lines', costStat: (_q, vc) => ['cogs', vc.neg()] }],
  ['TH', { lineCostTable: 'sales_return_lines', costStat: (_q, vc) => ['return_cogs', vc] }],
  ['THN', { lineCostTable: 'purchase_return_lines' }],
  [
    'KK',
    {
      lineCostTable: 'stocktake_lines',
      costStat: (q, vc) => (q.gt(0) ? ['stocktake_gain_value', vc] : ['stocktake_loss_value', vc.neg()]),
    },
  ],
  ['XH', { lineCostTable: 'disposal_lines', costStat: (_q, vc) => ['disposal_value', vc.neg()] }],
  ['XD', { lineCostTable: 'internal_issue_lines', costStat: (_q, vc) => ['internal_issue_value', vc.neg()] }],
  ['CH', { lineCostTable: 'transfer_lines' }],
])
const COST_STAT_COLS = [
  'cogs',
  'return_cogs',
  'disposal_value',
  'internal_issue_value',
  'stocktake_gain_value',
  'stocktake_loss_value',
]
/** Loại chứng từ khác (vd. chứng từ thử trong test) khai cách tính lại cột dẫn xuất. */
export function registerRecalcRule(docType: string, rule: RecalcDocRule): void {
  RULES.set(docType, rule)
}

/** Ghi phần gom: tổng hợp ngày (theo khóa tăng dần — cùng thứ tự với bộ ghi sổ), giá vốn dòng, chỉ số chứng từ. */
export async function flushEffects(tx: Tx, branchId: string, fx: RecalcEffects): Promise<void> {
  for (const d of [...fx.docs.values()].sort((a, b) =>
    `${a.docType}|${a.docId}`.localeCompare(`${b.docType}|${b.docId}`),
  )) {
    const rule = RULES.get(d.docType)
    const table = rule?.lineCostTable
    // Chứng từ không có cột dẫn xuất từ giá vốn (vd. phiếu nhập) → không cần đọc dòng sổ (S20: phiếu 1.000 dòng bị đọc lại
    // cho từng hàng được tính lại).
    if (!table && !rule?.costStat) continue
    const rows = await tx.query<{
      product_id: string
      doc_line_id: string | null
      qty_change: string
      value_change: string
      cost_adjustment: string
      reverses_movement_id: string | null
      orig_qty: string | null
      orig_value: string | null
      txn_time: Date
      current: boolean
    }>(
      `SELECT m.product_id, m.doc_line_id, m.qty_change::text, m.value_change::text, m.cost_adjustment::text,
              m.reverses_movement_id, o.qty_change::text AS orig_qty, o.value_change::text AS orig_value,
              m.txn_time, m.doc_version = COALESCE(p.version, m.doc_version) AS current
       FROM stock_movements m LEFT JOIN posted_documents p ON p.doc_type = m.doc_type AND p.doc_id = m.doc_id
         LEFT JOIN stock_movements o ON o.id = m.reverses_movement_id
       WHERE m.doc_type = $1 AND m.doc_id = $2
         AND (m.product_id = ANY($3::uuid[]) OR m.doc_line_id IN (
               SELECT x.doc_line_id FROM stock_movements x
               WHERE x.doc_type = $1 AND x.doc_id = $2 AND x.product_id = ANY($3::uuid[])))
       ORDER BY m.seq`,
      // S20: chỉ các dòng chứng từ có hàng vừa tính lại (giữ nguyên dòng — gồm mọi thành phần combo); dòng khác không đổi.
      // Trước đây đọc + ghi lại MỌI dòng của chứng từ cho từng hàng → hóa đơn nhiều dòng chen vào quá khứ chậm theo bình phương.
      [d.docType, d.docId, [...d.products]],
    )
    if (table) {
      const stock = rows.rows
        .filter((x) => !x.reverses_movement_id && x.current)
        .map(
          (x) =>
            ({
              productId: x.product_id,
              docLineId: x.doc_line_id,
              qtyChange: qty(x.qty_change),
              valueChange: value4(x.value_change),
              costAdjustment: value4(x.cost_adjustment),
            }) as PlanStockLine,
        )
      await writeLineCosts(tx, { stock, lineCostTable: table }, d.docId)
    }
    const costStat = rule?.costStat
    if (!costStat) continue
    for (const productId of [...d.products].sort()) {
      // Đích: nhóm (gốc / đảo) × ngày × cột.
      const target = new Map<string, Decimal>()
      for (const x of rows.rows) {
        if (x.product_id !== productId) continue
        // Dòng đảo: chỉ số = −chỉ số của dòng gốc (như lúc hủy — cancel.ts đảo nguyên posted_doc_metrics), KHÔNG lấy
        // value_change của dòng đảo (khi kho âm, phần chênh nằm ở cost_adjustment).
        const rev = !!x.reverses_movement_id
        const [col, base] = rev
          ? costStat(toD(x.orig_qty ?? 0), toD(x.orig_value ?? 0))
          : costStat(toD(x.qty_change), toD(x.value_change))
        const amt = rev ? base.neg() : base
        const k = `${rev ? 'R' : 'O'}|${businessDate(x.txn_time)}|${col}`
        target.set(k, (target.get(k) ?? new D(0)).plus(amt))
      }
      const ex = await tx.query<{
        id: string
        business_date: string
        metric: string
        amount: string
        reverses_id: string | null
      }>(
        `SELECT id, to_char(business_date, 'YYYY-MM-DD') AS business_date, metric, amount::text, reverses_id
         FROM posted_doc_metrics WHERE doc_type = $1 AND doc_id = $2 AND target = 'PRODUCT' AND product_id = $3
           AND metric = ANY($4::text[]) ORDER BY id`,
        [d.docType, d.docId, productId, COST_STAT_COLS],
      )
      const have = new Map<string, { sum: Decimal; first: string }>()
      for (const x of ex.rows) {
        const k = `${x.reverses_id ? 'R' : 'O'}|${x.business_date}|${x.metric}`
        const h = have.get(k)
        if (h) h.sum = h.sum.plus(x.amount)
        else have.set(k, { sum: toD(x.amount), first: x.id })
      }
      const keys = [...new Set([...target.keys(), ...have.keys()])].sort((a, b) =>
        a.startsWith('O') === b.startsWith('O') ? a.localeCompare(b) : a.startsWith('O') ? -1 : 1,
      )
      const origId = new Map<string, string>() // cột → id dòng gốc (để dòng đảo trỏ vào)
      for (const [k, h] of have) if (k.startsWith('O')) origId.set(k.split('|')[2]!, h.first)
      for (const k of keys) {
        const [kind, date, col] = k.split('|') as ['O' | 'R', string, string]
        const want = target.get(k) ?? new D(0)
        const h = have.get(k)
        const delta = want.minus(h?.sum ?? 0)
        if (delta.isZero()) continue
        if (h) {
          await tx.query(`UPDATE posted_doc_metrics SET amount = amount + $2 WHERE id = $1`, [
            h.first,
            delta.toString(),
          ])
        } else {
          const id = randomUUID()
          await tx.query(
            `INSERT INTO posted_doc_metrics(id, doc_type, doc_id, branch_id, business_date, target, metric, method, product_id,
               amount, reverses_id) VALUES ($1,$2,$3,$4,$5,'PRODUCT',$6,'',$7,$8,$9)`,
            [
              id,
              d.docType,
              d.docId,
              branchId,
              date,
              col,
              productId,
              delta.toString(),
              kind === 'R' ? (origId.get(col) ?? null) : null,
            ],
          )
          if (kind === 'O') origId.set(col, id)
        }
        fx.addDaily(date, branchId, productId, col, delta)
      }
    }
  }
  for (const k of [...fx.daily.keys()].sort()) {
    const [date, b, p] = k.split('|') as [string, string, string]
    const cols = [...fx.daily.get(k)!.entries()].filter(([, v]) => !v.isZero())
    if (!cols.length) continue
    await tx.query(
      `INSERT INTO daily_product_stats(business_date, branch_id, product_id, ${cols.map(([c]) => c).join(', ')})
       VALUES ($1,$2,$3,${cols.map((_, i) => `$${i + 4}`).join(',')})
       ON CONFLICT (business_date, branch_id, product_id) DO UPDATE SET
       ${cols.map(([c]) => `${c} = daily_product_stats.${c} + EXCLUDED.${c}`).join(', ')}`,
      [date, b, p, ...cols.map(([, v]) => v.toString())],
    )
  }
  fx.daily.clear()
  fx.docs.clear()
}

/** Chi nhánh nhận của các dòng gửi chuyển hàng đã đổi giá trị (khác chi nhánh đang tính). */
export async function propagationTargets(
  tx: Tx,
  branchId: string,
  fx: RecalcEffects,
): Promise<(RecalcTarget & { transferId: string })[]> {
  const out = new Map<string, RecalcTarget & { transferId: string }>()
  for (const s of fx.sends) {
    const [docId, lineId, productId] = s.split('|') as [string, string, string]
    const r = await tx.query<{ branch_id: string; txn_time: Date }>(
      `SELECT branch_id, txn_time FROM stock_movements WHERE doc_type = 'CHN' AND doc_id = $1 AND doc_line_id = $2
         AND product_id = $3 AND reverses_movement_id IS NULL`,
      [docId, lineId, productId],
    )
    for (const x of r.rows) {
      if (x.branch_id === branchId) continue // cùng chi nhánh: dòng nhận nằm trong chính chuỗi này
      const k = `${productId}|${x.branch_id}`
      const cur = out.get(k)
      if (!cur || x.txn_time < cur.fromTime)
        out.set(k, { productId, branchId: x.branch_id, fromTime: x.txn_time, transferId: docId })
    }
  }
  fx.sends.clear()
  return [...out.values()]
}

/** Ghi trạng thái cuối vào branch_costs (người gọi đang giữ khóa dòng này). */
export async function writeBranchCost(
  tx: Tx,
  t: Pick<RecalcTarget, 'productId' | 'branchId'>,
  s: StockState,
  stillQueued: boolean,
): Promise<void> {
  await tx.query(
    `UPDATE branch_costs SET on_hand_total = $3, stock_value = $4, avg_cost = $5, is_recalculating = $6, updated_at = now()
     WHERE branch_id = $1 AND product_id = $2`,
    [t.branchId, t.productId, s.qty.toString(), s.value.toString(), s.lastCost.toString(), stillQueued],
  )
}

/** Số dòng sổ kho từ mốc (để quyết định chạy ngay hay chạy nền). */
export async function countFrom(tx: Tx, t: RecalcTarget): Promise<number> {
  const r = await tx.query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM stock_movements WHERE product_id = $1 AND branch_id = $2 AND txn_time >= $3`,
    [t.productId, t.branchId, t.fromTime],
  )
  return Number.parseInt(r.rows[0]!.n, 10)
}

export interface InlineRecalcResult {
  rows: number
  changed: number
  /** Chứng từ có giá vốn thay đổi. */
  docs: { docType: string; docId: string }[]
  /** Chi nhánh nhận không tính lại được vì đã khóa sổ (đã gắn cờ phiếu chuyển). */
  lockedTransfers: string[]
  /** Đã chuyển sang chạy nền (vượt giới hạn). */
  queued: RecalcTarget[]
}

/**
 * Tính lại NGAY trong giao dịch đang mở (đổi giờ chứng từ, hóa đơn offline muộn ≤ RECALC_INLINE_LIMIT dòng).
 * Người gọi đã khóa branch_costs của các đích ban đầu; đích lan truyền (chi nhánh nhận) được khóa thêm ở đây.
 * `isLocked(branch, time)`: kỳ đã khóa → không lan truyền, gắn cờ phiếu chuyển (hóa đơn offline — 12 §5).
 */
export async function recalcInline(
  tx: Tx,
  targets: RecalcTarget[],
  opts: { isLocked: (branchId: string, at: Date) => Promise<boolean>; budget?: number },
): Promise<InlineRecalcResult> {
  const res: InlineRecalcResult = { rows: 0, changed: 0, docs: [], lockedTransfers: [], queued: [] }
  const docs = new Map<string, { docType: string; docId: string }>()
  const queue = [...targets]
  const locked = new Set(targets.map((t) => `${t.productId}|${t.branchId}`))
  let budget = opts.budget ?? Number.POSITIVE_INFINITY
  while (queue.length) {
    const t = queue.shift()!
    const k = `${t.productId}|${t.branchId}`
    if (!locked.has(k)) {
      await tx.query(`SELECT 1 FROM branch_costs WHERE branch_id = $1 AND product_id = $2 FOR UPDATE`, [
        t.branchId,
        t.productId,
      ])
      locked.add(k)
    }
    // S20: worker nền đang chạy dở đúng cặp này (giữ khóa tư vấn) → con trỏ của nó đã đi qua giờ chứng từ mới; tính ngay ở đây
    // rồi worker chạy tiếp bằng con trỏ cũ sẽ ghi đè sai các dòng sau + branch_costs. → Xếp hàng: worker xong lượt hiện tại,
    // thấy còn yêu cầu (cờ "đang tính lại" giữ nguyên) và chạy lại từ giờ chứng từ mới.
    const free = await tx.query<{ ok: boolean }>(
      `SELECT pg_try_advisory_xact_lock(hashtextextended($1, 18)) AS ok`,
      [recalcLockKey(t)],
    )
    if (!free.rows[0]!.ok) {
      await enqueueTarget(tx, t, 'WORKER_BUSY')
      res.queued.push(t)
      continue
    }
    const n = await countFrom(tx, t)
    if (n > budget) {
      await enqueueTarget(tx, t, 'PROPAGATION')
      res.queued.push(t)
      continue
    }
    budget -= n
    const fx = new RecalcEffects()
    const cur = await startCursor(tx, t)
    await replayRows(tx, t, cur, fx)
    for (const d of fx.docs.values())
      docs.set(`${d.docType}|${d.docId}`, { docType: d.docType, docId: d.docId })
    const next = await propagationTargets(tx, t.branchId, fx)
    await flushEffects(tx, t.branchId, fx)
    const pending = await tx.query(
      `SELECT 1 FROM cost_recalc_queue WHERE product_id = $1 AND branch_id = $2 LIMIT 1`,
      [t.productId, t.branchId],
    )
    await writeBranchCost(tx, t, cur.state, !!pending.rowCount)
    res.rows += fx.rows
    res.changed += fx.changed
    for (const n2 of next) {
      if (await opts.isLocked(n2.branchId, n2.fromTime)) {
        await tx.query(`UPDATE transfers SET price_locked_mismatch = true WHERE id = $1`, [n2.transferId])
        res.lockedTransfers.push(n2.transferId)
        continue
      }
      queue.push({ productId: n2.productId, branchId: n2.branchId, fromTime: n2.fromTime })
    }
  }
  res.docs = [...docs.values()]
  return res
}

/** Khóa tư vấn (hàng × chi nhánh) chung của worker nền (cấp phiên) và tính ngay (cấp giao dịch). */
const recalcLockKey = (t: Pick<RecalcTarget, 'productId' | 'branchId'>) =>
  `recalc:${t.productId}:${t.branchId}`

/** Xếp yêu cầu + bật cờ "đang tính lại giá vốn" (báo cáo hiện cảnh báo). */
export async function enqueueTarget(tx: Tx, t: RecalcTarget, reason: string): Promise<void> {
  await tx.query(
    `INSERT INTO cost_recalc_queue(id, product_id, branch_id, from_time, reason) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (product_id, branch_id) WHERE claimed_at IS NULL
     DO UPDATE SET from_time = LEAST(cost_recalc_queue.from_time, EXCLUDED.from_time),
                   reason = CASE WHEN EXCLUDED.from_time < cost_recalc_queue.from_time THEN EXCLUDED.reason
                                 ELSE cost_recalc_queue.reason END`,
    [randomUUID(), t.productId, t.branchId, t.fromTime, reason],
  )
  await tx.query(
    `INSERT INTO branch_costs(branch_id, product_id, is_recalculating) VALUES ($1,$2,true)
     ON CONFLICT (branch_id, product_id) DO UPDATE SET is_recalculating = true`,
    [t.branchId, t.productId],
  )
}

/** Kỳ đã khóa sổ (branches.lock_date ≥ ngày nghiệp vụ) — dùng cho lan truyền. */
export async function branchLockedAt(tx: Tx, branchId: string, at: Date): Promise<boolean> {
  const r = await tx.query<{ locked: boolean }>(
    `SELECT COALESCE(lock_date >= $2::date, false) AS locked FROM branches WHERE id = $1`,
    [branchId, businessDate(at)],
  )
  return !!r.rows[0]?.locked
}

export interface CostRecalcWorkerOptions {
  pool: import('pg').Pool
  workerId?: string
  /** Dòng mỗi lượt (mặc định 500). */
  batch?: number
  /** Yêu cầu đã nhận quá lâu (worker chết) → nhận lại. Mặc định 10 phút. */
  staleMs?: number
  /** Chỉ dùng trong test: gọi sau mỗi lượt (đã commit) trước lượt cuối. */
  onBatch?: (done: number) => Promise<void>
}

const RETRY = new Set(['40P01', '40001', '55P03'])

/**
 * Worker nền của hàng đợi cost_recalc_queue (12 §5.2): nhận yêu cầu bằng claimed_at (bỏ qua dòng đang bị giữ), khóa tư vấn
 * cấp phiên theo (hàng × chi nhánh), chạy từng lượt ≤ batch dòng (mỗi lượt 1 giao dịch), lượt cuối dưới khóa branch_costs
 * rồi ghi trạng thái cuối; chỉ xóa đúng dòng đã nhận (yêu cầu mới đến trong lúc chạy vẫn còn trong hàng đợi).
 */
export class CostRecalcWorker {
  private timer: ReturnType<typeof setTimeout> | undefined
  private busy = false
  readonly id: string

  constructor(private readonly o: CostRecalcWorkerOptions) {
    this.id = o.workerId ?? `recalc-${randomUUID().slice(0, 8)}`
  }

  /** Xử lý tối đa `max` yêu cầu. Trả về số yêu cầu đã xong. */
  async drain(max = 1000): Promise<number> {
    let n = 0
    while (n < max && (await this.runOnce())) n++
    return n
  }

  /** Nhận và xử lý 1 yêu cầu; false = hàng đợi trống (hoặc đang bị worker khác giữ). */
  async runOnce(): Promise<boolean> {
    const c = await this.o.pool.connect()
    try {
      const claim = await c.query<{ id: string; product_id: string; branch_id: string; from_time: Date }>(
        `UPDATE cost_recalc_queue SET claimed_at = clock_timestamp(), claimed_by = $1
         WHERE id = (SELECT id FROM cost_recalc_queue
                     WHERE claimed_at IS NULL OR claimed_at < clock_timestamp() - make_interval(secs => $2)
                     ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING id, product_id, branch_id, from_time`,
        [this.id, (this.o.staleMs ?? 600_000) / 1000],
      )
      const q = claim.rows[0]
      if (!q) return false
      const key = recalcLockKey({ productId: q.product_id, branchId: q.branch_id })
      const got = await c.query<{ ok: boolean }>(
        `SELECT pg_try_advisory_lock(hashtextextended($1, 18)) AS ok`,
        [key],
      )
      if (!got.rows[0]!.ok) {
        await this.release(c, q.id)
        return false
      }
      try {
        await this.process(c, {
          id: q.id,
          productId: q.product_id,
          branchId: q.branch_id,
          fromTime: q.from_time,
        })
      } finally {
        await c.query(`SELECT pg_advisory_unlock(hashtextextended($1, 18))`, [key])
      }
      return true
    } finally {
      c.release()
    }
  }

  /** Trả lại yêu cầu: gộp vào yêu cầu chưa nhận của cùng cặp (nếu có), không thì bỏ đánh dấu đã nhận. */
  private async release(c: import('pg').PoolClient, id: string): Promise<void> {
    await c.query('BEGIN')
    try {
      const r = await c.query<{ product_id: string; branch_id: string; from_time: Date }>(
        `SELECT product_id, branch_id, from_time FROM cost_recalc_queue WHERE id = $1 FOR UPDATE`,
        [id],
      )
      const x = r.rows[0]
      if (x) {
        const merged = await c.query(
          `UPDATE cost_recalc_queue SET from_time = LEAST(from_time, $3) WHERE product_id = $1 AND branch_id = $2
             AND claimed_at IS NULL RETURNING id`,
          [x.product_id, x.branch_id, x.from_time],
        )
        if (merged.rowCount) await c.query(`DELETE FROM cost_recalc_queue WHERE id = $1`, [id])
        else
          await c.query(`UPDATE cost_recalc_queue SET claimed_at = NULL, claimed_by = NULL WHERE id = $1`, [
            id,
          ])
      }
      await c.query('COMMIT')
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {})
      throw e
    }
  }

  private async tx<T>(c: import('pg').PoolClient, fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await c.query('BEGIN')
      try {
        await c.query(`SELECT set_config('lock_timeout', '10s', true)`)
        const r = await fn()
        await c.query('COMMIT')
        return r
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {})
        const code = (e as { code?: string }).code
        if (code && RETRY.has(code) && attempt < 5) continue
        throw e
      }
    }
  }

  private async process(c: import('pg').PoolClient, q: RecalcTarget & { id: string }): Promise<void> {
    const batch = this.o.batch ?? RECALC_BATCH
    let cur = await this.tx(c, () => startCursor(c, q))
    // Các lượt không giữ khóa branch_costs (bán hàng vẫn chạy; dòng mới đến sẽ được lượt cuối tính lại).
    for (;;) {
      // Mỗi lần thử của giao dịch chạy trên BẢN SAO con trỏ (thử lại sau deadlock không làm lệch con trỏ).
      const r = await this.tx(c, async () => {
        const w = cloneCursor(cur)
        const fx = new RecalcEffects()
        const n = await replayRows(c, q, w, fx, batch)
        const next = await propagationTargets(c, q.branchId, fx)
        await flushEffects(c, q.branchId, fx)
        await this.propagate(c, next)
        return { n, w }
      })
      cur = r.w
      if (r.n < batch) break
      await this.o.onBatch?.(r.n)
    }
    // Lượt cuối: khóa branch_costs → không còn dòng mới chen vào → ghi trạng thái cuối, xóa đúng yêu cầu đã nhận.
    await this.tx(c, async () => {
      await c.query(`SELECT 1 FROM branch_costs WHERE branch_id = $1 AND product_id = $2 FOR UPDATE`, [
        q.branchId,
        q.productId,
      ])
      const w = cloneCursor(cur)
      const fx = new RecalcEffects()
      await replayRows(c, q, w, fx)
      const next = await propagationTargets(c, q.branchId, fx)
      await flushEffects(c, q.branchId, fx)
      await this.propagate(c, next)
      await c.query(`DELETE FROM cost_recalc_queue WHERE id = $1`, [q.id])
      const pending = await c.query(
        `SELECT 1 FROM cost_recalc_queue WHERE product_id = $1 AND branch_id = $2 LIMIT 1`,
        [q.productId, q.branchId],
      )
      await writeBranchCost(c, q, w.state, !!pending.rowCount)
    })
  }

  private async propagate(
    c: import('pg').PoolClient,
    next: (RecalcTarget & { transferId: string })[],
  ): Promise<void> {
    for (const n of next) {
      if (await branchLockedAt(c, n.branchId, n.fromTime)) {
        await c.query(`UPDATE transfers SET price_locked_mismatch = true WHERE id = $1`, [n.transferId])
        continue
      }
      await enqueueTarget(c, n, 'TRANSFER_PROPAGATION')
    }
  }

  start(intervalMs = 2000): void {
    const tick = async () => {
      if (this.busy) return
      this.busy = true
      try {
        await this.drain(50)
      } catch {
        // lỗi 1 yêu cầu: dòng vẫn ở trạng thái đã nhận → nhận lại sau staleMs
      } finally {
        this.busy = false
        this.timer = setTimeout(() => void tick(), intervalMs)
      }
    }
    this.timer = setTimeout(() => void tick(), intervalMs)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }
}
