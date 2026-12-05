/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-040 — phân quyền sâu theo chi nhánh (cây quyền theo mục lớn, quyền riêng từng chi nhánh, lưu thành vai trò mới),
 * lịch sử thao tác lọc theo chi nhánh / tài khoản / từ khóa (xét quyền từng chi nhánh), thiết bị đăng nhập của tài khoản.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
let admin: string
const A = () => ({ token: admin, branch: T.ids.b1 })
beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
}, 180_000)
afterAll(async () => T?.close())

describe('CR-040 phân quyền theo chi nhánh', () => {
  it('cây quyền có mục lớn, mọi nhóm có tên tiếng Việt, không còn quyền Máy bán', async () => {
    const r = await T.api('GET', '/api/v1/platform/permissions', A())
    expect(r.status).toBe(200)
    const sections = [...new Set(r.body.map((g: any) => g.sectionLabel))]
    // CR-050: thứ tự mục như KiotViet.
    expect(sections.slice(0, 3)).toEqual(['Tổng quan', 'Hàng hóa', 'Mua hàng'])
    expect(r.body.every((g: any) => g.label !== g.group)).toBe(true)
    const keys = r.body.flatMap((g: any) => g.permissions.map((p: any) => p.key))
    expect(keys).not.toContain('platform.device.manage')
    const hd = r.body.find((g: any) => g.group === 'invoice')
    expect(hd.section).toBe('orders')
    expect(hd.permissions.find((p: any) => p.key === 'sales.invoice.view')).toMatchObject({
      column: 'view',
      label: 'Hóa đơn · Xem · Hóa đơn',
    })
  })

  it('quyền riêng từng chi nhánh: CN1 thu ngân + xem lịch sử, CN2 nhân viên kho; lưu thành vai trò mới', async () => {
    const mk = await T.api('POST', '/api/v1/platform/users', {
      ...A(),
      body: {
        username: 'cr040_a',
        password: 'mat-khau-8',
        displayName: 'CR040 A',
        branchRoles: [
          {
            branchId: T.ids.b1,
            roleId: T.ids.roles['Thu ngân'],
            overrides: [
              { key: 'platform.audit.view', granted: true },
              { key: 'sales.invoice.cancel', granted: false },
            ],
          },
          { branchId: T.ids.b2, roleId: T.ids.roles['Nhân viên kho'] },
        ],
      },
    })
    expect(mk.status).toBe(201)
    const tok = await T.token('cr040_a', 'mat-khau-8')
    const me1 = await T.api('GET', '/api/v1/auth/me', { token: tok, branch: T.ids.b1 })
    expect(me1.body.permissions).toContain('platform.audit.view')
    expect(me1.body.permissions).not.toContain('sales.invoice.cancel')
    expect(me1.body.permissions).toContain('sales.invoice.create')
    const me2 = await T.api('GET', '/api/v1/auth/me', { token: tok, branch: T.ids.b2 })
    expect(me2.body.permissions).not.toContain('platform.audit.view')
    expect(me2.body.permissions).toContain('inventory.transfer.create')

    // "Lưu thành vai trò mới" = tạo vai trò từ các ô đang tích rồi gán lại.
    const eff = me1.body.permissions.filter((k: string) => !['platform.txn_time.change'].includes(k))
    const role = await T.api('POST', '/api/v1/platform/roles', {
      ...A(),
      body: { name: 'Thu ngân xem lịch sử', permissions: eff },
    })
    expect(role.status).toBe(201)
    const put = await T.api('PUT', `/api/v1/platform/users/${mk.body.id}/branch-roles`, {
      ...A(),
      body: [
        { branchId: T.ids.b1, roleId: role.body.id },
        { branchId: T.ids.b2, roleId: T.ids.roles['Nhân viên kho'] },
      ],
    })
    expect(put.status).toBe(200)
    const tok2 = await T.token('cr040_a', 'mat-khau-8')
    const me3 = await T.api('GET', '/api/v1/auth/me', { token: tok2, branch: T.ids.b1 })
    expect(new Set(me3.body.permissions)).toEqual(new Set(eff))
    // Lịch sử ghi câu đọc được (tên chi nhánh + vai trò).
    const log = await T.t.pool.query(
      `SELECT after FROM audit_logs WHERE action = 'PERMISSION' AND entity_id = $1 ORDER BY id DESC LIMIT 1`,
      [mk.body.id],
    )
    expect(log.rows[0].after.branchRoles[0].roleName).toBeTruthy()
    expect(log.rows[0].after.branchRoles[0].branchName).toBeTruthy()
  })
})

describe('CR-040 lịch sử thao tác', () => {
  it('lọc theo chi nhánh (xét quyền từng nơi), tài khoản, từ khóa; trả tên chi nhánh + tài khoản', async () => {
    // Tạo khách ở 2 chi nhánh để có lịch sử.
    for (const [b, name] of [
      [T.ids.b1, 'Khách Lịch Sử Một'],
      [T.ids.b2, 'Khách Lịch Sử Hai'],
    ] as const) {
      const r = await T.api('POST', '/api/v1/partners/customers', {
        token: admin,
        branch: b,
        body: { name, phone: b === T.ids.b1 ? '0911000401' : '0911000402' },
      })
      expect(r.status).toBe(201)
    }
    const all = await T.api(
      'GET',
      '/api/v1/platform/audit-logs?branchIds=all&entityType=customer&q=lich su',
      A(),
    )
    expect(all.status).toBe(200)
    expect(all.body.items.length).toBe(2)
    expect(all.body.items[0].branchName).toBeTruthy()
    expect(all.body.items[0].username).toBe('admin')
    const one = await T.api(
      'GET',
      `/api/v1/platform/audit-logs?branchIds=${T.ids.b2}&entityType=customer&q=lich su`,
      A(),
    )
    expect(one.body.items.map((x: any) => x.branchId)).toEqual([T.ids.b2])
    // Mặc định: chi nhánh đang làm.
    const def = await T.api('GET', '/api/v1/platform/audit-logs?entityType=customer&q=lich su', A())
    expect(def.body.items.map((x: any) => x.branchId)).toEqual([T.ids.b1])
    const byUser = await T.api(
      'GET',
      `/api/v1/platform/audit-logs?branchIds=all&userId=${T.ids.cashier}&q=lich su`,
      A(),
    )
    expect(byUser.body.items).toEqual([])

    // cr040_a chỉ có quyền xem lịch sử ở CN1: CN2 bị chặn, "all" tự bỏ CN2.
    const tok = await T.token('cr040_a', 'mat-khau-8')
    const denied = await T.api('GET', `/api/v1/platform/audit-logs?branchIds=${T.ids.b2}`, {
      token: tok,
      branch: T.ids.b1,
    })
    expect(denied.status).toBe(403)
    const mine = await T.api(
      'GET',
      '/api/v1/platform/audit-logs?branchIds=all&entityType=customer&q=lich su',
      {
        token: tok,
        branch: T.ids.b1,
      },
    )
    expect(mine.status).toBe(200)
    expect(mine.body.items.map((x: any) => x.branchId)).toEqual([T.ids.b1])
  })
})

describe('CR-040 thiết bị đăng nhập của tài khoản', () => {
  it('liệt kê nơi đăng nhập, đăng xuất 1 nơi chặn token ngay, đăng xuất tất cả', async () => {
    const t1 = await T.token('thungan')
    const t2 = await T.token('thungan')
    const list = await T.api('GET', `/api/v1/platform/users/${T.ids.cashier}/sessions`, A())
    expect(list.status).toBe(200)
    const active = list.body.items.filter((x: any) => x.active)
    expect(active.length).toBeGreaterThanOrEqual(2)
    expect(active[0].kind).toBe('WEB')
    const ok1 = await T.api('GET', '/api/v1/auth/me', { token: t1, branch: T.ids.b1 })
    expect(ok1.status).toBe(200)
    // Đăng xuất phiên mới nhất (t2), t1 vẫn dùng được.
    const sid = active[0].id
    const rv = await T.api('POST', `/api/v1/platform/users/${T.ids.cashier}/sessions/${sid}/revoke`, A())
    expect(rv.body.revoked).toBe(1)
    const st = [
      (await T.api('GET', '/api/v1/auth/me', { token: t1, branch: T.ids.b1 })).status,
      (await T.api('GET', '/api/v1/auth/me', { token: t2, branch: T.ids.b1 })).status,
    ]
    expect(st.sort()).toEqual([200, 401])
    const all = await T.api('POST', `/api/v1/platform/users/${T.ids.cashier}/sessions/revoke-all`, A())
    expect(all.status).toBe(200)
    expect((await T.api('GET', '/api/v1/auth/me', { token: t1, branch: T.ids.b1 })).status).toBe(401)
    // Thu ngân không có quyền sửa người dùng → không đăng xuất được người khác.
    const tc = await T.token('thungan')
    const no = await T.api('POST', `/api/v1/platform/users/${T.ids.manager}/sessions/revoke-all`, {
      token: tc,
      branch: T.ids.b1,
    })
    expect(no.status).toBe(403)
  })
})
