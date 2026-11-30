/**
 * Handler ghi sổ kiểm kho KK (03 B4a, QĐ-05, CR-010).
 * - Lệch = Thực tế − Tồn lúc đếm (snapshot_system_qty) — ghi đúng số lệch vào tồn hiện tại; hàng bán / nhập xen ngang
 *   trong lúc kiểm không che mất hao hụt.
 * - Thừa → nhập theo giá vốn hiện tại (IN_AT_CURRENT); phiếu đầu kỳ có giá vốn nhập tay → IN_PRICED. Thiếu → xuất (OUT).
 * - Hàng không có trong phiếu giữ nguyên tồn; "kiểm toàn bộ kho" → dịch vụ thêm dòng thực tế 0 cho hàng còn tồn.
 * - Dòng không có tồn lúc đếm (thêm lúc hoàn thành / đếm lại / coi trống là 0) → tồn lúc đếm = tồn hiện tại (sau khóa).
 * Giá vốn dòng / giá trị lệch / tổng giá trị lệch (cột ⚙) do bộ ghi sổ ghi. Hủy = đảo số lệch tại lúc hủy (QĐ-11 = B).
 */
import { DomainError, type DocSource } from '@kiot/contracts'
import { type Decimal, toD, value4 } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type Snapshot,
  StockQuery,
  buildStockLines,
  checkStockAvailable,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'

export interface StocktakeDocLine {
  /** Id dòng (dòng phiếu tạm giữ id; dòng thêm lúc hoàn thành → id mới). */
  lineId: string
  /** Hàng đơn vị cơ bản. */
  productId: string
  /** Tồn lúc đếm; null = lấy tồn hiện tại lúc ghi sổ. */
  snapshotQty: string | null
  actualQty: string
  countedAt: string | null
  countedBy: string | null
  openingUnitCost: string | null
  /** Dòng mới (chưa có trong phiếu tạm). */
  isNew: boolean
}
export interface StocktakeDoc {
  id: string
  code?: string
  branchId: string
  warehouseId: string
  isOpening: boolean
  countAll: boolean
  /** Lần sửa phiếu tạm đã đọc (null = tạo và hoàn thành luôn). Khác trong CSDL lúc ghi → VERSION_CONFLICT. */
  draftRev: number | null
  lines: StocktakeDocLine[]
  /** Dòng trống bị bỏ khỏi phiếu. */
  dropLineIds: string[]
  mergedFrom: string[] | null
  note: string | null
  countedBy: string | null
  clientUuid: string
  createdBy: string
  source: DocSource
}

const snapOf = (l: StocktakeDocLine, cur: Decimal) => (l.snapshotQty === null ? cur : toD(l.snapshotQty))

/** Số lệch từng dòng theo tồn lúc đếm (dùng chung cho kế hoạch sổ và lưu phiếu). */
export function stocktakeDiffs(d: StocktakeDoc, current: (productId: string) => Decimal) {
  return d.lines.map((l) => {
    const cur = current(l.productId)
    const snapshot = snapOf(l, cur)
    return { line: l, current: cur, snapshot, diff: toD(l.actualQty).minus(snapshot) }
  })
}

export const stocktakeHandler: DocumentHandler<StocktakeDoc> = {
  docType: 'KK',
  presetId: (d) => d.id,
  presetCode: (d) => d.code,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu kiểm kho cần ít nhất 1 dòng hàng')
    const seen = new Set<string>()
    for (const l of d.lines) {
      if (seen.has(l.productId))
        throw new DomainError('VALIDATION_FAILED', 'Một hàng chỉ có 1 dòng trong phiếu kiểm')
      seen.add(l.productId)
      if (toD(l.actualQty).isNegative())
        throw new DomainError('VALIDATION_FAILED', 'Số thực tế không được âm')
      if (l.openingUnitCost !== null && !d.isOpening)
        throw new DomainError('VALIDATION_FAILED', 'Chỉ phiếu kiểm kho đầu kỳ được nhập giá vốn')
    }
  },

  lockKeys: (d) => ({
    stock: d.lines.map((l) => ({ branchId: d.branchId, warehouseId: d.warehouseId, productId: l.productId })),
  }),

  buildLedgerPlan(d, snap: Snapshot): LedgerPlan {
    const plan = emptyPlan()
    const diffs = stocktakeDiffs(d, (p) => snap.stock(d.warehouseId, p).onHand)
    plan.stock = buildStockLines(
      snap,
      diffs
        .filter((x) => !x.diff.isZero())
        .map(({ line: l, diff }) => {
          const base = { warehouseId: d.warehouseId, productId: l.productId, docLineId: l.lineId }
          if (diff.lt(0)) return { ...base, kind: 'OUT' as const, qty: diff.neg() }
          if (d.isOpening && l.openingUnitCost !== null)
            return {
              ...base,
              kind: 'IN_PRICED' as const,
              qty: diff,
              value: value4(diff.times(l.openingUnitCost)),
            }
          return { ...base, kind: 'IN_AT_CURRENT' as const, qty: diff }
        }),
    )
    plan.lineCostTable = 'stocktake_lines'
    for (const s of plan.stock) {
      const gain = s.qtyChange.gt(0)
      const amount = gain ? s.valueChange : s.valueChange.neg()
      if (!amount.isZero())
        plan.productStats.push({
          productId: s.productId,
          column: gain ? 'stocktake_gain_value' : 'stocktake_loss_value',
          amount,
        })
    }
    return plan
  },

  /** Online không cân bằng làm âm kho (thiếu nhiều hơn tồn hiện tại — thường do bán xen ngang: đếm lại dòng đó). */
  checkConstraints: (_d, plan, snap, ctx) => checkStockAvailable(plan, snap, ctx.source),

  async saveDocument(tx, d, a) {
    const cur = await tx.query<{ status: string; draft_rev: number }>(
      `SELECT status, draft_rev FROM stocktakes WHERE id = $1 FOR UPDATE`,
      [a.id],
    )
    const row = cur.rows[0]
    if (row && row.status !== 'DRAFT')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
    if (row && d.draftRev !== null && row.draft_rev !== d.draftRev)
      throw new DomainError(
        'VERSION_CONFLICT',
        'Phiếu vừa được người khác cập nhật số đếm — mở lại phiếu rồi hoàn thành',
      )
    // Tồn hiện tại (đã khóa, sổ chưa ghi) = tồn lúc cân bằng.
    const onHand = await StockQuery.onHand(tx, {
      warehouseId: d.warehouseId,
      productIds: d.lines.map((l) => l.productId),
    })
    const curMap = new Map(onHand.map((r) => [r.productId, r.onHand as Decimal]))
    const diffs = stocktakeDiffs(d, (p) => curMap.get(p) ?? toD(0))
    const counted = d.lines.filter((l) => l.countedAt !== null)
    const moved = new Set(
      (
        await StockQuery.movementsAfter(tx, {
          warehouseId: d.warehouseId,
          items: counted.map((l) => ({ productId: l.productId, after: new Date(l.countedAt!) })),
          excludeDocId: a.id,
        })
      ).map((m) => m.productId),
    )
    const sum = (xs: Decimal[]) => xs.reduce((s, x) => s.plus(x), toD(0))
    const totals = {
      actual: sum(d.lines.map((l) => toD(l.actualQty))),
      inc: sum(diffs.filter((x) => x.diff.gt(0)).map((x) => x.diff)),
      dec: sum(diffs.filter((x) => x.diff.lt(0)).map((x) => x.diff.neg())),
    }
    await tx.query(
      `INSERT INTO stocktakes(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
         warehouse_id, balanced_at, counted_by, count_all, merged_from, total_actual, total_increase, total_decrease, is_opening)
       VALUES ($1,$2,$3,'COMPLETED',$4,now(),$5,$6,$7,$8,1,$9,$4,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, status = 'COMPLETED', txn_time = EXCLUDED.txn_time,
         posted_at = now(), note = EXCLUDED.note, balanced_at = EXCLUDED.balanced_at, counted_by = EXCLUDED.counted_by,
         count_all = EXCLUDED.count_all, total_actual = EXCLUDED.total_actual, total_increase = EXCLUDED.total_increase,
         total_decrease = EXCLUDED.total_decrease, updated_at = now()`,
      [
        a.id,
        a.code,
        d.branchId,
        a.txnTime,
        d.createdBy,
        d.note,
        d.source,
        d.clientUuid,
        d.warehouseId,
        d.countedBy,
        d.countAll,
        d.mergedFrom,
        totals.actual.toString(),
        totals.inc.toString(),
        totals.dec.toString(),
        d.isOpening,
      ],
    )
    if (d.dropLineIds.length)
      await tx.query(`DELETE FROM stocktake_lines WHERE stocktake_id = $1 AND id = ANY($2::uuid[])`, [
        a.id,
        d.dropLineIds,
      ])
    const maxNo = await tx.query<{ n: number }>(
      `SELECT COALESCE(max(line_no), 0)::int AS n FROM stocktake_lines WHERE stocktake_id = $1`,
      [a.id],
    )
    let next = maxNo.rows[0]!.n
    for (const { line: l, current, snapshot, diff } of diffs) {
      const interleaved = moved.has(l.productId) || !current.eq(snapshot)
      if (l.isNew)
        await tx.query(
          `INSERT INTO stocktake_lines(id, stocktake_id, line_no, product_id, snapshot_system_qty, counted_at, counted_by,
             actual_qty, diff_qty, current_qty_at_balance, has_interleaved_docs, opening_unit_cost)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            l.lineId,
            a.id,
            ++next,
            l.productId,
            snapshot.toString(),
            l.countedAt ?? a.txnTime,
            l.countedBy,
            l.actualQty,
            diff.toString(),
            current.toString(),
            interleaved,
            l.openingUnitCost,
          ],
        )
      else
        await tx.query(
          `UPDATE stocktake_lines SET snapshot_system_qty = $3, counted_at = $4, counted_by = $5, actual_qty = $6, diff_qty = $7,
             current_qty_at_balance = $8, has_interleaved_docs = $9, opening_unit_cost = $10
           WHERE id = $1 AND stocktake_id = $2`,
          [
            l.lineId,
            a.id,
            snapshot.toString(),
            l.countedAt ?? a.txnTime,
            l.countedBy,
            l.actualQty,
            diff.toString(),
            current.toString(),
            interleaved,
            l.openingUnitCost,
          ],
        )
    }
  },

  async onCancelled(tx: Tx, saved, info) {
    await tx.query(
      `UPDATE stocktakes SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now() WHERE id = $1`,
      [saved.docId, info.at, info.reason],
    )
  },
}
