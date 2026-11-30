/** Tiện ích chung của module kho (S14). */
import { createHash } from 'node:crypto'
import { DomainError, type PermissionKey } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import type { PostResult, Queryable } from '@kiot/posting-engine'
import type { AuthContext } from '../platform'

/** id tất định từ khóa lệnh (gửi lại cùng khóa → cùng nội dung → bộ ghi sổ trả kết quả cũ). */
export const detId = (key: string, i: number | string) => {
  const h = createHash('sha256').update(`${key}:${i}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export const s = (v: unknown) => (v === null || v === undefined ? null : toD(v as string).toString())

export function need(a: AuthContext, ...keys: PermissionKey[]) {
  const missing = keys.filter((k) => !a.permissions.has(k))
  if (missing.length)
    throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
}

export const meta = (a: AuthContext, clientUuid: string) => ({
  clientUuid,
  actorId: a.userId,
  branchId: a.branchId!,
  ...(a.deviceId ? { deviceId: a.deviceId } : {}),
  source: 'web' as const,
})

/** Kết quả cũ của lệnh đã chạy xong (gửi lại cùng Idempotency-Key). */
export async function prior(db: Queryable, key: string, docType: string): Promise<PostResult | null> {
  const r = await db.query<{ response: PostResult | null }>(
    `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND doc_type = $2 AND status = 'DONE'`,
    [key, docType],
  )
  return r.rows[0]?.response ?? null
}

/** Kho phải thuộc chi nhánh đang làm việc và đang hoạt động. */
export async function requireWarehouse(db: Queryable, a: AuthContext, warehouseId: string) {
  const wh = (
    await db.query<{ branch_id: string; status: string; name: string }>(
      `SELECT branch_id, status, name FROM warehouses WHERE id = $1`,
      [warehouseId],
    )
  ).rows[0]
  if (!wh) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho')
  if (wh.branch_id !== a.branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh khác')
  if (wh.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', 'Kho đã ngừng hoạt động')
  return wh
}

/** Chứng từ liên quan (vd. mã phiếu chuyển bị lệch — QĐ-04): tra theo mã, cùng chi nhánh hoặc chi nhánh nhận. */
const RELATED: Record<string, { type: string; table: string; extra?: string }> = {
  HD: { type: 'HD', table: 'invoices' },
  HDO: { type: 'HD', table: 'invoices' },
  TH: { type: 'TH', table: 'sales_returns' },
  PN: { type: 'PN', table: 'purchase_receipts' },
  THN: { type: 'THN', table: 'purchase_returns' },
  CH: { type: 'CH', table: 'transfers', extra: 'OR to_branch_id = $2' },
  KK: { type: 'KK', table: 'stocktakes' },
  XH: { type: 'XH', table: 'disposals' },
  XD: { type: 'XD', table: 'internal_issues' },
}
export async function resolveRelatedDoc(
  db: Queryable,
  branchId: string,
  code: string | null | undefined,
): Promise<{ type: string; id: string; code: string } | null> {
  const c = code?.trim().toUpperCase()
  if (!c) return null
  const prefix = /^[A-Z]+/.exec(c)?.[0] ?? ''
  const t = RELATED[prefix]
  if (!t) throw new DomainError('VALIDATION_FAILED', `Mã chứng từ liên quan "${code}" không đúng dạng`)
  const r = await db.query<{ id: string; code: string }>(
    `SELECT id, code FROM ${t.table} WHERE upper(code) = $1 AND (branch_id = $2 ${t.extra ?? ''}) LIMIT 1`,
    [c, branchId],
  )
  const x = r.rows[0]
  if (!x) throw new DomainError('VALIDATION_FAILED', `Không tìm thấy chứng từ liên quan ${c} ở chi nhánh này`)
  return { type: t.type, id: x.id, code: x.code }
}

/** Mã của chứng từ liên quan đã lưu (để hiển thị). */
export async function relatedDocView(
  db: Queryable,
  type: string | null,
  id: string | null,
): Promise<{ type: string; id: string; code: string } | null> {
  if (!type || !id) return null
  const t = Object.values(RELATED).find((x) => x.type === type)
  if (!t) return { type, id, code: '' }
  const r = await db.query<{ code: string }>(`SELECT code FROM ${t.table} WHERE id = $1`, [id])
  return { type, id, code: r.rows[0]?.code ?? '' }
}

/** Danh sách theo thời gian giảm dần: con trỏ "giờ|id". */
export const timeCursor = (rows: { txn_time: Date; id: string }[], limit: number, total: number) => {
  const last = rows[rows.length - 1]
  return total > limit && last ? `${last.txn_time.toISOString()}|${last.id}` : null
}
