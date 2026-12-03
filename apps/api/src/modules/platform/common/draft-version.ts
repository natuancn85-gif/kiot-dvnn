/**
 * Báo khi 2 người cùng sửa 1 phiếu tạm (S21, CR-016): giao diện gửi header If-Match = updatedAt lúc mở phiếu;
 * phiếu đã được lưu sau lúc đó → VERSION_CONFLICT (không ghi đè bản của người kia). Gọi SAU khi đã khóa dòng phiếu
 * (SELECT … FOR UPDATE) trong cùng giao dịch. Không gửi If-Match (app cũ / công cụ) → không kiểm.
 */
import { DomainError } from '@kiot/contracts'
import type { DbClient } from '../../../db.provider'

export const DRAFT_TABLES = ['purchase_receipts', 'transfers', 'disposals', 'internal_issues'] as const
export type DraftTable = (typeof DRAFT_TABLES)[number]

/** updatedAt của phiếu dạng ISO (mili giây — giống giá trị GET chi tiết trả cho giao diện). */
export async function draftUpdatedAt(tx: DbClient, table: DraftTable, id: string): Promise<string> {
  if (!DRAFT_TABLES.includes(table)) throw new Error(`Bảng không hỗ trợ: ${table}`)
  const r = await tx.query<{ u: Date }>(`SELECT updated_at AS u FROM ${table} WHERE id = $1`, [id])
  return r.rows[0]!.u.toISOString()
}

export async function checkDraftVersion(
  tx: DbClient,
  table: DraftTable,
  id: string,
  expected: string | null | undefined,
): Promise<void> {
  if (!expected) return
  if (!DRAFT_TABLES.includes(table)) throw new Error(`Bảng không hỗ trợ: ${table}`)
  // CSDL giữ tới micro giây, giao diện chỉ có mili giây → coi là "chưa đổi" khi lệch dưới 1 ms
  const r = await tx.query<{ changed: boolean; u: Date }>(
    `SELECT abs(extract(epoch FROM updated_at) * 1000 - extract(epoch FROM $2::timestamptz) * 1000) >= 1 AS changed,
       updated_at AS u
     FROM ${table} WHERE id = $1`,
    [id, expected],
  )
  if (r.rows[0]?.changed)
    throw new DomainError(
      'VERSION_CONFLICT',
      'Phiếu vừa được người khác lưu — mở lại phiếu để xem bản mới rồi sửa tiếp',
      {
        currentUpdatedAt: r.rows[0].u.toISOString(),
      },
    )
}
