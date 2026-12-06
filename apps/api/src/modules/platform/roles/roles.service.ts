/** Vai trò = tên + tập quyền (01 A1). Không gán được quyền chỉ của Chủ cửa hàng (QĐ-02). */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError, OWNER_ONLY_PERMISSIONS, isPermissionKey } from '@kiot/contracts'
import { DB_POOL, type DbClient, type DbPool } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import { AuthService } from '../auth/auth.service'
import type { AuthContext } from '../auth/context'
import { newId } from '../common/ids'
import { PermissionService } from '../permissions/permission.service'

export interface RoleDto {
  id: string
  name: string
  isSystem: boolean
  permissions: string[]
  userCount: number
}

export function assertAssignable(keys: readonly string[]): void {
  const bad = keys.filter((k) => !isPermissionKey(k))
  if (bad.length)
    throw new DomainError('VALIDATION_FAILED', `Quyền không tồn tại: ${bad.join(', ')}`, { keys: bad })
  const owner = keys.filter((k) => OWNER_ONLY_PERMISSIONS.includes(k))
  if (owner.length)
    throw new DomainError(
      'VALIDATION_FAILED',
      'Quyền này chỉ dành cho Chủ cửa hàng, không gán cho vai trò khác',
      {
        keys: owner,
      },
    )
}

@Injectable()
export class RolesService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * Rà bảo mật 04/12/2026 — không phải Chủ cửa hàng:
   * - chỉ đưa vào vai trò những quyền chính mình đang có (ở chi nhánh đang làm và mọi chi nhánh vai trò đang được dùng);
   * - vai trò dùng chung toàn chuỗi → chỉ sửa được khi mình có quyền sửa vai trò ở MỌI chi nhánh vai trò đang được dùng.
   */
  private async assertScope(tx: DbClient, a: AuthContext, roleId: string | null, addedKeys: string[]) {
    if (a.isOwner) return
    const used = roleId
      ? (
          await tx.query<{ branch_id: string }>(
            `SELECT DISTINCT branch_id FROM user_branch_roles WHERE role_id = $1`,
            [roleId],
          )
        ).rows.map((x) => x.branch_id)
      : []
    const scopes: { id: string; perms: ReadonlySet<string> }[] = [{ id: a.branchId!, perms: a.permissions }]
    for (const b of used)
      if (b !== a.branchId)
        scopes.push({ id: b, perms: (await this.perms.branchAccess(tx, a.userId, b, false)).permissions })
    if (roleId) {
      const denied = scopes.filter((x) => !x.perms.has('platform.role.update')).map((x) => x.id)
      if (denied.length)
        throw new DomainError(
          'BRANCH_SCOPE_DENIED',
          'Vai trò đang được dùng ở chi nhánh bạn không có quyền sửa vai trò — nhờ Chủ cửa hàng',
          { branchIds: denied },
        )
    }
    const extra = addedKeys.filter((k) => scopes.some((x) => !x.perms.has(k)))
    if (extra.length)
      throw new DomainError(
        'PERMISSION_DENIED',
        'Không thêm vào / bỏ khỏi vai trò quyền mà chính bạn không có — nhờ Chủ cửa hàng',
        { keys: extra },
      )
  }

  async list(): Promise<RoleDto[]> {
    const r = await this.pool.query(
      `SELECT r.id, r.name, r.is_system,
         COALESCE(ARRAY(SELECT permission_key FROM role_permissions WHERE role_id = r.id ORDER BY 1), '{}') AS permissions,
         (SELECT count(DISTINCT user_id)::int FROM user_branch_roles WHERE role_id = r.id) AS user_count
       FROM roles r ORDER BY r.is_system DESC, r.name`,
    )
    return r.rows.map((x) => ({
      id: x.id,
      name: x.name,
      isSystem: x.is_system,
      permissions: (x.permissions as string[]).filter(isPermissionKey), // CR-050: bỏ khóa cũ đã tách
      userCount: x.user_count,
    }))
  }

  async get(id: string): Promise<RoleDto> {
    const r = (await this.list()).find((x) => x.id === id)
    if (!r) throw new DomainError('NOT_FOUND', 'Không tìm thấy vai trò')
    return r
  }

  private async setPerms(tx: DbClient, roleId: string, keys: string[]) {
    await tx.query(
      `DELETE FROM role_permissions WHERE role_id = $1 AND NOT (permission_key = ANY($2::text[]))`,
      [roleId, keys],
    )
    await tx.query(
      `INSERT INTO role_permissions(role_id, permission_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
      [roleId, keys],
    )
  }

  async create(tx: DbClient, a: AuthContext, b: { name: string; permissions: string[] }): Promise<string> {
    const keys = [...new Set(b.permissions)]
    assertAssignable(keys)
    await this.assertScope(tx, a, null, keys)
    const id = newId()
    await tx.query(`INSERT INTO roles(id, name, created_by, updated_by) VALUES ($1,$2,$3,$3)`, [
      id,
      b.name.trim(),
      a.userId,
    ])
    await this.setPerms(tx, id, keys)
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'CREATE',
      entityType: 'role',
      entityId: id,
      entityCode: b.name,
      after: { name: b.name, permissions: keys },
    })
    return id
  }

  /** Đổi quyền của vai trò → đăng xuất mọi người đang dùng vai trò (01 A1). */
  async update(
    tx: DbClient,
    a: AuthContext,
    id: string,
    b: { name?: string; permissions?: string[] },
  ): Promise<void> {
    const before = await this.get(id)
    await this.assertScope(
      tx,
      a,
      id,
      // CR-061: cả quyền THÊM lẫn quyền BỎ đều phải là quyền mình đang có (không hạ quyền của người cao hơn mình).
      b.permissions
        ? [
            ...b.permissions.filter((k) => !before.permissions.includes(k)),
            ...before.permissions.filter((k) => !b.permissions!.includes(k)),
          ]
        : [],
    )
    if (b.name !== undefined)
      await tx.query(`UPDATE roles SET name = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
        id,
        b.name.trim(),
        a.userId,
      ])
    let changed = false
    if (b.permissions) {
      const keys = [...new Set(b.permissions)]
      assertAssignable(keys)
      await this.setPerms(tx, id, keys)
      changed = keys.length !== before.permissions.length || keys.some((k) => !before.permissions.includes(k))
      if (changed) {
        await tx.query(`UPDATE roles SET updated_at = now(), updated_by = $2 WHERE id = $1`, [id, a.userId])
        const users = await tx.query<{ user_id: string }>(
          `SELECT DISTINCT user_id FROM user_branch_roles WHERE role_id = $1`,
          [id],
        )
        for (const u of users.rows) await AuthService.revokeAll(tx, u.user_id)
      }
    }
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'UPDATE',
      entityType: 'role',
      entityId: id,
      entityCode: b.name ?? before.name,
      before: { name: before.name, permissions: before.permissions },
      after: { name: b.name ?? before.name, permissions: b.permissions ?? before.permissions },
    })
  }

  /** Chỉ xóa khi không còn ai dùng; vai trò hệ thống không xóa. */
  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const r = await this.get(id)
    if (r.isSystem) throw new DomainError('ENTITY_IN_USE', 'Không xóa được vai trò mặc định của hệ thống')
    if (r.userCount > 0) throw new DomainError('ENTITY_IN_USE', `Vai trò đang được ${r.userCount} người dùng`)
    await tx.query(`DELETE FROM role_permissions WHERE role_id = $1`, [id])
    await tx.query(`DELETE FROM roles WHERE id = $1`, [id])
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'DELETE',
      entityType: 'role',
      entityId: id,
      entityCode: r.name,
      before: r,
    })
  }
}
