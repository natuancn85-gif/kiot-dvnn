/**
 * Quyền hiệu lực của 1 người ở 1 chi nhánh = quyền vai trò ∪ quyền lẻ được thêm − quyền lẻ bị bỏ
 * − quyền chỉ của Chủ cửa hàng. Chủ cửa hàng: mọi quyền, mọi chi nhánh (01 A1).
 */
import { Injectable } from '@nestjs/common'
import { DomainError, OWNER_ONLY_PERMISSIONS, PERMISSIONS } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'
import type { AuthContext } from '../auth/context'
import { isUuid } from '../common/ids'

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

  /**
   * CR-040: phạm vi chi nhánh của 1 danh sách theo quyền `key` ở TỪNG chi nhánh (như Vòng 7 / CR-027).
   * `raw` trống → chi nhánh đang làm; `all` → mọi chi nhánh có quyền (bỏ qua chỗ không có); danh sách id → chỗ nào
   * không có quyền thì báo lỗi.
   */
  async branchesWith(db: Queryable, a: AuthContext, key: string, raw?: string): Promise<string[]> {
    let ids: string[]
    if (!raw) ids = a.branchId ? [a.branchId] : []
    else if (raw === 'all') {
      const r = await db.query<{ id: string }>(
        a.isOwner
          ? `SELECT id FROM branches ORDER BY code, id`
          : `SELECT b.id FROM branches b JOIN user_branch_roles u ON u.branch_id = b.id AND u.user_id = $1 ORDER BY b.code, b.id`,
        a.isOwner ? [] : [a.userId],
      )
      ids = r.rows.map((x) => x.id)
    } else {
      ids = [...new Set(raw.split(','))]
      if (!ids.every(isUuid)) throw new DomainError('VALIDATION_FAILED', 'branchIds không hợp lệ')
    }
    if (a.isOwner) return ids
    const out: string[] = []
    for (const id of ids) {
      const acc =
        id === a.branchId
          ? { member: true, permissions: a.permissions as Set<string> }
          : await this.branchAccess(db, a.userId, id, false)
      if (!acc.member || !acc.permissions.has(key)) {
        if (raw === 'all') continue
        if (!acc.member) throw new DomainError('BRANCH_SCOPE_DENIED', 'Không thuộc chi nhánh này')
        throw new DomainError('PERMISSION_DENIED', 'Không có quyền ở chi nhánh này')
      }
      out.push(id)
    }
    return out
  }

  /**
   * CR-048: danh mục dùng chung có "phạm vi chi nhánh" (khuyến mại, voucher, bảng hoa hồng, bảng giá…): người không phải
   * Chủ cửa hàng chỉ tạo / sửa / xóa được khi có quyền `key` ở MỌI chi nhánh trong phạm vi. Mỗi phần tử của `scopes` là
   * 1 phạm vi (vd. trước và sau khi sửa); `null` = toàn chuỗi → cần quyền ở mọi chi nhánh của chuỗi.
   */
  async assertBranchScope(
    db: Queryable,
    a: AuthContext,
    key: string,
    ...scopes: (readonly string[] | null)[]
  ): Promise<void> {
    if (a.isOwner) return
    let ids: string[] = []
    if (scopes.some((s) => !s || !s.length))
      ids = (await db.query<{ id: string }>(`SELECT id FROM branches`)).rows.map((x) => x.id)
    for (const s of scopes) if (s) ids.push(...s)
    const denied: string[] = []
    for (const id of new Set(ids)) {
      const perms =
        id === a.branchId ? a.permissions : (await this.branchAccess(db, a.userId, id, false)).permissions
      if (!perms.has(key)) denied.push(id)
    }
    if (denied.length)
      throw new DomainError(
        'BRANCH_SCOPE_DENIED',
        scopes.some((s) => !s || !s.length)
          ? 'Áp dụng toàn chuỗi cần quyền ở mọi chi nhánh — nhờ Chủ cửa hàng'
          : 'Có chi nhánh bạn không được phân quyền — chỉ chọn chi nhánh của mình hoặc nhờ Chủ cửa hàng',
        { branchIds: denied },
      )
  }
}
