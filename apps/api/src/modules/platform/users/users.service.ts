/**
 * Người dùng (01 A1): mỗi chi nhánh đúng 1 vai trò + quyền lẻ; đổi quyền / ngừng / xóa → đăng xuất người đó.
 * Người không phải Chủ cửa hàng chỉ quản lý được người dùng ở chi nhánh mình có quyền, và không đụng tới Chủ cửa hàng.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError, isPermissionKey, type PermissionKey } from '@kiot/contracts'
import { DB_POOL, type DbClient, type DbPool } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import { AuthService } from '../auth/auth.service'
import type { AuthContext } from '../auth/context'
import { hashPassword } from '../auth/password'
import { newId } from '../common/ids'
import { decodeCursor, type Page, pageLimit, toPage } from '../common/pagination'
import { PermissionService } from '../permissions/permission.service'
import { assertAssignable } from '../roles/roles.service'

export interface BranchRoleInput {
  branchId: string
  roleId: string
  overrides?: { key: string; granted: boolean }[]
}
export interface BranchRoleDto {
  branchId: string
  branchName: string
  roleId: string
  roleName: string
  overrides: { key: string; granted: boolean }[]
}
export interface UserDto {
  id: string
  username: string
  displayName: string
  phone: string | null
  email: string | null
  status: string
  isOwner: boolean
  twoFactorEnabled: boolean
  branchRoles: BranchRoleDto[]
}
export interface UserDetailDto extends UserDto {
  accessWindows: { weekday: number; startTime: string; endTime: string }[]
  productGroupIds: string[]
  /** Tab Phân quyền khác: nhân viên có khách mà người này được xem (trống = Tất cả). */
  customerStaffIds: string[]
}

const USER_SELECT = `
  SELECT u.id, u.username, u.display_name, u.phone, u.email, u.status, u.is_owner,
    (u.two_factor_secret IS NOT NULL AND u.two_factor_secret NOT LIKE 'pending:%') AS tfa,
    COALESCE((SELECT json_agg(json_build_object(
        'branchId', ubr.branch_id, 'branchName', b.name, 'roleId', ubr.role_id, 'roleName', r.name,
        'overrides', COALESCE((SELECT json_agg(json_build_object('key', o.permission_key, 'granted', o.granted) ORDER BY o.permission_key)
                      FROM user_permission_overrides o WHERE o.user_id = u.id AND o.branch_id = ubr.branch_id), '[]'::json))
        ORDER BY b.code)
      FROM user_branch_roles ubr JOIN branches b ON b.id = ubr.branch_id JOIN roles r ON r.id = ubr.role_id
      WHERE ubr.user_id = u.id), '[]'::json) AS branch_roles
  FROM users u`

const toDto = (x: Record<string, unknown>): UserDto => ({
  id: x.id as string,
  username: x.username as string,
  displayName: x.display_name as string,
  phone: (x.phone as string) ?? null,
  email: (x.email as string) ?? null,
  status: x.status as string,
  isOwner: x.is_owner as boolean,
  twoFactorEnabled: x.tfa as boolean,
  // CR-050: khóa quyền cũ (đã tách) còn trong CSDL không trả ra, để màn hình lưu lại không bị báo "Quyền không tồn tại".
  branchRoles: (x.branch_roles as BranchRoleDto[]).map((b) => ({
    ...b,
    overrides: b.overrides.filter((o) => isPermissionKey(o.key)),
  })),
})

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /** Chi nhánh người thao tác có quyền `perm` (Chủ cửa hàng: null = tất cả). */
  private async managedBranches(
    db: DbClient | DbPool,
    a: AuthContext,
    perm: PermissionKey,
  ): Promise<Set<string> | null> {
    if (a.isOwner) return null
    const r = await db.query<{ branch_id: string }>(
      `SELECT branch_id FROM user_branch_roles WHERE user_id = $1`,
      [a.userId],
    )
    const out = new Set<string>()
    for (const { branch_id } of r.rows) {
      const acc = await this.perms.branchAccess(db, a.userId, branch_id, false)
      if (acc.permissions.has(perm)) out.add(branch_id)
    }
    return out
  }

  /**
   * Rà bảo mật vòng 2 (05/12/2026): xem chi tiết / nơi đăng nhập của 1 người dùng — như danh sách: chỉ người cùng chi nhánh mà
   * mình có quyền xem người dùng (chính mình luôn xem được). Nơi đăng nhập (IP, máy) của Chủ cửa hàng chỉ Chủ cửa hàng xem.
   */
  async assertCanView(a: AuthContext, userId: string, opts: { sessions?: boolean } = {}): Promise<void> {
    if (a.isOwner || userId === a.userId) return
    const t = (await this.pool.query(`SELECT is_owner, deleted_at FROM users WHERE id = $1`, [userId]))
      .rows[0]
    if (!t || t.deleted_at) throw new DomainError('NOT_FOUND', 'Không tìm thấy người dùng')
    if (t.is_owner && opts.sessions)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ Chủ cửa hàng xem được nơi đăng nhập của Chủ cửa hàng')
    const managed = (await this.managedBranches(this.pool, a, 'platform.user.view'))!
    const tb = await this.pool.query<{ branch_id: string }>(
      `SELECT branch_id FROM user_branch_roles WHERE user_id = $1`,
      [userId],
    )
    if (!tb.rows.some((x) => managed.has(x.branch_id)))
      // Không nói người dùng có tồn tại hay không (không dò được tài khoản chi nhánh khác).
      throw new DomainError('NOT_FOUND', 'Không tìm thấy người dùng')
  }

  private async assertCanEdit(tx: DbClient, a: AuthContext, userId: string, perm: PermissionKey) {
    const t = (await tx.query(`SELECT is_owner, deleted_at FROM users WHERE id = $1`, [userId])).rows[0]
    if (!t || t.deleted_at) throw new DomainError('NOT_FOUND', 'Không tìm thấy người dùng')
    if (a.isOwner) return t
    if (t.is_owner)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ Chủ cửa hàng sửa được tài khoản Chủ cửa hàng')
    if (userId === a.userId && perm === 'platform.user.permission')
      throw new DomainError(
        'PERMISSION_DENIED',
        'Không tự phân quyền cho chính mình — nhờ Chủ cửa hàng hoặc quản lý khác',
      )
    const managed = (await this.managedBranches(tx, a, perm))!
    const tb = await tx.query<{ branch_id: string }>(
      `SELECT branch_id FROM user_branch_roles WHERE user_id = $1`,
      [userId],
    )
    // Rà bảo mật 04/12/2026: phải quản lý MỌI chi nhánh của người bị sửa — quản lý 1 chi nhánh không được đặt lại mật khẩu /
    // đổi quyền của người làm thêm ở chi nhánh khác (rồi đăng nhập bằng tài khoản đó). Người chưa thuộc chi nhánh nào: chỉ Chủ cửa hàng.
    if (!tb.rows.length)
      throw new DomainError('PERMISSION_DENIED', 'Chỉ Chủ cửa hàng sửa người dùng chưa thuộc chi nhánh nào')
    if (!tb.rows.every((x) => managed.has(x.branch_id)))
      throw new DomainError(
        'BRANCH_SCOPE_DENIED',
        'Người dùng này còn làm ở chi nhánh bạn không quản lý — nhờ Chủ cửa hàng sửa',
      )
    // CR-058 (kiểm toán 06/12/2026, U4): không sửa / đặt lại mật khẩu / ngừng / xóa tài khoản có quyền mà mình không có —
    // nếu không, người chỉ có quyền "sửa người dùng" đổi mật khẩu của quản lý rồi đăng nhập bằng tài khoản đó.
    if (userId !== a.userId)
      for (const { branch_id } of tb.rows) {
        const mine =
          branch_id === a.branchId
            ? a.permissions
            : (await this.perms.branchAccess(tx, a.userId, branch_id, false)).permissions
        const theirs = (await this.perms.branchAccess(tx, userId, branch_id, false)).permissions
        const extra = [...theirs].filter((k) => !mine.has(k))
        if (extra.length)
          throw new DomainError(
            'PERMISSION_DENIED',
            'Tài khoản này có quyền mà bạn không có — chỉ Chủ cửa hàng hoặc người có đủ các quyền đó mới sửa được',
            { missing: extra.slice(0, 20) },
          )
      }
    if (userId !== a.userId) await this.assertNotLessRestricted(tx, a, userId)
    return t
  }

  private async ownWindows(db: DbClient, userId: string) {
    const r = await db.query<{ weekday: number; s: string; e: string }>(
      `SELECT weekday, to_char(start_time, 'HH24:MI') AS s, to_char(end_time, 'HH24:MI') AS e
       FROM user_access_windows WHERE user_id = $1`,
      [userId],
    )
    return r.rows
  }

  /** Khung giờ `w` nằm trọn trong 1 khung giờ của `mine`. */
  private static within(
    w: { weekday: number; s: string; e: string },
    mine: { weekday: number; s: string; e: string }[],
  ): boolean {
    return mine.some((m) => m.weekday === w.weekday && m.s <= w.s && w.e <= m.e)
  }

  /**
   * CR-061: "cao hơn mình" xét cả GIỚI HẠN — người đang bị giới hạn nhóm hàng / khung giờ truy cập không sửa (đặt lại mật khẩu,
   * đổi quyền…) được tài khoản ít bị giới hạn hơn mình (nếu không: đổi mật khẩu của người đó rồi đăng nhập để thoát giới hạn).
   */
  private async assertNotLessRestricted(tx: DbClient, a: AuthContext, userId: string): Promise<void> {
    const deny = (what: string) =>
      new DomainError(
        'PERMISSION_DENIED',
        `Tài khoản này ít bị giới hạn hơn bạn (${what}) — chỉ Chủ cửa hàng hoặc người không bị giới hạn mới sửa được`,
      )
    const groups = await this.ownGroupTree(tx, a.userId)
    if (groups.length) {
      const theirs = await tx.query<{ category_id: string }>(
        `SELECT category_id FROM user_product_group_scopes WHERE user_id = $1`,
        [userId],
      )
      if (!theirs.rows.length || theirs.rows.some((x) => !groups.includes(x.category_id)))
        throw deny('nhóm hàng được xem')
    }
    const windows = await this.ownWindows(tx, a.userId)
    if (windows.length) {
      const theirs = await this.ownWindows(tx, userId)
      if (!theirs.length || theirs.some((w) => !UsersService.within(w, windows)))
        throw deny('khung giờ truy cập')
    }
  }

  async list(
    a: AuthContext,
    q: { q?: string; branchId?: string; roleId?: string; status?: string; cursor?: string; limit?: string },
  ): Promise<Page<UserDto>> {
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ u: string; id: string }>(q.cursor)
    // Không phải Chủ cửa hàng: chỉ thấy người dùng ở chi nhánh đang làm việc.
    const scopeBranch = a.isOwner ? (q.branchId ?? null) : a.branchId!
    const r = await this.pool.query(
      `${USER_SELECT}
       WHERE u.deleted_at IS NULL
         AND ($1::text IS NULL OR u.username ILIKE '%' || $1 || '%' OR u.display_name ILIKE '%' || $1 || '%'
              OR u.phone ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%')
         AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM user_branch_roles x WHERE x.user_id = u.id AND x.branch_id = $2))
         AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM user_branch_roles x WHERE x.user_id = u.id AND x.role_id = $3))
         AND ($4::text IS NULL OR u.status = $4)
         AND ($5::text IS NULL OR (lower(u.username), u.id) > ($5, $6::uuid))
       ORDER BY lower(u.username), u.id LIMIT $7`,
      [
        q.q || null,
        scopeBranch,
        q.roleId ?? null,
        q.status ?? null,
        cur?.u ?? null,
        cur?.id ?? null,
        limit + 1,
      ],
    )
    return toPage(r.rows, limit, toDto, (x) => ({ u: String(x.username).toLowerCase(), id: x.id }))
  }

  async get(id: string): Promise<UserDetailDto> {
    const r = await this.pool.query(`${USER_SELECT} WHERE u.id = $1 AND u.deleted_at IS NULL`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy người dùng')
    const w = await this.pool.query(
      `SELECT weekday, to_char(start_time, 'HH24:MI') AS s, to_char(end_time, 'HH24:MI') AS e
       FROM user_access_windows WHERE user_id = $1 ORDER BY weekday, start_time`,
      [id],
    )
    const g = await this.pool.query<{ category_id: string }>(
      `SELECT category_id FROM user_product_group_scopes WHERE user_id = $1 ORDER BY category_id`,
      [id],
    )
    const cs = await this.pool.query<{ t: string }>(
      `SELECT target_user_id AS t FROM user_customer_staff_scopes WHERE user_id = $1 ORDER BY target_user_id`,
      [id],
    )
    return {
      ...toDto(r.rows[0]),
      accessWindows: w.rows.map((x) => ({ weekday: x.weekday, startTime: x.s, endTime: x.e })),
      productGroupIds: g.rows.map((x) => x.category_id),
      customerStaffIds: cs.rows.map((x) => x.t),
    }
  }

  async create(
    tx: DbClient,
    a: AuthContext,
    b: {
      username: string
      password: string
      displayName: string
      phone?: string
      email?: string
      branchRoles: BranchRoleInput[]
    },
  ): Promise<string> {
    if (!b.branchRoles.length)
      throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 chi nhánh làm việc và vai trò')
    const id = newId()
    await tx.query(
      `INSERT INTO users(id, username, password_hash, display_name, phone, email, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`,
      [
        id,
        b.username.trim(),
        await hashPassword(b.password),
        b.displayName.trim(),
        b.phone ?? null,
        b.email ?? null,
        a.userId,
      ],
    )
    await this.writeBranchRoles(tx, a, id, b.branchRoles, true)
    // CR-059: người bị giới hạn nhóm hàng tạo tài khoản mới → tài khoản mới mang đúng giới hạn đó (không tự mở rộng).
    await tx.query(
      `INSERT INTO user_product_group_scopes(user_id, category_id)
       SELECT $1, category_id FROM user_product_group_scopes WHERE user_id = $2 AND NOT $3::bool`,
      [id, a.userId, a.isOwner],
    )
    // CR-061: tương tự với khung giờ truy cập của người tạo.
    await tx.query(
      `INSERT INTO user_access_windows(id, user_id, weekday, start_time, end_time)
       SELECT gen_random_uuid(), $1, weekday, start_time, end_time FROM user_access_windows
       WHERE user_id = $2 AND NOT $3::bool`,
      [id, a.userId, a.isOwner],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'CREATE',
      entityType: 'user',
      entityId: id,
      entityCode: b.username,
      after: {
        username: b.username,
        displayName: b.displayName,
        phone: b.phone,
        email: b.email,
        branchRoles: b.branchRoles,
      },
    })
    return id
  }

  async update(
    tx: DbClient,
    a: AuthContext,
    id: string,
    b: { displayName?: string; phone?: string | null; email?: string | null; password?: string },
  ): Promise<void> {
    // Rà bảo mật vòng 2: đổi mật khẩu của CHÍNH mình phải qua "Đổi mật khẩu" (nhập mật khẩu cũ) — ai mượn được máy đang
    // đăng nhập không chiếm được tài khoản.
    if (b.password && id === a.userId)
      throw new DomainError(
        'PERMISSION_DENIED',
        'Đổi mật khẩu của chính mình ở Tài khoản → Đổi mật khẩu (cần nhập mật khẩu cũ)',
      )
    await this.assertCanEdit(tx, a, id, 'platform.user.update')
    const before = await this.get(id)
    await tx.query(
      `UPDATE users SET display_name = COALESCE($2, display_name),
         phone = CASE WHEN $3::bool THEN $4 ELSE phone END, email = CASE WHEN $5::bool THEN $6 ELSE email END,
         password_hash = COALESCE($7, password_hash), updated_by = $8, updated_at = now() WHERE id = $1`,
      [
        id,
        b.displayName?.trim() ?? null,
        b.phone !== undefined,
        b.phone ?? null,
        b.email !== undefined,
        b.email ?? null,
        b.password ? await hashPassword(b.password) : null,
        a.userId,
      ],
    )
    if (b.password && id !== a.userId) await AuthService.revokeAll(tx, id)
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'UPDATE',
      entityType: 'user',
      entityId: id,
      entityCode: before.username,
      before: { displayName: before.displayName, phone: before.phone, email: before.email },
      after: { displayName: b.displayName, phone: b.phone, email: b.email, passwordChanged: !!b.password },
    })
  }

  /**
   * Ghi vai trò theo chi nhánh. Chủ cửa hàng: thay toàn bộ. Người khác: chỉ thêm/sửa/bỏ được chi nhánh mình có
   * quyền `platform.user.permission`; dòng của chi nhánh khác giữ nguyên.
   */
  private async writeBranchRoles(
    tx: DbClient,
    a: AuthContext,
    userId: string,
    items: BranchRoleInput[],
    isNew: boolean,
  ) {
    const seen = new Set<string>()
    for (const it of items) {
      if (seen.has(it.branchId)) throw new DomainError('VALIDATION_FAILED', 'Mỗi chi nhánh chỉ 1 vai trò')
      seen.add(it.branchId)
      assertAssignable((it.overrides ?? []).map((o) => o.key))
    }
    const managed = await this.managedBranches(tx, a, 'platform.user.permission')
    const outside = items.filter((it) => managed && !managed.has(it.branchId))
    if (outside.length)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không có quyền phân quyền ở chi nhánh này', {
        branchIds: outside.map((x) => x.branchId),
      })
    // Rà bảo mật 04/12/2026: không phải Chủ cửa hàng → chỉ cấp được quyền mình đang có ở chi nhánh đó (vai trò lẫn quyền lẻ).
    if (managed) await this.assertGrantable(tx, a, items)
    if (!isNew) {
      const keep = managed ? [...managed] : null
      // Bỏ dòng của chi nhánh được quản lý mà không còn trong danh sách.
      await tx.query(
        `DELETE FROM user_permission_overrides WHERE user_id = $1 AND ($2::uuid[] IS NULL OR branch_id = ANY($2))`,
        [userId, keep],
      )
      await tx.query(
        `DELETE FROM user_branch_roles WHERE user_id = $1 AND ($2::uuid[] IS NULL OR branch_id = ANY($2))
           AND NOT (branch_id = ANY($3::uuid[]))`,
        [userId, keep, items.map((i) => i.branchId)],
      )
    }
    for (const it of items) {
      await tx.query(
        `INSERT INTO user_branch_roles(user_id, branch_id, role_id) VALUES ($1,$2,$3)
         ON CONFLICT (user_id, branch_id) DO UPDATE SET role_id = EXCLUDED.role_id
         WHERE user_branch_roles.role_id IS DISTINCT FROM EXCLUDED.role_id`,
        [userId, it.branchId, it.roleId],
      )
      for (const o of it.overrides ?? [])
        await tx.query(
          `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted) VALUES ($1,$2,$3,$4)`,
          [userId, it.branchId, o.key, o.granted],
        )
    }
  }

  private async assertGrantable(tx: DbClient, a: AuthContext, items: BranchRoleInput[]) {
    for (const it of items) {
      const mine = (await this.perms.branchAccess(tx, a.userId, it.branchId, false)).permissions
      const rolePerms = (
        await tx.query<{ k: string }>(`SELECT permission_key AS k FROM role_permissions WHERE role_id = $1`, [
          it.roleId,
        ])
      ).rows.map((x) => x.k)
      const extra = [...rolePerms, ...(it.overrides ?? []).filter((o) => o.granted).map((o) => o.key)].filter(
        (k) => isPermissionKey(k) && !mine.has(k),
      )
      if (extra.length)
        throw new DomainError(
          'PERMISSION_DENIED',
          'Không cấp được quyền mà chính bạn không có ở chi nhánh này — nhờ Chủ cửa hàng',
          { branchId: it.branchId, keys: [...new Set(extra)] },
        )
    }
  }

  async setBranchRoles(tx: DbClient, a: AuthContext, id: string, items: BranchRoleInput[]): Promise<void> {
    const t = await this.assertCanEdit(tx, a, id, 'platform.user.permission')
    if (t.is_owner)
      throw new DomainError('VALIDATION_FAILED', 'Chủ cửa hàng có mọi quyền ở mọi chi nhánh, không cần gán')
    const before = await this.get(id)
    await this.writeBranchRoles(tx, a, id, items, false)
    const left = await tx.query(`SELECT 1 FROM user_branch_roles WHERE user_id = $1 LIMIT 1`, [id])
    if (!left.rowCount)
      throw new DomainError('VALIDATION_FAILED', 'Người dùng phải làm việc ở ít nhất 1 chi nhánh')
    const n = await AuthService.revokeAll(tx, id)
    // CR-040: ghi cả tên chi nhánh / vai trò để Lịch sử thao tác viết thành câu.
    const named = await tx.query<{ branch_id: string; branch_name: string; role_name: string }>(
      `SELECT ubr.branch_id, b.name AS branch_name, r.name AS role_name FROM user_branch_roles ubr
       JOIN branches b ON b.id = ubr.branch_id JOIN roles r ON r.id = ubr.role_id WHERE ubr.user_id = $1`,
      [id],
    )
    const nm = new Map(named.rows.map((x) => [x.branch_id, x]))
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'PERMISSION',
      entityType: 'user',
      entityId: id,
      entityCode: before.username,
      before: before.branchRoles,
      after: {
        branchRoles: items.map((x) => ({
          ...x,
          branchName: nm.get(x.branchId)?.branch_name ?? null,
          roleName: nm.get(x.branchId)?.role_name ?? null,
        })),
        sessionsRevoked: n,
      },
    })
  }

  async setAccessWindows(
    tx: DbClient,
    a: AuthContext,
    id: string,
    windows: { weekday: number; startTime: string; endTime: string }[],
  ): Promise<void> {
    await this.assertCanEdit(tx, a, id, 'platform.user.permission')
    const before = (await this.get(id)).accessWindows
    // CR-061: người đang có khung giờ truy cập chỉ đặt được khung giờ nằm trong khung giờ của mình, không bỏ trống.
    const mine = a.isOwner ? [] : await this.ownWindows(tx, a.userId)
    if (
      mine.length &&
      (!windows.length ||
        windows.some(
          (w) =>
            !UsersService.within(
              { weekday: w.weekday, s: w.startTime.slice(0, 5), e: w.endTime.slice(0, 5) },
              mine,
            ),
        ))
    )
      throw new DomainError(
        'PERMISSION_DENIED',
        'Bạn đang bị giới hạn khung giờ truy cập — chỉ đặt được khung giờ nằm trong khung giờ của mình',
      )
    await tx.query(`DELETE FROM user_access_windows WHERE user_id = $1`, [id])
    for (const w of windows)
      await tx.query(
        `INSERT INTO user_access_windows(id, user_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)`,
        [newId(), id, w.weekday, w.startTime, w.endTime],
      )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'PERMISSION',
      entityType: 'user_access_window',
      entityId: id,
      before,
      after: windows,
    })
  }

  /** Nhóm hàng người dùng được gán (gồm nhóm con); trống = không giới hạn. */
  private async ownGroupTree(db: DbClient, userId: string): Promise<string[]> {
    const r = await db.query<{ id: string }>(
      `WITH RECURSIVE t AS (
         SELECT category_id AS id FROM user_product_group_scopes WHERE user_id = $1
         UNION SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id)
       SELECT id FROM t`,
      [userId],
    )
    return r.rows.map((x) => x.id)
  }

  async setProductGroups(tx: DbClient, a: AuthContext, id: string, categoryIds: string[]): Promise<void> {
    await this.assertCanEdit(tx, a, id, 'platform.user.permission')
    const before = (await this.get(id)).productGroupIds
    // CR-059: người đang bị giới hạn nhóm hàng chỉ gán được nhóm nằm trong phạm vi của mình, không bỏ trống (= tất cả).
    const mine = a.isOwner ? [] : await this.ownGroupTree(tx, a.userId)
    if (mine.length && (!categoryIds.length || categoryIds.some((c) => !mine.includes(c))))
      throw new DomainError(
        'PERMISSION_DENIED',
        'Bạn đang bị giới hạn nhóm hàng — chỉ gán được các nhóm hàng trong phạm vi của mình',
      )
    await tx.query(`DELETE FROM user_product_group_scopes WHERE user_id = $1`, [id])
    if (categoryIds.length)
      await tx.query(
        `INSERT INTO user_product_group_scopes(user_id, category_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
        [id, categoryIds],
      )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'PERMISSION',
      entityType: 'user_product_group',
      entityId: id,
      before,
      after: categoryIds,
    })
  }

  async setCustomerStaff(tx: DbClient, a: AuthContext, id: string, userIds: string[]): Promise<void> {
    await this.assertCanEdit(tx, a, id, 'platform.user.permission')
    const before = (await this.get(id)).customerStaffIds
    const ids = [...new Set(userIds)].filter((x) => x !== id)
    if (ids.length) {
      const ok = await tx.query(
        `SELECT count(*)::int AS n FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [ids],
      )
      if (ok.rows[0].n !== ids.length)
        throw new DomainError('VALIDATION_FAILED', 'Có nhân viên không tồn tại')
    }
    await tx.query(`DELETE FROM user_customer_staff_scopes WHERE user_id = $1`, [id])
    if (ids.length)
      await tx.query(
        `INSERT INTO user_customer_staff_scopes(user_id, target_user_id) SELECT $1, unnest($2::uuid[])`,
        [id, ids],
      )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'PERMISSION',
      entityType: 'user_customer_staff',
      entityId: id,
      before,
      after: ids,
    })
  }

  async copy(
    tx: DbClient,
    a: AuthContext,
    srcId: string,
    b: { username: string; password: string; displayName: string },
  ): Promise<string> {
    await this.assertCanView(a, srcId)
    const src = await this.get(srcId)
    if (src.isOwner) throw new DomainError('VALIDATION_FAILED', 'Không sao chép tài khoản Chủ cửa hàng')
    const id = await this.create(tx, a, {
      ...b,
      branchRoles: src.branchRoles.map((x) => ({
        branchId: x.branchId,
        roleId: x.roleId,
        overrides: x.overrides,
      })),
    })
    // Người tạo có khung giờ truy cập: `create` đã gán khung giờ của người tạo — không chép khung giờ (rộng hơn) của mẫu.
    const limited = !a.isOwner && (await this.ownWindows(tx, a.userId)).length > 0
    for (const w of limited ? [] : src.accessWindows)
      await tx.query(
        `INSERT INTO user_access_windows(id, user_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)`,
        [newId(), id, w.weekday, w.startTime, w.endTime],
      )
    // Người tạo bị giới hạn nhóm hàng: `create` đã gán giới hạn của người tạo — không chép phạm vi (rộng hơn) của tài khoản mẫu.
    if (src.productGroupIds.length && (a.isOwner || !(await this.ownGroupTree(tx, a.userId)).length))
      await tx.query(
        `INSERT INTO user_product_group_scopes(user_id, category_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING`,
        [id, src.productGroupIds],
      )
    // Người tạo đang bị giới hạn "khách của nhân viên nào": tài khoản mới mang giới hạn của người tạo, không chép của mẫu.
    const mine = a.isOwner
      ? []
      : (
          await tx.query<{ t: string }>(
            `SELECT target_user_id AS t FROM user_customer_staff_scopes WHERE user_id = $1`,
            [a.userId],
          )
        ).rows.map((x) => x.t)
    const staff = mine.length ? [a.userId, ...mine] : src.customerStaffIds
    if (staff.length)
      await tx.query(
        `INSERT INTO user_customer_staff_scopes(user_id, target_user_id)
         SELECT $1, x FROM unnest($2::uuid[]) x WHERE x <> $1 ON CONFLICT DO NOTHING`,
        [id, staff],
      )
    return id
  }

  async setStatus(tx: DbClient, a: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<void> {
    const t = await this.assertCanEdit(tx, a, id, 'platform.user.update')
    if (t.is_owner && status === 'INACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Không thể khóa Chủ cửa hàng')
    if (id === a.userId && status === 'INACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Không tự khóa tài khoản của mình')
    await tx.query(`UPDATE users SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
      id,
      status,
      a.userId,
    ])
    if (status === 'INACTIVE') await AuthService.revokeAll(tx, id)
    await this.audit.write(tx, a, {
      module: 'platform',
      action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'user',
      entityId: id,
    })
  }

  /** Xóa = ẩn (giữ lịch sử giao dịch). */
  async remove(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const t = await this.assertCanEdit(tx, a, id, 'platform.user.delete')
    if (t.is_owner) throw new DomainError('VALIDATION_FAILED', 'Không thể xóa Chủ cửa hàng')
    if (id === a.userId) throw new DomainError('VALIDATION_FAILED', 'Không tự xóa tài khoản của mình')
    await tx.query(
      `UPDATE users SET deleted_at = now(), status = 'INACTIVE', updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, a.userId],
    )
    await AuthService.revokeAll(tx, id)
    await this.audit.write(tx, a, { module: 'platform', action: 'DELETE', entityType: 'user', entityId: id })
  }

  /**
   * CR-040 — quản lý theo tài khoản (thay màn hình Máy bán hàng): các nơi tài khoản đang / đã đăng nhập
   * (trang quản lý hoặc màn hình bán), 30 ngày gần nhất, phiên đang mở lên đầu.
   */
  async sessions(a: AuthContext, userId: string): Promise<UserSessionDto[]> {
    await this.assertCanView(a, userId, { sessions: true })
    await this.get(userId)
    const r = await this.pool.query(
      `SELECT s.id, s.created_at, COALESCE(s.last_used_at, s.created_at) AS last_used_at, s.expires_at, s.revoked_at,
              s.ip, s.user_agent, d.code AS device_code, d.name AS device_name, b.name AS branch_name
       FROM sessions s LEFT JOIN devices d ON d.id = s.device_id LEFT JOIN branches b ON b.id = d.branch_id
       WHERE s.user_id = $1 AND (s.revoked_at IS NULL OR s.revoked_at > now() - interval '30 days')
         AND s.created_at > now() - interval '90 days'
       ORDER BY (s.revoked_at IS NULL AND s.expires_at > now()) DESC, COALESCE(s.last_used_at, s.created_at) DESC
       LIMIT 100`,
      [userId],
    )
    return r.rows.map((x): UserSessionDto => ({
      id: x.id,
      kind: x.device_code ? 'POS' : 'WEB',
      createdAt: (x.created_at as Date).toISOString(),
      lastUsedAt: (x.last_used_at as Date).toISOString(),
      active: !x.revoked_at && (x.expires_at as Date) > new Date(),
      current: x.id === a.sessionId,
      ip: x.ip ?? null,
      userAgent: x.user_agent ?? null,
      deviceName: x.device_name ?? null,
      branchName: x.branch_name ?? null,
    }))
  }

  /** Đăng xuất 1 phiên (sessionId) hoặc mọi phiên (null) của tài khoản — có ghi lịch sử thao tác. */
  async revokeSessions(
    tx: DbClient,
    a: AuthContext,
    userId: string,
    sessionId: string | null,
  ): Promise<number> {
    if (userId !== a.userId) await this.assertCanEdit(tx, a, userId, 'platform.user.update')
    const r = await tx.query(
      `UPDATE sessions SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR id = $2)`,
      [userId, sessionId],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'LOGOUT',
      entityType: 'user_session',
      entityId: userId,
      after: { sessions: r.rowCount ?? 0, all: sessionId === null },
    })
    return r.rowCount ?? 0
  }
}

export interface UserSessionDto {
  id: string
  /** POS = màn hình bán hàng, WEB = trang quản lý. */
  kind: 'POS' | 'WEB'
  createdAt: string
  lastUsedAt: string
  active: boolean
  /** Phiên của chính người đang xem. */
  current: boolean
  ip: string | null
  userAgent: string | null
  deviceName: string | null
  branchName: string | null
}
