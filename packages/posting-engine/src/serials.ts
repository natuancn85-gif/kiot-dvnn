/**
 * Serial / IMEI (CR-035, KV-069): chuyển trạng thái serial theo chứng từ + ghi `doc_line_serials` để hủy / sửa đảo lại đúng.
 * Chỉ posting-engine ghi `product_serials.status / warehouse_id` (cột ⚙). Handler gọi `applyDocSerials` trong `saveDocument`
 * (sau khi khóa tồn kho — cùng giao dịch); bộ ghi sổ gọi `revertDocSerials` khi hủy / sửa.
 * Cập nhật có điều kiện (đúng trạng thái + kho) → 2 quầy cùng bán 1 serial: quầy sau chờ khóa dòng rồi báo SERIAL_UNAVAILABLE.
 */
import { randomUUID } from 'node:crypto'
import { DomainError } from '@kiot/contracts'
import type { Tx } from './types'

export type SerialStatus = 'IN_STOCK' | 'IN_TRANSIT' | 'SOLD' | 'RETURNED_TO_SUPPLIER' | 'DISPOSED' | 'LOST'

export interface SerialMove {
  lineId: string | null
  productId: string
  serials: string[]
  /** null = serial mới (nhập hàng / khai báo tồn): tạo nếu chưa có; có rồi thì phải đang ở trạng thái đã ra khỏi kho. */
  from: { status: SerialStatus; warehouseId: string | null } | null
  to: { status: SerialStatus; warehouseId: string | null }
}

/** Trạng thái serial đã ra khỏi cửa hàng — nhập lại được bằng phiếu nhập (mua lại / NCC đổi trả). */
const DA_RA = ['SOLD', 'RETURNED_TO_SUPPLIER', 'DISPOSED', 'LOST']

/** Chuẩn hóa danh sách serial: bỏ khoảng trắng, bỏ dòng trống; trùng trong cùng dòng → lỗi. */
export function chuanSerial(xs: readonly string[]): string[] {
  const out = xs.map((x) => x.trim()).filter(Boolean)
  const seen = new Set<string>()
  for (const s of out) {
    const k = s.toUpperCase()
    if (seen.has(k)) throw new DomainError('VALIDATION_FAILED', `Serial "${s}" bị nhập 2 lần`)
    seen.add(k)
  }
  return out
}

export async function applyDocSerials(
  tx: Tx,
  doc: { docType: string; docId: string; version?: number },
  moves: SerialMove[],
): Promise<void> {
  for (const m of moves) {
    const serials = chuanSerial(m.serials)
    if (!serials.length) continue
    if (m.from === null) {
      // Có rồi mà còn trong kho / đang chuyển → trùng; đã ra khỏi cửa hàng → nhập lại.
      const r = await tx.query<{ serial: string; status: string }>(
        `SELECT serial, status FROM product_serials WHERE product_id = $1 AND upper(serial) = ANY($2::text[]) FOR UPDATE`,
        [m.productId, serials.map((s) => s.toUpperCase())],
      )
      const dang = r.rows.filter((x) => !DA_RA.includes(x.status))
      if (dang.length)
        throw new DomainError(
          'SERIAL_DUPLICATE',
          `Serial đã có trong kho: ${dang.map((x) => x.serial).join(', ')}`,
          { serials: dang.map((x) => x.serial) },
        )
      const co = new Map(r.rows.map((x) => [x.serial.toUpperCase(), x]))
      for (const s of serials) {
        const cu = co.get(s.toUpperCase())
        if (cu)
          await tx.query(
            `UPDATE product_serials SET status = $3, warehouse_id = $4, last_doc_type = $5, last_doc_id = $6, updated_at = now()
             WHERE product_id = $1 AND serial = $2`,
            [m.productId, cu.serial, m.to.status, m.to.warehouseId, doc.docType, doc.docId],
          )
        else
          await tx.query(
            `INSERT INTO product_serials(id, product_id, serial, status, warehouse_id, last_doc_type, last_doc_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [randomUUID(), m.productId, s, m.to.status, m.to.warehouseId, doc.docType, doc.docId],
          )
        await record(tx, doc, m, s, cu ? { status: cu.status, warehouseId: null } : null)
      }
      continue
    }
    const r = await tx.query<{ serial: string }>(
      `UPDATE product_serials SET status = $5, warehouse_id = $6, last_doc_type = $7, last_doc_id = $8, updated_at = now()
       WHERE product_id = $1 AND upper(serial) = ANY($2::text[]) AND status = $3 AND warehouse_id IS NOT DISTINCT FROM $4
       RETURNING serial`,
      [
        m.productId,
        serials.map((s) => s.toUpperCase()),
        m.from.status,
        m.from.warehouseId,
        m.to.status,
        m.to.warehouseId,
        doc.docType,
        doc.docId,
      ],
    )
    if (r.rowCount !== serials.length) {
      const ok = new Set(r.rows.map((x) => x.serial.toUpperCase()))
      const thieu = serials.filter((s) => !ok.has(s.toUpperCase()))
      throw new DomainError(
        'SERIAL_UNAVAILABLE',
        `Serial không có trong kho hoặc không đúng trạng thái: ${thieu.join(', ')}`,
        { serials: thieu, expected: m.from.status },
      )
    }
    for (const x of r.rows) await record(tx, doc, m, x.serial, m.from)
  }
}

async function record(
  tx: Tx,
  doc: { docType: string; docId: string; version?: number },
  m: SerialMove,
  serial: string,
  from: { status: string; warehouseId: string | null } | null,
) {
  await tx.query(
    `INSERT INTO doc_line_serials(id, doc_type, doc_id, doc_version, line_id, product_id, serial, from_status, from_warehouse_id,
       to_status, to_warehouse_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      randomUUID(),
      doc.docType,
      doc.docId,
      doc.version ?? 1,
      m.lineId,
      m.productId,
      serial,
      from?.status ?? null,
      from?.warehouseId ?? null,
      m.to.status,
      m.to.warehouseId,
    ],
  )
}

/**
 * Hủy / sửa: đưa serial của chứng từ về trạng thái trước (đảo từng bước, mới trước). Serial đã đi tiếp (bán, chuyển…) → SERIAL_UNAVAILABLE.
 * Serial do chứng từ tạo mới (from NULL) → xóa. Gọi trong giao dịch hủy của bộ ghi sổ.
 */
export async function revertDocSerials(tx: Tx, docType: string, docId: string): Promise<void> {
  const rows = (
    await tx.query<{
      id: string
      product_id: string
      serial: string
      from_status: string | null
      from_warehouse_id: string | null
      to_status: string
      to_warehouse_id: string | null
    }>(
      `SELECT id, product_id, serial, from_status, from_warehouse_id, to_status, to_warehouse_id FROM doc_line_serials
       WHERE doc_type = $1 AND doc_id = $2 AND reversed_at IS NULL ORDER BY created_at DESC, id`,
      [docType, docId],
    )
  ).rows
  for (const x of rows) {
    const r =
      x.from_status === null
        ? await tx.query(
            `DELETE FROM product_serials WHERE product_id = $1 AND serial = $2 AND status = $3
               AND warehouse_id IS NOT DISTINCT FROM $4`,
            [x.product_id, x.serial, x.to_status, x.to_warehouse_id],
          )
        : await tx.query(
            `UPDATE product_serials SET status = $5, warehouse_id = COALESCE($6, warehouse_id), updated_at = now()
             WHERE product_id = $1 AND serial = $2 AND status = $3 AND warehouse_id IS NOT DISTINCT FROM $4`,
            [x.product_id, x.serial, x.to_status, x.to_warehouse_id, x.from_status, x.from_warehouse_id],
          )
    if (r.rowCount !== 1)
      throw new DomainError(
        'SERIAL_UNAVAILABLE',
        `Serial ${x.serial} đã được dùng ở chứng từ khác — không hủy / sửa được chứng từ này`,
        { serial: x.serial },
      )
    await tx.query(`UPDATE doc_line_serials SET reversed_at = now() WHERE id = $1`, [x.id])
  }
}

/** Serial theo dòng của 1 chứng từ (để hiện ở chi tiết hóa đơn / phiếu trả) — dòng id → danh sách serial. */
export async function serialsOfDoc(
  q: Pick<Tx, 'query'>,
  docType: string,
  docId: string,
): Promise<Map<string, string[]>> {
  const r = await q.query<{ line_id: string; serials: string[] }>(
    `SELECT line_id, array_agg(serial ORDER BY created_at, serial) AS serials FROM doc_line_serials
     WHERE doc_type = $1 AND doc_id = $2 AND line_id IS NOT NULL GROUP BY line_id`,
    [docType, docId],
  )
  return new Map(r.rows.map((x) => [x.line_id, x.serials]))
}
