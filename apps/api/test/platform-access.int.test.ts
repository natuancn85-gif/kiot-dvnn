/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PERMISSIONS } from '@kiot/contracts'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
let admin: string
beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
}, 180_000)
afterAll(async () => T?.close())

/** Endpoint không đổi dữ liệu + quyền cần. */
const PROBES: { method: string; path: string; perm: string; body?: unknown }[] = [
  { method: 'GET', path: '/api/v1/platform/users', perm: 'platform.user.view' },
  { method: 'GET', path: '/api/v1/platform/roles', perm: 'platform.role.view' },
  { method: 'GET', path: '/api/v1/platform/permissions', perm: 'platform.role.view' },
  { method: 'GET', path: '/api/v1/platform/branches', perm: 'platform.branch.view' },
  { method: 'GET', path: '/api/v1/platform/warehouses', perm: 'platform.warehouse.view' },
  { method: 'GET', path: '/api/v1/platform/devices', perm: 'platform.user.update' },
  { method: 'GET', path: '/api/v1/platform/audit-logs', perm: 'platform.audit.view' },
  { method: 'PUT', path: '/api/v1/platform/settings', perm: 'platform.settings.update', body: [] },
]

describe('Ma trận quyền: vai trò × hành động × chi nhánh', () => {
  it('mọi tổ hợp trả đúng 2xx / PERMISSION_DENIED / BRANCH_SCOPE_DENIED', async () => {
    // Người làm 2 chi nhánh với 2 vai trò khác nhau (nghiệm thu 1): CN1 = Thu ngân, CN2 = Nhân viên kho.
    const mk = await T.api('POST', '/api/v1/platform/users', {
      token: admin,
      branch: T.ids.b1,
      body: {
        username: 'hai_cn',
        password: 'mat-khau-8',
        displayName: 'Làm 2 chi nhánh',
        branchRoles: [
          { branchId: T.ids.b1, roleId: T.ids.roles['Thu ngân'] },
          {
            branchId: T.ids.b2,
            roleId: T.ids.roles['Nhân viên kho'],
            overrides: [{ key: 'platform.audit.view', granted: true }],
          },
        ],
      },
    })
    expect(mk.status).toBe(201)
    const people = ['admin', 'quanly', 'thungan', 'hai_cn']
    const rolePerms = new Map<string, Set<string>>()
    for (const r of (
      await T.t.pool.query(
        `SELECT role_id, array_agg(permission_key) AS p FROM role_permissions GROUP BY role_id`,
      )
    ).rows)
      rolePerms.set(r.role_id, new Set(r.p))
    let checked = 0
    for (const u of people) {
      const tok = await T.token(u, u === 'hai_cn' ? 'mat-khau-8' : undefined)
      const uid = (await T.t.pool.query(`SELECT id, is_owner FROM users WHERE username = $1`, [u])).rows[0]
      for (const branch of [T.ids.b1, T.ids.b2]) {
        const ubr = (
          await T.t.pool.query(
            `SELECT role_id FROM user_branch_roles WHERE user_id = $1 AND branch_id = $2`,
            [uid.id, branch],
          )
        ).rows[0]
        const ov = (
          await T.t.pool.query(
            `SELECT permission_key, granted FROM user_permission_overrides WHERE user_id = $1 AND branch_id = $2`,
            [uid.id, branch],
          )
        ).rows
        for (const p of PROBES) {
          const r = await T.api(p.method, p.path, { token: tok, branch, body: p.body })
          let expected: number | string
          if (uid.is_owner) expected = 200
          else if (!ubr) expected = 'BRANCH_SCOPE_DENIED'
          else {
            const set = new Set(rolePerms.get(ubr.role_id) ?? [])
            for (const o of ov) {
              if (o.granted) set.add(o.permission_key)
              else set.delete(o.permission_key)
            }
            expected = set.has(p.perm) ? 200 : 'PERMISSION_DENIED'
          }
          if (expected === 200)
            expect(r.status, `${u} ${p.path} @${branch === T.ids.b1 ? 'CN1' : 'CN2'}`).toBe(200)
          else {
            expect(r.status, `${u} ${p.path}`).toBe(403)
            expect(r.body.code, `${u} ${p.path}`).toBe(expected)
          }
          checked++
        }
      }
    }
    expect(checked).toBe(people.length * 2 * PROBES.length)
  })

  it('thu ngân CN1 gọi API theo CN2 → BRANCH_SCOPE_DENIED; thiếu X-Branch-Id → VALIDATION_FAILED', async () => {
    const tok = await T.token('thungan')
    const r = await T.api('GET', '/api/v1/platform/warehouses', { token: tok, branch: T.ids.b2 })
    expect(r.status).toBe(403)
    expect(r.body.code).toBe('BRANCH_SCOPE_DENIED')
    const r2 = await T.api('GET', '/api/v1/platform/warehouses', { token: tok })
    expect(r2.body.code).toBe('VALIDATION_FAILED')
    // Quản lý CN1 cũng không đọc kho CN2 bằng tham số branchId.
    const m = await T.token('quanly')
    const r3 = await T.api('GET', `/api/v1/platform/warehouses?branchId=${T.ids.b2}`, {
      token: m,
      branch: T.ids.b1,
    })
    expect(r3.body.code).toBe('BRANCH_SCOPE_DENIED')
  })

  it('sửa quyền người đang đăng nhập → bị đăng xuất ngay (nghiệm thu 2)', async () => {
    const tok = await T.token('thungan')
    expect((await T.api('GET', '/api/v1/auth/me', { token: tok })).status).toBe(200)
    const r = await T.api('PUT', `/api/v1/platform/users/${T.ids.cashier}/branch-roles`, {
      token: admin,
      branch: T.ids.b1,
      body: [
        {
          branchId: T.ids.b1,
          roleId: T.ids.roles['Thu ngân'],
          overrides: [{ key: 'cost.view', granted: true }],
        },
      ],
    })
    expect(r.status).toBe(200)
    expect(r.body.branchRoles[0].overrides).toEqual([{ key: 'cost.view', granted: true }])
    const after = await T.api('GET', '/api/v1/auth/me', { token: tok })
    expect(after.status).toBe(401)
    const fresh = await T.token('thungan')
    const me = await T.api('GET', '/api/v1/auth/me', { token: fresh, branch: T.ids.b1 })
    expect(me.body.permissions).toContain('cost.view')
    const log = await T.t.pool.query(
      `SELECT after FROM audit_logs WHERE action = 'PERMISSION' AND entity_id = $1`,
      [T.ids.cashier],
    )
    expect(log.rowCount).toBe(1)
  })

  it('sửa quyền của vai trò → mọi người dùng vai trò bị đăng xuất', async () => {
    const tok = await T.token('thungan')
    const role = (
      await T.api('GET', `/api/v1/platform/roles/${T.ids.roles['Thu ngân']}`, {
        token: admin,
        branch: T.ids.b1,
      })
    ).body
    const r = await T.api('PUT', `/api/v1/platform/roles/${role.id}`, {
      token: admin,
      branch: T.ids.b1,
      body: { permissions: [...role.permissions, 'catalog.price_book.view'] },
    })
    expect(r.status).toBe(200)
    expect((await T.api('GET', '/api/v1/auth/me', { token: tok })).status).toBe(401)
  })

  it('quyền chỉ của Chủ cửa hàng không gán được cho vai trò / quyền lẻ (nghiệm thu 7)', async () => {
    const r = await T.api('POST', '/api/v1/platform/roles', {
      token: admin,
      branch: T.ids.b1,
      body: { name: 'Thử', permissions: ['sales.invoice.view', 'platform.txn_time.change'] },
    })
    expect(r.status).toBe(400)
    expect(r.body.code).toBe('VALIDATION_FAILED')
    const r2 = await T.api('PUT', `/api/v1/platform/users/${T.ids.manager}/branch-roles`, {
      token: admin,
      branch: T.ids.b1,
      body: [
        {
          branchId: T.ids.b1,
          roleId: T.ids.roles['Quản lý chi nhánh'],
          overrides: [{ key: 'platform.txn_time.change', granted: true }],
        },
      ],
    })
    expect(r2.body.code).toBe('VALIDATION_FAILED')
    const r3 = await T.api('POST', '/api/v1/platform/roles', {
      token: admin,
      branch: T.ids.b1,
      body: { name: 'Sai', permissions: ['khong.co'] },
    })
    expect(r3.body.code).toBe('VALIDATION_FAILED')
    // Cây quyền đánh dấu quyền chỉ của chủ.
    const tree = await T.api('GET', '/api/v1/platform/permissions', { token: admin, branch: T.ids.b1 })
    const flat = tree.body.flatMap((g: any) => g.permissions)
    expect(flat).toHaveLength(PERMISSIONS.length)
    expect(flat.find((p: any) => p.key === 'platform.txn_time.change').ownerOnly).toBe(true)
  })

  it('quản lý không sửa được Chủ cửa hàng; không phân quyền ở chi nhánh không quản lý', async () => {
    const m = await T.token('quanly')
    const r = await T.api('PUT', `/api/v1/platform/users/${T.ids.admin}`, {
      token: m,
      branch: T.ids.b1,
      body: { displayName: 'X' },
    })
    expect(r.status).toBe(403)
    const u = await T.api('POST', '/api/v1/platform/users', {
      token: m,
      branch: T.ids.b1,
      body: {
        username: 'nv_moi',
        password: 'mat-khau-8',
        displayName: 'NV mới',
        branchRoles: [{ branchId: T.ids.b2, roleId: T.ids.roles['Thu ngân'] }],
      },
    })
    expect(u.body.code).toBe('BRANCH_SCOPE_DENIED')
  })

  it('xóa vai trò đang dùng → ENTITY_IN_USE; vai trò mới không ai dùng → xóa được', async () => {
    const r = await T.api('DELETE', `/api/v1/platform/roles/${T.ids.roles['Thu ngân']}`, {
      token: admin,
      branch: T.ids.b1,
    })
    expect(r.body.code).toBe('ENTITY_IN_USE')
    const c = await T.api('POST', '/api/v1/platform/roles', {
      token: admin,
      branch: T.ids.b1,
      body: { name: 'Kế toán', permissions: ['cashbook.fund.view'] },
    })
    expect(c.status).toBe(201)
    expect(
      (await T.api('DELETE', `/api/v1/platform/roles/${c.body.id}`, { token: admin, branch: T.ids.b1 }))
        .status,
    ).toBe(204)
  })

  it('ngừng hoạt động người dùng → đăng xuất, không đăng nhập lại; sao chép người dùng giữ quyền', async () => {
    const copy = await T.api('POST', `/api/v1/platform/users/${T.ids.cashier}/copy`, {
      token: admin,
      branch: T.ids.b1,
      body: { username: 'thungan2', password: 'mat-khau-8', displayName: 'Thu ngân 2' },
    })
    expect(copy.status).toBe(201)
    expect(copy.body.branchRoles.map((x: any) => x.roleName)).toEqual(['Thu ngân'])
    const tok = await T.token('thungan2', 'mat-khau-8')
    expect(
      (
        await T.api('POST', `/api/v1/platform/users/${copy.body.id}/deactivate`, {
          token: admin,
          branch: T.ids.b1,
        })
      ).status,
    ).toBe(200)
    expect((await T.api('GET', '/api/v1/auth/me', { token: tok })).status).toBe(401)
    expect((await T.login('thungan2', 'mat-khau-8')).status).toBe(401)
    const dup = await T.api('POST', `/api/v1/platform/users/${T.ids.cashier}/copy`, {
      token: admin,
      branch: T.ids.b1,
      body: { username: 'THUNGAN2', password: 'mat-khau-8', displayName: 'Trùng' },
    })
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
  })
})
