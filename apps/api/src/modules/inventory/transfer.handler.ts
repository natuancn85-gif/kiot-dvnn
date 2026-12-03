/**
 * Chuyển hàng (S15, 03 B5, QĐ-04, 12 §5.3, CR-011). 2 lần ghi sổ trên cùng 1 phiếu:
 * - Gửi (`CH`): xuất kho chuyển theo giá vốn CN chuyển (OUT) → giá chuyển dòng = giá vốn lúc gửi (cột ⚙, không sửa tay),
 *   phiếu sang Đang chuyển. Online không gửi quá tồn. Hủy khi Đang chuyển = đảo dòng xuất tại lúc hủy (QĐ-11 = B).
 * - Nhận (`CHN`, cùng id + mã): nhập kho nhận đúng SL trên phiếu, giá trị = giá trị đã rời kho chuyển (IN_PRICED) → giá trị
 *   rời bên chuyển = giá trị vào bên nhận đến 4 số lẻ; cùng chi nhánh → giá vốn không đổi. Có báo lệch đang mở → chặn
 *   (TRANSFER_HAS_DISCREPANCY). Phiếu đã nhận không hủy (lập phiếu chuyển ngược).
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

export interface TransferLine {
  lineId: string
  productId: string
  baseProductId: string
  conversionValue: string
  qty: string
  baseQty: string
  note: string | null
  /** CR-035: serial gửi đi (đã kiểm ở service khi gửi). */
  serials?: string[] | null
}
export interface TransferDoc {
  id: string
  /** Mã đã cấp (phiếu tạm) — gửi giữ mã. */
  code?: string
  fromBranchId: string
  fromWarehouseId: string
  toBranchId: string
  toWarehouseId: string
  relatedDocType: string | null
  relatedDocId: string | null
  note: string | null
  lines: TransferLine[]
  clientUuid: string
  createdBy: string
  sentBy: string
  source: DocSource
}
export interface TransferReceiveDoc {
  id: string
  code: string
  toBranchId: string
  toWarehouseId: string
  /** Dòng đã gửi: SL cơ bản + giá trị đã rời kho chuyển (cột ⚙ do bộ ghi sổ ghi lúc gửi). */
  lines: { lineId: string; baseProductId: string; baseQty: string; value: string }[]
  noteReceive: string | null
  receivedBy: string
}

/** Ghi phiếu chuyển (tạm / gửi) — ghi đè dòng. Cột ⚙ (transfer_price, value, total_value) để bộ ghi sổ ghi. */
export async function writeTransfer(
  tx: Tx,
  d: TransferDoc,
  a: { id: string; code: string; status: 'DRAFT' | 'IN_TRANSIT'; txnTime: Date; posted: boolean },
): Promise<void> {
  const totalQty = d.lines.reduce((t, l) => t.plus(l.qty), toD(0)).toString()
  await tx.query(
    `INSERT INTO transfers(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
       related_doc_type, related_doc_id, from_warehouse_id, to_branch_id, to_warehouse_id, sent_at, sent_by, total_qty)
     VALUES ($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END,$7,$8,$9,$10,1,$11,$12,$13,$14,$15,
       CASE WHEN $6 THEN $5::timestamptz END, CASE WHEN $6 THEN $16::uuid END, $17)
     ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, status = EXCLUDED.status, txn_time = EXCLUDED.txn_time,
       posted_at = EXCLUDED.posted_at, note = EXCLUDED.note, related_doc_type = EXCLUDED.related_doc_type,
       related_doc_id = EXCLUDED.related_doc_id, from_warehouse_id = EXCLUDED.from_warehouse_id,
       to_branch_id = EXCLUDED.to_branch_id, to_warehouse_id = EXCLUDED.to_warehouse_id, sent_at = EXCLUDED.sent_at,
       sent_by = EXCLUDED.sent_by, total_qty = EXCLUDED.total_qty, updated_at = now()`,
    [
      a.id,
      a.code,
      d.fromBranchId,
      a.status,
      a.txnTime,
      a.posted,
      d.createdBy,
      d.note,
      d.source,
      d.clientUuid,
      d.relatedDocType,
      d.relatedDocId,
      d.fromWarehouseId,
      d.toBranchId,
      d.toWarehouseId,
      d.sentBy,
      totalQty,
    ],
  )
  await tx.query(`DELETE FROM transfer_lines WHERE transfer_id = $1`, [a.id])
  for (const [i, l] of d.lines.entries())
    await tx.query(
      `INSERT INTO transfer_lines(id, transfer_id, line_no, product_id, base_product_id, conversion_value, qty, base_qty, note,
         serials) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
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

export const transferSendHandler: DocumentHandler<TransferDoc> = {
  docType: 'CH',
  presetId: (d) => d.id,
  presetCode: (d) => d.code,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu chuyển cần ít nhất 1 dòng hàng')
    if (d.fromWarehouseId === d.toWarehouseId)
      throw new DomainError('VALIDATION_FAILED', 'Kho nhận phải khác kho chuyển')
    for (const [i, l] of d.lines.entries())
      if (!toD(l.baseQty).gt(0))
        throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải lớn hơn 0`)
  },

  lockKeys: (d) => ({
    stock: d.lines.map((l) => ({
      branchId: d.fromBranchId,
      warehouseId: d.fromWarehouseId,
      productId: l.baseProductId,
    })),
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    plan.stock = buildStockLines(
      snap,
      d.lines.map((l) => ({
        warehouseId: d.fromWarehouseId,
        productId: l.baseProductId,
        qty: l.baseQty,
        kind: 'OUT' as const,
        docLineId: l.lineId,
      })),
    )
    plan.lineCostTable = 'transfer_lines'
    return plan
  },

  checkConstraints: (_d, plan, snap, ctx) => checkStockAvailable(plan, snap, ctx.source),

  async saveDocument(tx, d, a) {
    const cur = await tx.query<{ status: string }>(`SELECT status FROM transfers WHERE id = $1 FOR UPDATE`, [
      a.id,
    ])
    if (cur.rows[0] && cur.rows[0].status !== 'DRAFT')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu chuyển không còn là phiếu tạm')
    await writeTransfer(tx, d, {
      id: a.id,
      code: a.code,
      status: 'IN_TRANSIT',
      txnTime: a.txnTime,
      posted: true,
    })
    // CR-035: serial rời kho chuyển → đang chuyển (gắn kho nhận); nhận hàng mới vào kho nhận.
    await applyDocSerials(
      tx,
      { docType: 'CH', docId: a.id },
      d.lines.flatMap((l) =>
        l.serials?.length
          ? [
              {
                lineId: l.lineId,
                productId: l.baseProductId,
                serials: l.serials,
                from: { status: 'IN_STOCK' as const, warehouseId: d.fromWarehouseId },
                to: { status: 'IN_TRANSIT' as const, warehouseId: d.toWarehouseId },
              },
            ]
          : [],
      ),
    )
  },

  /** Chỉ hủy được khi Đang chuyển (khóa dòng phiếu — không chạy song song với Nhận hàng). Báo lệch đang mở tự đóng. */
  async onCancelled(tx: Tx, saved, info) {
    const r = await tx.query(
      `UPDATE transfers SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, has_discrepancy = false,
         updated_at = now() WHERE id = $1 AND status = 'IN_TRANSIT'`,
      [saved.docId, info.at, info.reason],
    )
    if (!r.rowCount)
      throw new DomainError(
        'DOC_STATUS_INVALID',
        'Chỉ hủy được phiếu đang chuyển — phiếu đã nhận thì lập phiếu chuyển ngược',
      )
    await tx.query(
      `UPDATE transfer_discrepancies SET status = 'RESOLVED', resolved_at = $2,
         resolution_note = 'Hủy phiếu chuyển: ' || $3
       WHERE transfer_id = $1 AND status = 'OPEN'`,
      [saved.docId, info.at, info.reason],
    )
  },
}

export const transferReceiveHandler: DocumentHandler<TransferReceiveDoc> = {
  docType: 'CHN',
  presetId: (d) => d.id,
  presetCode: (d) => d.code,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu chuyển không có dòng hàng')
  },

  lockKeys: (d) => ({
    stock: d.lines.map((l) => ({
      branchId: d.toBranchId,
      warehouseId: d.toWarehouseId,
      productId: l.baseProductId,
    })),
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    plan.stock = buildStockLines(
      snap,
      d.lines.map((l) => ({
        warehouseId: d.toWarehouseId,
        productId: l.baseProductId,
        qty: l.baseQty,
        kind: 'IN_PRICED' as const,
        value: l.value,
        docLineId: l.lineId,
      })),
    )
    return plan
  },

  checkConstraints: () => [],

  async saveDocument(tx, d, a) {
    const r = await tx.query(
      `UPDATE transfers SET status = 'RECEIVED', received_at = $2, received_by = $3, note_receive = $4, updated_at = now()
       WHERE id = $1 AND status = 'IN_TRANSIT' AND NOT has_discrepancy`,
      [a.id, a.txnTime, d.receivedBy, d.noteReceive],
    )
    if (r.rowCount) {
      // CR-035: serial của phiếu gửi → vào kho nhận.
      const sent = await tx.query<{ line_id: string; product_id: string; serial: string }>(
        `SELECT line_id, product_id, serial FROM doc_line_serials
         WHERE doc_type = 'CH' AND doc_id = $1 AND reversed_at IS NULL ORDER BY line_id`,
        [a.id],
      )
      const byLine = new Map<string, { productId: string; serials: string[] }>()
      for (const x of sent.rows) {
        const g = byLine.get(x.line_id) ?? { productId: x.product_id, serials: [] }
        g.serials.push(x.serial)
        byLine.set(x.line_id, g)
      }
      await applyDocSerials(
        tx,
        { docType: 'CHN', docId: a.id },
        [...byLine].map(([lineId, g]) => ({
          lineId,
          productId: g.productId,
          serials: g.serials,
          from: { status: 'IN_TRANSIT' as const, warehouseId: d.toWarehouseId },
          to: { status: 'IN_STOCK' as const, warehouseId: d.toWarehouseId },
        })),
      )
      return
    }
    const x = (
      await tx.query<{ status: string; has_discrepancy: boolean }>(
        `SELECT status, has_discrepancy FROM transfers WHERE id = $1`,
        [a.id],
      )
    ).rows[0]
    if (x?.status === 'IN_TRANSIT' && x.has_discrepancy)
      throw new DomainError(
        'TRANSFER_HAS_DISCREPANCY',
        'Phiếu đang có báo lệch — xử lý hoặc gỡ báo lệch trước khi nhận',
      )
    throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không ở trạng thái Đang chuyển')
  },

  onCancelled() {
    throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã nhận không hủy được — lập phiếu chuyển ngược')
  },
}
