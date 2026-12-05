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

describe('CR-050 bước 4 — Phân quyền khác', () => {
  const cmd = (method: string, path: string, c: { token: string; branch: string }, body: unknown) =>
    T.api(method, path, { ...c, body, headers: idem() })
  let cat: string
  let prod: string
  let inv: string

  beforeAll(async () => {
    cat = (await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm CR050' } })).body
      .id
    const wh = (
      await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1])
    ).rows[0].id
    const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC CR050' } }))
      .body.id
    const p = await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name: 'Hàng CR050', code: 'CR050SP', categoryId: cat, unitName: 'Cái', basePrice: '10000' },
    })
    expect(p.status, JSON.stringify(p.body)).toBe(201)
    prod = p.body.id
    const rc = await cmd('POST', '/api/v1/purchasing/purchase-receipts', A(), {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: prod, qty: '50', unitPrice: '6000' }],
    })
    expect(rc.status, JSON.stringify(rc.body)).toBe(201)
    const i = await cmd('POST', '/api/v1/sales/invoices', A(), {
      lines: [{ productId: prod, qty: '1' }],
      payments: [{ method: 'CASH', amount: '10000' }],
    })
    expect(i.status, JSON.stringify(i.body)).toBe(201)
    inv = i.body.id ?? i.body.docId
  })

  it('không có "giao dịch của nhân viên khác" → không sửa / hủy hóa đơn của người khác, cuối ngày chỉ số của mình', async () => {
    const U = await userWith('cr050_ns', [
      'sales.invoice.view',
      'sales.invoice.update',
      'sales.invoice.update_info',
      'sales.invoice.cancel',
      'report.end_of_day.summary',
    ])
    const info = await T.api('PUT', `/api/v1/sales/invoices/${inv}/info`, { ...U, body: { note: 'x' } })
    expect(info.body.code).toBe('PERMISSION_DENIED')
    const cancel = await cmd('POST', `/api/v1/sales/invoices/${inv}/cancel`, U, { reason: 'thử' })
    expect(cancel.body.code).toBe('PERMISSION_DENIED')
    const eod = await T.api('GET', '/api/v1/reports/end-of-day', U)
    expect(eod.status).toBe(200)
    expect(eod.body.onlyMine).toBe(true)
    // Cấp quyền → sửa thông tin được.
    await T.api('PUT', `/api/v1/platform/roles/${U.roleId}`, {
      ...A(),
      body: {
        name: 'VT cr050_ns',
        permissions: [
          'sales.invoice.view',
          'sales.invoice.update',
          'sales.invoice.update_info',
          'report.end_of_day.summary',
          'sales.other_staff.view',
        ],
      },
    })
    const U2 = { ...U, token: await T.token('cr050_ns', 'mat-khau-8') }
    const ok = await T.api('PUT', `/api/v1/sales/invoices/${inv}/info`, { ...U2, body: { note: 'được sửa' } })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect((await T.api('GET', '/api/v1/reports/end-of-day', U2)).body.onlyMine).toBeFalsy()
  })

  it('khách theo người phụ trách: chỉ thấy khách nhân viên được chọn', async () => {
    const c = await T.api('POST', '/api/v1/partners/customers', {
      ...A(),
      body: { name: 'Khách phụ trách CR050', ownerUserId: T.ids.admin },
    })
    expect(c.status, JSON.stringify(c.body)).toBe(201)
    await T.api('PUT', '/api/v1/platform/settings', {
      ...A(),
      body: [{ scope: 'SYSTEM', key: 'owner_manager_mode', value: true }],
    })
    try {
      const U = await userWith('cr050_kh', ['partners.customer.view', 'partners.customer.other_staff'])
      const uid = (await T.t.pool.query(`SELECT id FROM users WHERE username = 'cr050_kh'`)).rows[0].id
      const seen = async () =>
        (await T.api('GET', '/api/v1/partners/customers?q=phu trach CR050', U)).body.items.length
      expect(await seen()).toBe(1) // có quyền, không chọn ai = Tất cả
      const put = await T.api('PUT', `/api/v1/platform/users/${uid}/customer-staff`, {
        ...A(),
        body: { userIds: [T.ids.manager] },
      })
      expect(put.status, JSON.stringify(put.body)).toBe(200)
      expect(put.body.customerStaffIds).toEqual([T.ids.manager])
      expect(await seen()).toBe(0)
      expect((await T.api('GET', `/api/v1/partners/customers/${c.body.id}`, U)).body.code).toBe(
        'PERMISSION_DENIED',
      )
      await T.api('PUT', `/api/v1/platform/users/${uid}/customer-staff`, {
        ...A(),
        body: { userIds: [T.ids.admin] },
      })
      expect(await seen()).toBe(1)
      // Không có quyền → chỉ khách của mình.
      const V = await userWith('cr050_kh2', ['partners.customer.view'])
      expect((await T.api('GET', '/api/v1/partners/customers?q=phu trach CR050', V)).body.items.length).toBe(
        0,
      )
    } finally {
      await T.api('PUT', '/api/v1/platform/settings', {
        ...A(),
        body: [{ scope: 'SYSTEM', key: 'owner_manager_mode', value: false }],
      })
    }
  })

  it('nhóm hàng được xem: hàng ngoài nhóm không hiện ở danh sách, tìm nhanh, chi tiết', async () => {
    const other = (
      await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm khác CR050' } })
    ).body.id
    const U = await userWith('cr050_nh', ['catalog.product.view', 'sales.invoice.create'])
    const uid = (await T.t.pool.query(`SELECT id FROM users WHERE username = 'cr050_nh'`)).rows[0].id
    const list = () => T.api('GET', '/api/v1/catalog/products?q=CR050SP', U)
    expect((await list()).body.items.map((p: any) => p.id)).toContain(prod)
    const put = await T.api('PUT', `/api/v1/platform/users/${uid}/product-groups`, {
      ...A(),
      body: { categoryIds: [other] },
    })
    expect(put.status).toBe(200)
    // Chưa bật thiết lập "Phân quyền theo nhóm hàng" → chưa giới hạn.
    expect((await list()).body.items.map((p: any) => p.id)).toContain(prod)
    await T.api('PUT', '/api/v1/platform/settings', {
      ...A(),
      body: [{ scope: 'SYSTEM', key: 'product_group_scope_enabled', value: true }],
    })
    expect((await list()).body.items.map((p: any) => p.id)).not.toContain(prod)
    expect(
      (await T.api('GET', '/api/v1/catalog/products', U)).body.items.map((p: any) => p.id),
    ).not.toContain(prod)
    expect((await T.api('GET', '/api/v1/catalog/lookup?code=CR050SP', U)).body.item).toBeNull()
    expect((await T.api('GET', `/api/v1/catalog/products/${prod}`, U)).body.code).toBe('PERMISSION_DENIED')
    await T.api('PUT', `/api/v1/platform/users/${uid}/product-groups`, {
      ...A(),
      body: { categoryIds: [cat] },
    })
    expect((await T.api('GET', '/api/v1/catalog/lookup?code=CR050SP', U)).body.item.id).toBe(prod)
    await T.api('PUT', '/api/v1/platform/settings', {
      ...A(),
      body: [{ scope: 'SYSTEM', key: 'product_group_scope_enabled', value: false }],
    })
  })

  it('bước 5 — thiết lập chọn nhiều: khóa đổi giờ theo loại chứng từ, trường bắt buộc khi tạo khách', async () => {
    const put = (key: string, value: unknown) =>
      T.api('PUT', '/api/v1/platform/settings', { ...A(), body: [{ scope: 'SYSTEM', key, value }] })
    expect((await put('txn_time_locked_doc_types', ['HD', 'ZZ'])).status).toBe(400)
    expect((await put('txn_time_locked_doc_types', ['HD'])).status).toBe(200)
    try {
      const pv = await T.api('POST', '/api/v1/platform/txn-time/preview', {
        ...A(),
        body: { docType: 'HD', docId: inv, newTime: new Date(Date.now() - 3600_000).toISOString() },
      })
      expect(pv.body.code).toBe('VALIDATION_FAILED')
      expect(pv.body.message).toContain('hóa đơn')
      const sell = await cmd('POST', '/api/v1/sales/invoices', A(), {
        lines: [{ productId: prod, qty: '1' }],
        payments: [{ method: 'CASH', amount: '10000' }],
        saleTime: new Date(Date.now() - 2 * 3600_000).toISOString(),
      })
      expect(sell.body.code).toBe('VALIDATION_FAILED')
    } finally {
      await put('txn_time_locked_doc_types', [])
    }
    expect((await put('customer_required_fields', ['phone', 'address'])).status).toBe(200)
    try {
      const bad = await T.api('POST', '/api/v1/partners/customers', { ...A(), body: { name: 'Khách thiếu' } })
      expect(bad.body.code).toBe('VALIDATION_FAILED')
      expect(bad.body.message).toContain('Điện thoại, Địa chỉ')
      const ok = await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Khách đủ', phone: '0911222333', address: 'Số 1' },
      })
      expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    } finally {
      await put('customer_required_fields', [])
    }
  })
})
