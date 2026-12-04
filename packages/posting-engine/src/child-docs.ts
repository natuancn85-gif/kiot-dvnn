/**
 * Chứng từ con còn hiệu lực (CR-044 — thử 100 lần T2/T3): chứng từ gốc đã có phiếu trả (hóa đơn ← trả hàng,
 * phiếu nhập ← trả hàng nhập) thì KHÔNG hủy / sửa được cho tới khi hủy hết phiếu trả. Không chặn → hủy gốc đảo đủ
 * SL gốc trong khi phần đã trả đã được cộng / trừ 1 lần → tồn ảo, hoàn tiền 2 lần, nợ âm.
 *
 * Quy tắc chung cho MỌI loại chứng từ có dòng nhận "đã trả" (`LINE_RETURN_TABLES`): loại mới chỉ cần thêm 1 dòng
 * vào `RETURN_PARENTS`. Kiểm SAU khi khóa sổ (khóa thêm các dòng gốc FOR UPDATE → phiếu trả đang ghi song song phải
 * chờ; phiếu trả tới sau thì `assertReturnParentPosted` chặn).
 */
import { DomainError } from '@kiot/contracts'
import type { LineReturnTable, Tx } from './types'

/** Loại chứng từ gốc → bảng dòng nhận "đã trả" + cột trỏ về chứng từ gốc. */
const RETURN_PARENTS: Record<string, { table: LineReturnTable; docColumn: string; label: string }> = {
  HD: { table: 'invoice_lines', docColumn: 'invoice_id', label: 'Hóa đơn' },
  PN: { table: 'purchase_receipt_lines', docColumn: 'receipt_id', label: 'Phiếu nhập' },
}

/** Câu "SQL lấy id chứng từ gốc của 1 dòng" theo bảng dòng (dòng thành phần combo đi qua dòng hóa đơn). */
const PARENT_OF_LINE: Record<LineReturnTable, { docType: string; sql: string }> = {
  invoice_lines: { docType: 'HD', sql: `SELECT invoice_id AS doc_id FROM invoice_lines WHERE id = $1` },
  invoice_line_components: {
    docType: 'HD',
    sql: `SELECT l.invoice_id AS doc_id FROM invoice_line_components c
          JOIN invoice_lines l ON l.id = c.invoice_line_id WHERE c.id = $1`,
  },
  purchase_receipt_lines: {
    docType: 'PN',
    sql: `SELECT receipt_id AS doc_id FROM purchase_receipt_lines WHERE id = $1`,
  },
}

/** Mã các phiếu trả còn hiệu lực trỏ vào dòng của chứng từ gốc (rỗng = không có). */
export async function activeReturnCodes(tx: Tx, docType: string, docId: string): Promise<string[]> {
  const p = RETURN_PARENTS[docType]
  if (!p) return []
  const r = await tx.query<{ code: string }>(
    `SELECT DISTINCT pd.code FROM line_return_entries e
       JOIN posted_documents pd ON pd.doc_type = e.doc_type AND pd.doc_id = e.doc_id AND pd.status = 'POSTED'
      WHERE e.reverses_entry_id IS NULL AND e.target_table = $1
        AND e.target_line_id IN (SELECT id FROM ${p.table} WHERE ${p.docColumn} = $2)
      ORDER BY pd.code`,
    [p.table, docId],
  )
  return r.rows.map((x) => x.code)
}

/**
 * Gọi trong hủy / sửa, SAU khi khóa sổ: khóa các dòng gốc (phiếu trả đang ghi cùng dòng phải xong trước) rồi chặn
 * nếu còn phiếu trả chưa hủy.
 */
export async function assertNoActiveReturns(
  tx: Tx,
  docType: string,
  docId: string,
  code: string,
  action: 'cancel' | 'replace',
): Promise<void> {
  const p = RETURN_PARENTS[docType]
  if (!p) return
  await tx.query(`SELECT id FROM ${p.table} WHERE ${p.docColumn} = $1 ORDER BY id FOR UPDATE`, [docId])
  const codes = await activeReturnCodes(tx, docType, docId)
  if (!codes.length) return
  const shown = codes.slice(0, 5).join(', ') + (codes.length > 5 ? ` và ${codes.length - 5} phiếu khác` : '')
  throw new DomainError(
    'DOC_HAS_ACTIVE_RETURNS',
    `${p.label} ${code} đã có phiếu trả ${shown} — hủy phiếu trả trước rồi mới ${action === 'cancel' ? 'hủy' : 'sửa'}`,
    { returnCodes: codes },
  )
}

/** Phiếu trả mới ghi vào dòng gốc: chứng từ gốc phải còn hiệu lực (kiểm sau khi đã cập nhật / khóa dòng gốc). */
export async function assertReturnParentPosted(
  tx: Tx,
  table: LineReturnTable,
  lineId: string,
): Promise<void> {
  const q = PARENT_OF_LINE[table]
  const r = await tx.query<{ status: string; code: string }>(
    `SELECT pd.status, pd.code FROM (${q.sql}) x
       JOIN posted_documents pd ON pd.doc_type = '${q.docType}' AND pd.doc_id = x.doc_id`,
    [lineId],
  )
  const row = r.rows[0]
  if (row && row.status !== 'POSTED')
    throw new DomainError(
      'DOC_STATUS_INVALID',
      `${RETURN_PARENTS[q.docType]!.label} ${row.code} đã hủy — không trả hàng được`,
    )
}
