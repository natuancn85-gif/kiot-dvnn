/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-059 (lượt 2) — sửa các lỗ hổng phân quyền của đợt kiểm toán 06/12/2026. Dựng từ test tái hiện của phiên kiểm toán, đảo lại
 * kỳ vọng: test XANH = lỗ hổng đã hết.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catA: string
let catB: string
const PW = 'mat-khau-8'
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const cmd = (token: string, branch: string, path: string, body: unknown) =>
  T.api('POST', path, { token, branch, body, headers: { 'idempotency-key': randomUUID() } })
const uname = () => `kq${randomUUID().slice(0, 8)}`

async function role(permissions: string[]): Promise<string> {
  return ok(
    await T.api('POST', '/api/v1/platform/roles', { ...A(), body: { name: `KQ ${uname()}`, permissions } }),
  ).id
}

/** Người dùng mới (admin tạo) với vai trò theo chi nhánh. */
async function user(
  branchRoles: { branchId: string; roleId: string; overrides?: { key: string; granted: boolean }[] }[],
): Promise<{ id: string; token: string; username: string }> {
  const username = uname()
  const u = ok(
    await T.api('POST', '/api/v1/platform/users', {
      ...A(),
      body: { username, password: PW, displayName: `KQ ${username}`, branchRoles },
    }),
  )
  return { id: u.id, username, token: ok(await T.login(username, PW), 200).accessToken as string }
}

async function product(name: string, categoryId: string, price = '100000') {
  return ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name, categoryId, unitName: 'Cái', basePrice: price },
    }),
  )
}

async function receive(branch: string, productId: string, qty: string, unitPrice: string) {
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [branch]))[0].id
  return ok(
    await cmd(admin, branch, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      lines: [{ productId, qty, unitPrice }],
    }),
  )
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catA = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm KQ-A' } })).id
  catB = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm KQ-B' } })).id
}, 180_000)
afterAll(async () => T?.close())

describe('Q1 — đồng bộ máy bán: ai đăng nhập cũng tải được danh sách khách (SĐT, công nợ)', () => {
  it('tài khoản chỉ có quyền "Xem tồn kho" mở phiên máy bán rồi tải khách + công nợ', async () => {
    // Khách có nợ ở CN1.
    const cus = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Khách lộ', phone: `09${Date.now().toString().slice(-8)}` },
      }),
    )
    const p = await product('Hàng Q1', catA)
    await receive(T.ids.b1, p.id, '5', '50000')
    ok(
      await cmd(admin, T.ids.b1, '/api/v1/sales/invoices', {
        customerId: cus.id,
        lines: [{ productId: p.id, qty: '1' }],
        payments: [],
      }),
    )
    const u = await user([{ branchId: T.ids.b1, roleId: await role(['inventory.stock.view']) }])
    // Trang quản lý chặn đúng: không có quyền xem khách.
    expect(
      (await T.api('GET', '/api/v1/partners/customers', { token: u.token, branch: T.ids.b1 })).status,
    ).toBe(403)
    // Nhưng: mở phiên máy bán (không cần quyền bán hàng) → đồng bộ.
    const pos = ok(
      await T.api('POST', '/api/v1/auth/pos-session', {
        token: u.token,
        body: { installId: randomUUID(), branchId: T.ids.b1 },
      }),
      200,
    )
    // Đã sửa: không có quyền bán hàng → không mở được phiên đồng bộ (không tải được khách, SĐT, công nợ).
    const r = await T.api('POST', '/api/v1/sync/sessions', { token: pos.accessToken, body: {} })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
    // Thu ngân (có quyền bán) vẫn đồng bộ bình thường.
    const c = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('thungan'),
      body: { installId: randomUUID(), branchId: T.ids.b1 },
    })
    ok(await T.api('POST', '/api/v1/sync/sessions', { token: ok(c, 200).accessToken, body: {} }))
  })
})

describe('Q2 — quyền "Xuất file" hóa đơn không có tác dụng', () => {
  it('chỉ có quyền xem hóa đơn (không có Xuất file) vẫn xuất file chi tiết', async () => {
    const p = await product('Hàng Q2', catA)
    await receive(T.ids.b1, p.id, '5', '50000')
    const inv = ok(
      await cmd(admin, T.ids.b1, '/api/v1/sales/invoices', {
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'CASH', amount: '100000' }],
      }),
    )
    const u = await user([{ branchId: T.ids.b1, roleId: await role(['sales.invoice.view']) }])
    const r = await T.api('GET', `/api/v1/sales/invoices/export-lines?ids=${inv.docId ?? inv.id}`, {
      token: u.token,
      branch: T.ids.b1,
    })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
  })
})

describe('Q3 — quyền "Xem và sửa giá nhập" không có tác dụng', () => {
  it('không có purchasing.price.view vẫn đọc được giá nhập trên phiếu nhập', async () => {
    const p = await product('Hàng Q3', catA)
    const rec = await receive(T.ids.b1, p.id, '3', '41234')
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['purchasing.receipt.view', 'inventory.other_staff.view']) },
    ])
    const r = ok(
      await T.api('GET', `/api/v1/purchasing/purchase-receipts/${rec.docId ?? rec.id}`, {
        token: u.token,
        branch: T.ids.b1,
      }),
      200,
    )
    expect(JSON.stringify(r)).not.toContain('41234')
    expect(r.priceHidden).toBe(true)
    expect(r.lines[0].qty ?? r.lines[0].quantity).toBeTruthy() // số lượng vẫn thấy
  })

  it('CR-060: sửa thông tin phiếu, số còn trả được, chép phiếu, thẻ kho đều không lộ giá nhập', async () => {
    const p = await product('Hàng CR060', catA)
    const rec = await receive(T.ids.b1, p.id, '3', '41234')
    const id = rec.docId ?? rec.id
    const u = await user([
      {
        branchId: T.ids.b1,
        roleId: await role([
          'purchasing.receipt.view',
          'purchasing.receipt.create',
          'purchasing.receipt.update',
          'purchasing.receipt.copy',
          'purchasing.return.view',
          'purchasing.return.create',
          'inventory.other_staff.view',
          'inventory.stock.view',
          'catalog.product.view',
        ]),
      },
    ])
    const U = { token: u.token, branch: T.ids.b1 }
    const info = await T.api('PATCH', `/api/v1/purchasing/purchase-receipts/${id}/info`, {
      ...U,
      body: { note: 'ghi chú CR060' },
    })
    expect(info.status, JSON.stringify(info.body)).toBe(200)
    expect(JSON.stringify(info.body)).not.toContain('41234')
    const ret = ok(await T.api('GET', `/api/v1/purchasing/purchase-receipts/${id}/returnable`, U), 200)
    expect(JSON.stringify(ret)).not.toContain('41234')
    expect(ret.lines[0].returnPrice).toBeNull()
    expect(ret.lines[0].remaining).toBe('3')
    const copy = await cmd(u.token, T.ids.b1, `/api/v1/purchasing/purchase-receipts/${id}/copy`, {})
    expect(copy.status, JSON.stringify(copy.body)).toBe(403)
    const card = ok(await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card`, U), 200)
    expect(card.items.length).toBeGreaterThan(0)
    expect(JSON.stringify(card)).not.toContain('41234')
    // Người có quyền vẫn thấy giá trên thẻ kho.
    expect(
      JSON.stringify(ok(await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card`, A()), 200)),
    ).toContain('41234')
  })
})

describe('Q4 — tự tạo tài khoản phụ để thoát giới hạn "nhóm hàng được xem"', () => {
  it('người bị giới hạn nhóm A tạo tài khoản mới cùng vai trò → tài khoản mới thấy cả nhóm B', async () => {
    const pa = await product('Hàng nhóm A Q4', catA)
    const pb = await product('Hàng nhóm B Q4', catB)
    const r = await role([
      'catalog.product.view',
      'platform.user.view',
      'platform.user.create',
      'platform.user.update',
      'platform.user.permission',
    ])
    const x = await user([{ branchId: T.ids.b1, roleId: r }])
    const st = await T.api('PUT', '/api/v1/platform/settings', {
      ...A(),
      body: [{ scope: 'SYSTEM', key: 'product_group_scope_enabled', value: true }],
    })
    expect([200, 204], JSON.stringify(st.body)).toContain(st.status)
    const pg = await T.api('PUT', `/api/v1/platform/users/${x.id}/product-groups`, {
      ...A(),
      body: { categoryIds: [catA] },
    })
    expect([200, 204], JSON.stringify(pg.body)).toContain(pg.status)
    const x2 = ok(await T.login(x.username, PW), 200).accessToken as string
    const seen = async (token: string) =>
      ok(
        await T.api('GET', '/api/v1/catalog/products?q=Q4&limit=50', { token, branch: T.ids.b1 }),
        200,
      ).items.map((i: any) => i.id)
    const xs = await seen(x2)
    expect(xs).toContain(pa.id)
    expect(xs).not.toContain(pb.id) // giới hạn đang có tác dụng với X
    // X tạo tài khoản Y cùng vai trò, không giới hạn nhóm hàng.
    const yName = uname()
    ok(
      await T.api('POST', '/api/v1/platform/users', {
        token: x2,
        branch: T.ids.b1,
        body: {
          username: yName,
          password: PW,
          displayName: 'Tài khoản phụ',
          branchRoles: [{ branchId: T.ids.b1, roleId: r }],
        },
      }),
    )
    const y = ok(await T.login(yName, PW), 200).accessToken as string
    expect(await seen(y)).not.toContain(pb.id) // tài khoản mới mang giới hạn của người tạo
    // X cũng không gỡ được giới hạn của tài khoản đó.
    const yId = (await q(`SELECT id FROM users WHERE username = $1`, [yName]))[0].id
    const free = await T.api('PUT', `/api/v1/platform/users/${yId}/product-groups`, {
      token: x2,
      branch: T.ids.b1,
      body: { categoryIds: [] },
    })
    expect(free.status, JSON.stringify(free.body)).toBe(403)
  })
})

describe('Q5 — tài khoản ngân hàng "chỉ người được chọn": thu ngân vẫn thu / chi qua đó khi bán hàng', () => {
  it('thu ngân không có tên trong tài khoản vẫn lập hóa đơn trả bằng tài khoản đó', async () => {
    const bank = ok(
      await T.api('POST', '/api/v1/cashbook/funds', {
        ...A(),
        body: {
          type: 'BANK',
          name: `NH KQ ${randomUUID().slice(0, 4)}`,
          branchIds: [T.ids.b1],
          restrictUsers: true,
          userIds: [T.ids.admin],
        },
      }),
    )
    const p = await product('Hàng Q5', catA)
    await receive(T.ids.b1, p.id, '5', '50000')
    const cashier = await T.token('thungan')
    // Sổ quỹ chặn đúng.
    const list = ok(await T.api('GET', '/api/v1/cashbook/funds', { token: cashier, branch: T.ids.b1 }), 200)
    expect(JSON.stringify(list)).not.toContain(bank.id)
    // Nhưng bán hàng thì dùng được.
    const r = await cmd(cashier, T.ids.b1, '/api/v1/sales/invoices', {
      lines: [{ productId: p.id, qty: '1' }],
      payments: [{ method: 'BANK_TRANSFER', amount: '100000', fundId: bank.id }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
  })
})

describe('Q6 — báo cáo cuối ngày chi nhánh khác: quyền "xem của nhân viên khác" lấy theo chi nhánh đang làm', () => {
  it('có quyền ở CN1, không có ở CN2 → vẫn xem giao dịch của người khác ở CN2', async () => {
    const p = await product('Hàng Q6', catA)
    await receive(T.ids.b2, p.id, '5', '50000')
    const inv = ok(
      await cmd(admin, T.ids.b2, '/api/v1/sales/invoices', {
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'CASH', amount: '100000' }],
      }),
    )
    const code = (await q(`SELECT code FROM invoices WHERE id = $1`, [inv.docId ?? inv.id]))[0].code
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['report.end_of_day.sales', 'sales.other_staff.view']) },
      { branchId: T.ids.b2, roleId: await role(['report.end_of_day.sales']) },
    ])
    const at = (branch: string) =>
      T.api('GET', `/api/v1/reports/end-of-day?view=sales&branchId=${T.ids.b2}`, { token: u.token, branch })
    // Đứng ở CN2: đúng — chỉ thấy của mình.
    expect(JSON.stringify(ok(await at(T.ids.b2), 200))).not.toContain(code)
    // Đứng ở CN1, chọn CN2: thấy hóa đơn của người khác ở CN2.
    expect(JSON.stringify(ok(await at(T.ids.b1), 200))).not.toContain(code)
  })
})

describe('Q8 — migration 0031 cấp "xem giao dịch của nhân viên khác" cho vai trò Thu ngân', () => {
  it('sau khi cập nhật, thu ngân mở / hủy được hóa đơn của thu ngân khác', async () => {
    const p = await product('Hàng Q8', catA)
    await receive(T.ids.b1, p.id, '5', '50000')
    const other = await user([{ branchId: T.ids.b1, roleId: T.ids.roles['Thu ngân']! }])
    const inv = ok(
      await cmd(other.token, T.ids.b1, '/api/v1/sales/invoices', {
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'CASH', amount: '100000' }],
      }),
    )
    const id = inv.docId ?? inv.id
    const cashier = await T.token('thungan')
    // Trước cập nhật: đúng — thu ngân không mở được hóa đơn của người khác.
    expect(
      (await T.api('GET', `/api/v1/sales/invoices/${id}`, { token: cashier, branch: T.ids.b1 })).status,
    ).toBe(403)
    // Chạy đúng nội dung migration 0031 như lúc cập nhật bản chạy thật (vai trò đã có từ trước).
    const fs = await import('node:fs')
    const path = await import('node:path')
    const dir = path.resolve(__dirname, '../../../packages/db-schema/migrations')
    const f = fs.readdirSync(dir).find((x) => x.startsWith('0031'))!
    await T.t.pool.query(fs.readFileSync(path.join(dir, f), 'utf8'))
    const has = await q(
      `SELECT 1 FROM role_permissions WHERE role_id = $1 AND permission_key = 'sales.other_staff.view'`,
      [T.ids.roles['Thu ngân']],
    )
    expect(has.length).toBe(0) // quyền của bán hàng không được cấp thêm cho ai
    const after = await T.api('GET', `/api/v1/sales/invoices/${id}`, { token: cashier, branch: T.ids.b1 })
    expect(after.status).toBe(403)
    // (Hủy vẫn bị chặn bởi luật riêng "chỉ hủy chứng từ của mình" của vai trò không có quyền hủy theo tuổi phiếu.)
  })
})

describe('Khóa đăng nhập — nhiều người đăng nhập cùng lúc không làm cạn kết nối CSDL', () => {
  it('25 người đăng nhập cùng lúc đều xong', async () => {
    const names: string[] = []
    for (let i = 0; i < 25; i++)
      names.push((await user([{ branchId: T.ids.b1, roleId: T.ids.roles['Thu ngân']! }])).username)
    const all = Promise.all(names.map((n) => T.login(n, PW))).then((rs) => rs.map((r) => r.status))
    const res = await Promise.race([all, new Promise((r) => setTimeout(() => r('KẸT'), 30_000))])
    expect(res).toEqual(names.map(() => 200))
  }, 120_000)
})
