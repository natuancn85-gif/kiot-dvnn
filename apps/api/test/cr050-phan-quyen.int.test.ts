/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-050 — phân quyền chi tiết như KiotViet: chuyển quyền cũ sang quyền mới (không ai mất quyền), và máy chủ chặn
 * từng quyền mới tách ra (che SĐT, sao chép, hoàn thành phiếu nhập, sửa thông tin hóa đơn, xem tồn kho, điểm, lương…).
 */
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
let admin: string
const A = () => ({ token: admin, branch: T.ids.b1 })
const MIGRATION = readFileSync(
  new URL('../../../packages/db-schema/migrations/0028_phan-quyen-chi-tiet.sql', import.meta.url),
  'utf8',
)
const idem = () => ({ 'idempotency-key': randomUUID() })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
}, 180_000)
afterAll(async () => T?.close())

/** Tạo vai trò + tài khoản chỉ có các quyền cho trước ở CN1; trả token. */
async function userWith(name: string, permissions: string[]) {
  const role = await T.api('POST', '/api/v1/platform/roles', {
    ...A(),
    body: { name: `VT ${name}`, permissions },
  })
  expect(role.status).toBe(201)
  const u = await T.api('POST', '/api/v1/platform/users', {
    ...A(),
    body: {
      username: name,
      password: 'mat-khau-8',
      displayName: name,
      branchRoles: [{ branchId: T.ids.b1, roleId: role.body.id }],
    },
  })
  expect(u.status).toBe(201)
  return { token: await T.token(name, 'mat-khau-8'), branch: T.ids.b1, roleId: role.body.id as string }
}

describe('CR-050 chuyển quyền cũ', () => {
  it('vai trò có khóa cũ (quản lý gộp / báo cáo gộp) → có đủ khóa mới; khóa cũ không trả ra API', async () => {
    const role = await T.api('POST', '/api/v1/platform/roles', {
      ...A(),
      body: { name: 'VT cũ', permissions: ['partners.customer.view', 'sales.invoice.create'] },
    })
    const id = role.body.id as string
    await T.t.pool.query(
      `INSERT INTO role_permissions(role_id, permission_key)
       SELECT $1, unnest(ARRAY['marketing.voucher.manage', 'report.debt.view', 'hr.employee.manage', 'hr.employee.view'])`,
      [id],
    )
    await T.t.pool.query(MIGRATION)
    const keys = (
      await T.t.pool.query(`SELECT permission_key AS k FROM role_permissions WHERE role_id = $1`, [id])
    ).rows.map((r) => r.k)
    for (const k of [
      'marketing.voucher.create',
      'marketing.voucher.update',
      'marketing.voucher.delete',
      'marketing.voucher.issue',
      'report.customer.debt',
      'report.supplier.debt',
      'hr.employee.create',
      'hr.employee.salary_edit',
      'hr.employee.salary_view', // ← hr.employee.view
      'partners.customer.phone', // ← partners.customer.view
      'partners.points.view',
      'sales.stock.view', // ← sales.invoice.create
      'sales.invoice.copy',
    ])
      expect(keys).toContain(k)
    expect(keys).not.toContain('sales.invoice.update_info') // vai trò không có quyền sửa hóa đơn
    const list = await T.api('GET', '/api/v1/platform/roles', A())
    const mine = (list.body.items ?? list.body).find((r: any) => r.id === id)
    expect(mine.permissions).not.toContain('marketing.voucher.manage')
    // Lưu lại vai trò như màn hình gửi → không báo "Quyền không tồn tại".
    const save = await T.api('PUT', `/api/v1/platform/roles/${id}`, {
      ...A(),
      body: { name: 'VT cũ', permissions: mine.permissions },
    })
    expect(save.status).toBe(200)
  })

  it('ghi đè riêng: bị bỏ quyền gốc → quyền mới cũng bị bỏ', async () => {
    const u = await T.api('POST', '/api/v1/platform/users', {
      ...A(),
      body: {
        username: 'cr050_ghide',
        password: 'mat-khau-8',
        displayName: 'Ghi đè',
        branchRoles: [{ branchId: T.ids.b1, roleId: T.ids.roles['Thu ngân'] }],
      },
    })
    await T.t.pool.query(
      `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
       VALUES ($1, $2, 'partners.customer.view', false), ($1, $2, 'report.end_of_day.view', true)`,
      [u.body.id, T.ids.b1],
    )
    await T.t.pool.query(MIGRATION)
    const rows = (
      await T.t.pool.query(
        `SELECT permission_key AS k, granted FROM user_permission_overrides WHERE user_id = $1 ORDER BY 1`,
        [u.body.id],
      )
    ).rows
    expect(rows).toContainEqual({ k: 'partners.customer.phone', granted: false })
    expect(rows).toContainEqual({ k: 'report.end_of_day.products', granted: true })
  })
})

describe('CR-050 máy chủ chặn quyền mới', () => {
  it('không có "Xem điện thoại" → SĐT bị che, sửa khách không ghi đè SĐT', async () => {
    const c = await T.api('POST', '/api/v1/partners/customers', {
      ...A(),
      body: { name: 'Khách CR050', phone: '0912345678' },
    })
    expect(c.status).toBe(201)
    const U = await userWith('cr050_sdt', ['partners.customer.view', 'partners.customer.update'])
    const g = await T.api('GET', `/api/v1/partners/customers/${c.body.id}`, U)
    expect(g.body.phone).toBe('*******678')
    const list = await T.api('GET', '/api/v1/partners/customers?q=CR050', U)
    expect(list.body.items[0].phone).toBe('*******678')
    const put = await T.api('PUT', `/api/v1/partners/customers/${c.body.id}`, {
      ...U,
      body: { name: 'Khách CR050 sửa' }, // màn hình không gửi ô SĐT đã che
    })
    expect(put.status).toBe(200)
    const real = await T.api('GET', `/api/v1/partners/customers/${c.body.id}`, A())
    expect(real.body.phone).toBe('0912345678')
    expect(real.body.name).toBe('Khách CR050 sửa')
    // Có quyền thì thấy số thật; không có "Xem điểm" → không xem lịch sử điểm.
    expect((await T.api('GET', `/api/v1/partners/customers/${c.body.id}/points`, U)).status).toBe(403)
  })

  it('tồn kho, sửa thông tin hóa đơn, hoàn thành phiếu nhập, thu khác: mỗi việc một quyền', async () => {
    const U = await userWith('cr050_le', [
      'catalog.product.view',
      'sales.invoice.view',
      'sales.invoice.update',
      'purchasing.receipt.create',
      'purchasing.receipt.view',
    ])
    expect((await T.api('GET', '/api/v1/inventory/stock', U)).body.code).toBe('PERMISSION_DENIED')
    const fakeId = '00000000-0000-4000-8000-000000000001'
    expect(
      (await T.api('PUT', `/api/v1/sales/invoices/${fakeId}/info`, { ...U, body: { note: 'x' } })).body.code,
    ).toBe('PERMISSION_DENIED')
    expect(
      (
        await T.api('POST', `/api/v1/purchasing/purchase-receipts/${fakeId}/complete`, {
          ...U,
          headers: idem(),
        })
      ).body.code,
    ).toBe('PERMISSION_DENIED')
    expect((await T.api('POST', `/api/v1/sales/invoices/${fakeId}/copy`, { ...U, body: {} })).body.code).toBe(
      'PERMISSION_DENIED',
    )
  })

  it('nhân viên: không có "Xem thiết lập lương" → không thấy lương; không có "Sửa thiết lập lương" → giữ lương cũ', async () => {
    const e = await T.api('POST', '/api/v1/hr/employees', {
      ...A(),
      body: { name: 'NV CR050', salary: { basis: 'FIXED', baseRate: '7000000' } },
    })
    expect(e.status).toBe(201)
    const U = await userWith('cr050_nv', ['hr.employee.view', 'hr.employee.update'])
    const g = await T.api('GET', `/api/v1/hr/employees/${e.body.id}`, U)
    expect(g.body.salary.basis).toBeNull()
    const put = await T.api('PUT', `/api/v1/hr/employees/${e.body.id}`, {
      ...U,
      body: { name: 'NV CR050 sửa', salary: { basis: 'FIXED', baseRate: '1' } },
    })
    expect(put.status).toBe(200)
    const real = await T.api('GET', `/api/v1/hr/employees/${e.body.id}`, A())
    expect(real.body.name).toBe('NV CR050 sửa')
    expect(real.body.salary.baseRate).toBe('7000000')
  })
})
