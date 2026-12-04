/**
 * Quy tắc xóa đối tác dùng chung (CR-044 — thử 100 lần T6): khách hàng và NCC
 * - đã xóa → NOT_FOUND (xóa lần 2 không báo "thành công" giả);
 * - còn nợ (≠ 0, kể cả nợ âm / tiền dư) → chặn: phải thanh toán / điều chỉnh công nợ về 0 trước;
 * - đã có chứng từ → chặn xóa, chỉ "Ngừng hoạt động" (giữ lịch sử, báo cáo theo đối tác không mất tên).
 * Công nợ đọc qua PartnerQuery của bộ ghi sổ (không đọc thẳng bảng sổ).
 */
import { DomainError } from '@kiot/contracts'
import { PartnerQuery } from '@kiot/posting-engine'
import type { DbClient } from '../../db.provider'

const LABEL = { CUSTOMER: 'Khách hàng', SUPPLIER: 'Nhà cung cấp' } as const

/** Chứng từ trỏ tới đối tác (bỏ phiếu tạm / đã hủy: không để lại giao dịch). */
const DOC_SQL = {
  CUSTOMER: `SELECT 'hóa đơn' AS k FROM invoices WHERE customer_id = $1
             UNION ALL SELECT 'phiếu trả hàng' FROM sales_returns WHERE customer_id = $1
             UNION ALL SELECT 'phiếu đặt hàng' FROM orders WHERE customer_id = $1 AND status <> 'CANCELLED'`,
  SUPPLIER: `SELECT 'phiếu nhập' AS k FROM purchase_receipts WHERE supplier_id = $1 AND status NOT IN ('DRAFT','CANCELLED')
             UNION ALL SELECT 'phiếu trả hàng nhập' FROM purchase_returns WHERE supplier_id = $1`,
} as const

const vnd = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

export async function assertPartnerDeletable(
  tx: DbClient,
  type: 'CUSTOMER' | 'SUPPLIER',
  id: string,
  code: string,
): Promise<void> {
  const table = type === 'CUSTOMER' ? 'customers' : 'suppliers'
  const row = await tx.query(`SELECT deleted_at FROM ${table} WHERE id = $1 FOR UPDATE`, [id])
  if (!row.rows[0] || row.rows[0].deleted_at)
    throw new DomainError('NOT_FOUND', `${LABEL[type]} ${code} đã bị xóa`)
  const { debt } = await PartnerQuery.balance(tx, { type, partnerId: id })
  if (!debt.isZero())
    throw new DomainError(
      'ENTITY_IN_USE',
      `${LABEL[type]} ${code} còn ${debt.isNegative() ? 'dư' : 'nợ'} ${vnd(debt.abs().toString())}đ — thanh toán / điều chỉnh công nợ về 0 trước khi xóa`,
      { debt: debt.toString() },
    )
  const docs = await tx.query<{ k: string }>(`SELECT DISTINCT k FROM (${DOC_SQL[type]}) x`, [id])
  const ledger = await PartnerQuery.ledger(tx, { type, partnerId: id, limit: 1 })
  if (docs.rowCount || ledger.items.length)
    throw new DomainError(
      'ENTITY_IN_USE',
      `${LABEL[type]} ${code} đã có giao dịch${docs.rowCount ? ` (${docs.rows.map((x) => x.k).join(', ')})` : ''} — không xóa được, hãy chọn "Ngừng hoạt động"`,
    )
}
