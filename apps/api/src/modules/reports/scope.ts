/**
 * Phạm vi chi nhánh của báo cáo (S17): chi nhánh đang làm việc, danh sách chi nhánh, hoặc "all" = mọi chi nhánh người dùng
 * có quyền xem báo cáo đó (chủ cửa hàng: toàn chuỗi). Giá vốn / lợi nhuận chỉ hiện khi có cost.view ở MỌI chi nhánh trong phạm vi.
 */
import { DomainError } from '@kiot/contracts'
import type { DbPool } from '../../db.provider'
import { type AuthContext, type PermissionService, isUuid, requireBranch } from '../platform'

export interface ReportScope {
  branchIds: string[]
  /** Được xem giá vốn / lợi nhuận. */
  cost: boolean
}

export async function resolveScope(
  pool: DbPool,
  perms: PermissionService,
  a: AuthContext,
  perm: string,
  branchIds?: string,
): Promise<ReportScope> {
  const current = requireBranch(a)
  let ids: string[]
  if (!branchIds) ids = [current]
  else if (branchIds === 'all') {
    const r = await pool.query<{ id: string }>(
      a.isOwner
        ? `SELECT id FROM branches ORDER BY code, id`
        : `SELECT b.id FROM branches b JOIN user_branch_roles u ON u.branch_id = b.id AND u.user_id = $1 ORDER BY b.code, b.id`,
      a.isOwner ? [] : [a.userId],
    )
    ids = r.rows.map((x) => x.id)
  } else {
    ids = [...new Set(branchIds.split(','))]
    if (!ids.every(isUuid)) throw new DomainError('VALIDATION_FAILED', 'branchIds không hợp lệ')
  }
  const out: string[] = []
  let cost = true
  for (const id of ids) {
    const acc =
      id === current
        ? { member: true, permissions: a.permissions as Set<string> }
        : await perms.branchAccess(pool, a.userId, id, a.isOwner)
    if (!acc.member || !acc.permissions.has(perm)) {
      if (branchIds === 'all') continue
      if (!acc.member) throw new DomainError('BRANCH_SCOPE_DENIED', 'Không thuộc chi nhánh này')
      throw new DomainError('PERMISSION_DENIED', 'Không có quyền xem báo cáo này')
    }
    out.push(id)
    if (!acc.permissions.has('cost.view')) cost = false
  }
  if (!out.length) throw new DomainError('PERMISSION_DENIED', 'Không có quyền xem báo cáo')
  return { branchIds: out, cost }
}
