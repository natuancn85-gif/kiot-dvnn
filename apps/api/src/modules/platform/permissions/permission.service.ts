/**
 * Quyền hiệu lực của 1 người ở 1 chi nhánh = quyền vai trò ∪ quyền lẻ được thêm − quyền lẻ bị bỏ
 * − quyền chỉ của Chủ cửa hàng. Chủ cửa hàng: mọi quyền, mọi chi nhánh (01 A1).
 */
import { Injectable } from '@nestjs/common'
import { OWNER_ONLY_PERMISSIONS, PERMISSIONS } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'

export interface BranchAccess {
  exists: boolean
  status: 'ACTIVE' | 'INACTIVE' | null
  member: boolean
  roleId: string | null
  permissions: Set<string>
}

const ALL = new Set<string>(PERMISSIONS)

@Injectable()
export class PermissionService {
  async branchAccess(
    db: Queryable,
    userId: string,
    branchId: string,
    isOwner: boolean,
  ): Promise<BranchAccess> {
    const r = await db.query<{
      status: 'ACTIVE' | 'INACTIVE'
      role_id: string | null
      role_perms: string[]
      overrides: { k: string; g: boolean }[] | null
    }>(
      `SELECT b.status, ubr.role_id,
         COALESCE(ARRAY(SELECT rp.permission_key FROM role_permissions rp WHERE rp.role_id = ubr.role_id), '{}') AS role_perms,
         (SELECT json_agg(json_build_object('k', o.permission_key, 'g', o.granted)) FROM user_permission_overrides o
           WHERE o.user_id = $1 AND o.branch_id = b.id) AS overrides
       FROM branches b LEFT JOIN user_branch_roles ubr ON ubr.branch_id = b.id AND ubr.user_id = $1
       WHERE b.id = $2`,
      [userId, branchId],
    )
    const row = r.rows[0]
    if (!row) return { exists: false, status: null, member: false, roleId: null, permissions: new Set() }
    if (isOwner)
      return {
        exists: true,
        status: row.status,
        member: true,
        roleId: row.role_id,
        permissions: new Set(ALL),
      }
    if (!row.role_id)
      return { exists: true, status: row.status, member: false, roleId: null, permissions: new Set() }
    const perms = new Set(row.role_perms.filter((p) => ALL.has(p)))
    for (const o of row.overrides ?? []) {
      if (!ALL.has(o.k)) continue
      if (o.g) perms.add(o.k)
      else perms.delete(o.k)
    }
    for (const p of OWNER_ONLY_PERMISSIONS) perms.delete(p)
    return { exists: true, status: row.status, member: true, roleId: row.role_id, permissions: perms }
  }

  /** Người dùng có quyền key ở chi nhánh nào (dùng gửi thông báo theo quyền). */
  async usersWithPermission(db: Queryable, branchId: string, key: string): Promise<string[]> {
    const r = await db.query<{ id: string }>(
      `SELECT u.id FROM users u WHERE u.status = 'ACTIVE' AND u.deleted_at IS NULL AND (
         u.is_owner OR (
           EXISTS (SELECT 1 FROM user_permission_overrides o WHERE o.user_id = u.id AND o.branch_id = $1 AND o.permission_key = $2 AND o.granted)
           OR (EXISTS (SELECT 1 FROM user_branch_roles ubr JOIN role_permissions rp ON rp.role_id = ubr.role_id
                       WHERE ubr.user_id = u.id AND ubr.branch_id = $1 AND rp.permission_key = $2)
               AND NOT EXISTS (SELECT 1 FROM user_permission_overrides o WHERE o.user_id = u.id AND o.branch_id = $1
                               AND o.permission_key = $2 AND NOT o.granted))))`,
      [branchId, key],
    )
    return r.rows.map((x) => x.id)
  }
}
