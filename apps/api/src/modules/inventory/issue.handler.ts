/**
 * Handler ghi sổ xuất hủy XH (03 B4b) và xuất dùng nội bộ XD (03 B4c): xuất kho bước OUT theo giá vốn hiện tại;
 * giá vốn dòng / giá trị / tổng phiếu (cột ⚙) do bộ ghi sổ ghi (CR-010); chi phí vào daily_product_stats
 * (disposal_value / internal_issue_value). Online không xuất quá tồn. Hủy = ghi đảo tại lúc hủy (QĐ-11 = B, bộ ghi sổ làm).
 */
import { DomainError, type DocSource } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  applyDocSerials,
  buildStockLines,
  checkStockAvailable,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'

export type IssueKind = 'XH' | 'XD'

export interface IssueLine {
  lineId: string
  productId: string
  baseProductId: string
  conversionValue: string
  qty: string
  baseQty: string
  note: string | null
  /** CR-035: serial xuất (IN_STOCK ở kho → DISPOSED). */
  serials?: string[]
}
export interface IssueDoc {
  kind: IssueKind
  id: string
  branchId: string
  warehouseId: string
  /** XH: lý do hủy · XD: loại xuất. */
  categoryId: string
  /** Người xuất hủy / người xuất. */
  handledBy: string | null
  /** Chỉ XD: người nhận. */
  receiverUserId: string | null
  relatedDocType: string | null
  relatedDocId: string | null
  note: string | null
  lines: IssueLine[]
  clientUuid: string
  createdBy: string
  source: DocSource
  /** Có khi hoàn thành phiếu tạm (giữ mã đã cấp). */
  presetCode?: string
}

export interface IssueTables {
  header: 'disposals' | 'internal_issues'
  lines: 'disposal_lines' | 'internal_issue_lines'
  fk: 'disposal_id' | 'internal_issue_id'
  categoryCol: 'reason_id' | 'issue_type_id'
  handledByCol: 'disposed_by' | 'issued_by'
  statColumn: 'disposal_value' | 'internal_issue_value'
  label: string
}
export const ISSUE_TABLES: Record<IssueKind, IssueTables> = {
  XH: {
    header: 'disposals',
    lines: 'disposal_lines',
    fk: 'disposal_id',
    categoryCol: 'reason_id',
    handledByCol: 'disposed_by',
    statColumn: 'disposal_value',
    label: 'Phiếu xuất hủy',
  },
  XD: {
    header: 'internal_issues',
    lines: 'internal_issue_lines',
    fk: 'internal_issue_id',
    categoryCol: 'issue_type_id',
    handledByCol: 'issued_by',
    statColumn: 'internal_issue_value',
    label: 'Phiếu xuất dùng nội bộ',
  },
}

/** Ghi phiếu (tạm hoặc hoàn thành) — ghi đè dòng. Cột ⚙ (unit_cost, value, total_value) để bộ ghi sổ ghi. */
export async function writeIssue(
  tx: Tx,
  d: IssueDoc,
  a: { id: string; code: string; status: 'DRAFT' | 'COMPLETED'; txnTime: Date; posted: boolean },
): Promise<void> {
  const t = ISSUE_TABLES[d.kind]
  const xd = d.kind === 'XD'
  await tx.query(
    `INSERT INTO ${t.header}(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
       related_doc_type, related_doc_id, warehouse_id, ${t.categoryCol}, ${t.handledByCol}${xd ? ', receiver_user_id' : ''})
     VALUES ($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END,$7,$8,$9,$10,1,$11,$12,$13,$14,$15${xd ? ',$16' : ''})
     ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, status = EXCLUDED.status, txn_time = EXCLUDED.txn_time,
       posted_at = EXCLUDED.posted_at, note = EXCLUDED.note, related_doc_type = EXCLUDED.related_doc_type,
       related_doc_id = EXCLUDED.related_doc_id, warehouse_id = EXCLUDED.warehouse_id,
       ${t.categoryCol} = EXCLUDED.${t.categoryCol}, ${t.handledByCol} = EXCLUDED.${t.handledByCol},
       ${xd ? 'receiver_user_id = EXCLUDED.receiver_user_id,' : ''} updated_at = now()`,
    [
      a.id,
      a.code,
      d.branchId,
      a.status,
      a.txnTime,
      a.posted,
      d.createdBy,
      d.note,
      d.source,
      d.clientUuid,
      d.relatedDocType,
      d.relatedDocId,
      d.warehouseId,
      d.categoryId,
      d.handledBy,
      ...(xd ? [d.receiverUserId] : []),
    ],
  )
  await tx.query(`DELETE FROM ${t.lines} WHERE ${t.fk} = $1`, [a.id])
  for (const [i, l] of d.lines.entries())
    await tx.query(
      `INSERT INTO ${t.lines}(id, ${t.fk}, line_no, product_id, base_product_id, conversion_value, qty, base_qty, note, serials)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        l.lineId,
        a.id,
        i + 1,
        l.productId,
        l.baseProductId,
        l.conversionValue,
        l.qty,
        l.baseQty,
        l.note,
        l.serials?.length ? l.serials : null,
      ],
    )
}

function makeIssueHandler(kind: IssueKind): DocumentHandler<IssueDoc> {
  const t = ISSUE_TABLES[kind]
  return {
    docType: kind,
    presetId: (d) => d.id,
    presetCode: (d) => d.presetCode,

    validateStatic(d) {
      if (d.kind !== kind) throw new Error('Sai loại phiếu')
      if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', `${t.label} cần ít nhất 1 dòng hàng`)
      for (const [i, l] of d.lines.entries())
        if (!toD(l.baseQty).gt(0))
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải lớn hơn 0`)
    },

    lockKeys: (d) => ({
      stock: d.lines.map((l) => ({
        branchId: d.branchId,
        warehouseId: d.warehouseId,
        productId: l.baseProductId,
      })),
    }),

    buildLedgerPlan(d, snap): LedgerPlan {
      const plan = emptyPlan()
      plan.stock = buildStockLines(
        snap,
        d.lines.map((l) => ({
          warehouseId: d.warehouseId,
          productId: l.baseProductId,
          qty: l.baseQty,
          kind: 'OUT' as const,
          docLineId: l.lineId,
        })),
      )
      plan.lineCostTable = t.lines
      const per = new Map<string, ReturnType<typeof toD>>()
      for (const s of plan.stock) per.set(s.productId, (per.get(s.productId) ?? toD(0)).minus(s.valueChange))
      for (const [productId, amount] of per)
        if (!amount.isZero()) plan.productStats.push({ productId, column: t.statColumn, amount })
      return plan
    },

    checkConstraints: (_d, plan, snap, ctx) => checkStockAvailable(plan, snap, ctx.source),

    async saveDocument(tx, d, a) {
      const cur = await tx.query<{ status: string }>(
        `SELECT status FROM ${t.header} WHERE id = $1 FOR UPDATE`,
        [a.id],
      )
      if (cur.rows[0] && cur.rows[0].status !== 'DRAFT')
        throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
      await writeIssue(tx, d, {
        id: a.id,
        code: a.code,
        status: 'COMPLETED',
        txnTime: a.txnTime,
        posted: true,
      })
      await applyDocSerials(
        tx,
        { docType: kind, docId: a.id, version: a.version },
        d.lines.flatMap((l) =>
          l.serials?.length
            ? [
                {
                  lineId: l.lineId,
                  productId: l.baseProductId,
                  serials: l.serials,
                  from: { status: 'IN_STOCK' as const, warehouseId: d.warehouseId },
                  to: { status: 'DISPOSED' as const, warehouseId: null },
                },
              ]
            : [],
        ),
      )
    },

    /** S18: đổi thời gian giao dịch (QĐ-02) — bộ ghi sổ đã đổi giờ ở sổ; ở đây đổi giờ trên chứng từ. */
    async onTimeChanged(tx: Tx, saved, at) {
      await tx.query(`UPDATE ${t.header} SET txn_time = $2, updated_at = now() WHERE id = $1`, [
        saved.docId,
        at,
      ])
    },

    async onCancelled(tx: Tx, saved, info) {
      await tx.query(
        `UPDATE ${t.header} SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now() WHERE id = $1`,
        [saved.docId, info.at, info.reason],
      )
    },
  }
}

export const disposalHandler = makeIssueHandler('XH')
export const internalIssueHandler = makeIssueHandler('XD')
export const issueHandler = (k: IssueKind) => (k === 'XH' ? disposalHandler : internalIssueHandler)
