/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-061 — nguyên tắc "đủ MỌI điều kiện mới trả kết quả": sửa 9 chỗ vi phạm của lượt kiểm phân quyền 3 (06/12/2026).
 * Dựng từ test tái hiện của phiên kiểm toán, đảo lại kỳ vọng: test XANH = lỗ hổng đã hết.
 */
import ExcelJS from 'exceljs'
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
const uname = () => `k3${randomUUID().slice(0, 8)}`

async function role(permissions: string[]): Promise<string> {
  return ok(
    await T.api('POST', '/api/v1/platform/roles', { ...A(), body: { name: `K3 ${uname()}`, permissions } }),
  ).id
}
async function user(branchRoles: { branchId: string; roleId: string }[]) {
  const username = uname()
  const u = ok(
    await T.api('POST', '/api/v1/platform/users', {
      ...A(),
      body: { username, password: PW, displayName: `K3 ${username}`, branchRoles },
    }),
  )
  return { id: u.id as string, username, token: ok(await T.login(username, PW), 200).accessToken as string }
}
async function product(name: string, categoryId: string) {
  return ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name, categoryId, unitName: 'Cái', basePrice: '100000' },
    }),
  )
}
async function receive(branch: string, productId: string) {
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [branch]))[0].id
  return ok(
    await cmd(admin, branch, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      lines: [{ productId, qty: '10', unitPrice: '41234' }],
    }),
  )
}
async function xlsxText(path: string, token: string): Promise<string> {
  const r = await fetch(T.base + path, {
    headers: { authorization: `Bearer ${token}`, 'x-branch-id': T.ids.b1 },
  })
  expect(r.status).toBe(200)
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()) as any)
  const out: string[] = []
  wb.eachSheet((ws) => ws.eachRow((row) => out.push(JSON.stringify(row.values))))
  return out.join('\n')
}
const groupScope = async (on: boolean) =>
  ok(
    await T.api('PUT', '/api/v1/platform/settings', {
      ...A(),
      body: [{ scope: 'SYSTEM', key: 'product_group_scope_enabled', value: on }],
    }),
    200,
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catA = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm K3-A' } })).id
  catB = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm K3-B' } })).id
}, 180_000)
afterAll(async () => T?.close())

describe('V1 — sổ quỹ nhiều chi nhánh: quyền "xem phiếu của nhân viên khác" lấy theo chi nhánh đang làm', () => {
  it('có quyền ở CN1, KHÔNG có ở CN2 → xem sổ quỹ CN1+CN2 vẫn thấy phiếu người khác lập ở CN2', async () => {
    const fund2 = ok(await T.api('GET', '/api/v1/cashbook/funds', A({ branch: T.ids.b2 })), 200).items.find(
      (f: any) => f.type === 'CASH',
    ).id
    const types = ok(await T.api('GET', '/api/v1/cashbook/voucher-types', A({ branch: T.ids.b2 })), 200).items
    const doc = ok(
      await cmd(admin, T.ids.b2, '/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: fund2,
        voucherTypeId: (types.find((t: any) => t.systemCode === 'OPENING_BALANCE') ?? types[0]).id,
        amount: '777000',
        payerPayeeName: 'Phiếu của Chủ cửa hàng',
      }),
    )
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['cashbook.fund.view', 'inventory.other_staff.view']) },
      { branchId: T.ids.b2, roleId: await role(['cashbook.fund.view']) },
    ])
    const has = (body: any) => JSON.stringify(body).includes(doc.code)
    // Đúng: đứng ở CN2 (không có quyền xem phiếu người khác) → không thấy.
    expect(
      has(ok(await T.api('GET', '/api/v1/cashbook/vouchers', { token: u.token, branch: T.ids.b2 }), 200)),
    ).toBe(false)
    // Sai: đứng ở CN1, chọn CN1 + CN2 → thấy phiếu người khác ở CN2.
    const multi = ok(
      await T.api('GET', `/api/v1/cashbook/vouchers?branchIds=${T.ids.b1},${T.ids.b2}`, {
        token: u.token,
        branch: T.ids.b1,
      }),
      200,
    )
    expect(has(multi)).toBe(false)
  })
})

describe('P1 — thẻ kho thứ 2 (/inventory/stock-card) bỏ qua quyền "Tồn kho"', () => {
  it('chỉ có quyền xem hàng (không có inventory.stock.view): đường /catalog bị chặn, đường /inventory vẫn xem', async () => {
    const p = await product('Hàng K3 thẻ kho', catA)
    await receive(T.ids.b1, p.id)
    const u = await user([{ branchId: T.ids.b1, roleId: await role(['catalog.product.view']) }])
    const c = await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card`, {
      token: u.token,
      branch: T.ids.b1,
    })
    expect(c.status).toBe(403)
    const i = await T.api('GET', `/api/v1/inventory/stock-card?productId=${p.id}`, {
      token: u.token,
      branch: T.ids.b1,
    })
    expect(i.status, JSON.stringify(i.body)).toBe(403)
    // Gợi ý tồn cũng trả tồn kho cho người không có quyền "Tồn kho".
    const h = ok(
      await T.api('GET', `/api/v1/inventory/stock-hints?ids=${p.id}`, { token: u.token, branch: T.ids.b1 }),
      200,
    )
    expect(h.items[0].onHand).toBeUndefined()
  })
})

describe('P2 — giới hạn "nhóm hàng được xem" chỉ áp ở màn hình Hàng hóa', () => {
  it('người chỉ được xem nhóm A vẫn xem tồn, thẻ kho, gợi ý tồn của hàng nhóm B qua phần Kho', async () => {
    const pb = await product('Hàng K3 nhóm B', catB)
    await receive(T.ids.b1, pb.id)
    await groupScope(true)
    try {
      const u = await user([
        { branchId: T.ids.b1, roleId: await role(['catalog.product.view', 'inventory.stock.view']) },
      ])
      ok(
        await T.api('PUT', `/api/v1/platform/users/${u.id}/product-groups`, {
          ...A(),
          body: { categoryIds: [catA] },
        }),
        200,
      )
      const H = { token: u.token, branch: T.ids.b1 }
      // Đúng: màn hình Hàng hóa chặn.
      expect((await T.api('GET', `/api/v1/catalog/products/${pb.id}`, H)).status).not.toBe(200)
      // Sai: phần Kho vẫn trả.
      const card = await T.api('GET', `/api/v1/inventory/stock-card?productId=${pb.id}`, H)
      expect(card.status).toBe(403)
      expect((await T.api('GET', `/api/v1/inventory/stock/${pb.id}`, H)).status).toBe(403)
      const hint = ok(await T.api('GET', `/api/v1/inventory/stock-hints?ids=${pb.id}`, H), 200)
      expect(hint.items).toEqual([])
    } finally {
      await groupScope(false)
    }
  })
})

describe('X1 — xuất file khách / NCC lộ số điện thoại khi không có quyền "Xem điện thoại"', () => {
  it('khách: danh sách che số, file Excel ghi đủ số', async () => {
    const phone = `09${Date.now().toString().slice(-8)}`
    ok(await T.api('POST', '/api/v1/partners/customers', { ...A(), body: { name: 'Khách K3 SĐT', phone } }))
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['partners.customer.view', 'partners.customer.export']) },
    ])
    const list = ok(
      await T.api('GET', `/api/v1/partners/customers?q=${encodeURIComponent('Khách K3 SĐT')}`, {
        token: u.token,
        branch: T.ids.b1,
      }),
      200,
    )
    expect(list.items[0].phone).not.toBe(phone) // đúng: bị che
    const file = await xlsxText('/api/v1/partners/customers/export', u.token)
    expect(file).toContain('Khách K3 SĐT')
    expect(file).not.toContain(phone)
  })
  it('nhà cung cấp: file Excel ghi đủ số', async () => {
    const phone = `08${Date.now().toString().slice(-8)}`
    ok(await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC K3 SĐT', phone } }))
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['partners.supplier.view', 'partners.supplier.export']) },
    ])
    const file = await xlsxText('/api/v1/partners/suppliers/export', u.token)
    expect(file).toContain('NCC K3 SĐT')
    expect(file).not.toContain(phone)
  })
})

describe('D1 — công nợ khách trả ra cho người không có quyền "Công nợ"', () => {
  it('danh sách / chi tiết / file Excel khách đều có số nợ dù thiếu partners.customer.debt.view', async () => {
    const cus = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Khách K3 nợ', phone: `07${Date.now().toString().slice(-8)}` },
      }),
    )
    const p = await product('Hàng K3 nợ', catA)
    await receive(T.ids.b1, p.id)
    ok(
      await cmd(admin, T.ids.b1, '/api/v1/sales/invoices', {
        customerId: cus.id,
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'CASH', amount: '30000' }], // nợ 70.000 (khác tổng bán 100.000)
      }),
    )
    const u = await user([
      { branchId: T.ids.b1, roleId: await role(['partners.customer.view', 'partners.customer.export']) },
    ])
    const H = { token: u.token, branch: T.ids.b1 }
    expect((await T.api('GET', `/api/v1/partners/customers/${cus.id}/debt`, H)).status).toBe(403) // đúng
    const d = ok(await T.api('GET', `/api/v1/partners/customers/${cus.id}`, H), 200)
    expect(d.debt).toBe('0')
    expect(d.debtHidden).toBe(true)
    const list = ok(
      await T.api(
        'GET',
        `/api/v1/partners/customers?q=${encodeURIComponent('Khách K3 nợ')}&withDebt=true`,
        H,
      ),
      200,
    )
    expect(JSON.stringify(list)).not.toContain('70000')
    expect(await xlsxText('/api/v1/partners/customers/export', u.token)).not.toContain('70000')
    // Người có quyền Công nợ vẫn thấy.
    expect(ok(await T.api('GET', `/api/v1/partners/customers/${cus.id}`, A()), 200).debt).toBe('70000')
  })
})

describe('O1 — chi tiết phiếu đặt của nhân viên khác mở được khi thiếu quyền "giao dịch của nhân viên khác"', () => {
  it('phiếu đặt đã hủy của Chủ cửa hàng: danh sách ẩn, mở theo id vẫn xem đủ', async () => {
    const cus = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Khách K3 đặt', phone: `06${Date.now().toString().slice(-8)}` },
      }),
    )
    const p = await product('Hàng K3 đặt', catA)
    const o0 = ok(
      await cmd(admin, T.ids.b1, '/api/v1/sales/orders', {
        customerId: cus.id,
        lines: [{ productId: p.id, qty: '2' }],
      }),
    )
    const o = { id: o0.docId as string }
    const cc = await cmd(admin, T.ids.b1, `/api/v1/sales/orders/${o.id}/cancel`, { reason: 'thử' })
    expect([200, 201]).toContain(cc.status)
    const u = await user([{ branchId: T.ids.b1, roleId: await role(['sales.order.view']) }])
    const H = { token: u.token, branch: T.ids.b1 }
    const list = ok(await T.api('GET', '/api/v1/sales/orders?status=CANCELLED', H), 200)
    expect(JSON.stringify(list)).not.toContain(o.id) // đúng
    expect((await T.api('GET', `/api/v1/sales/orders/${o.id}`, H)).status).toBe(403)
  })
})

describe('H1 — đặt lại mật khẩu của người NGANG quyền nhưng ít giới hạn hơn để thoát giới hạn', () => {
  it('X bị giới hạn nhóm A đặt lại mật khẩu của Y (cùng vai trò, không giới hạn) → đăng nhập Y xem được nhóm B', async () => {
    const pb = await product('Hàng K3 H1 nhóm B', catB)
    await groupScope(true)
    try {
      const r = await role(['platform.user.view', 'platform.user.update', 'catalog.product.view'])
      const x = await user([{ branchId: T.ids.b1, roleId: r }])
      const y = await user([{ branchId: T.ids.b1, roleId: r }])
      ok(
        await T.api('PUT', `/api/v1/platform/users/${x.id}/product-groups`, {
          ...A(),
          body: { categoryIds: [catA] },
        }),
        200,
      )
      const X = { token: x.token, branch: T.ids.b1 }
      expect((await T.api('GET', `/api/v1/catalog/products/${pb.id}`, X)).status).not.toBe(200) // đúng
      const r2 = await T.api('PUT', `/api/v1/platform/users/${y.id}`, {
        ...X,
        body: { password: 'chiem-quyen-9' },
      })
      expect(r2.status, JSON.stringify(r2.body)).toBe(403)
      expect((await T.login(y.username, 'chiem-quyen-9')).status).not.toBe(200)
    } finally {
      await groupScope(false)
    }
  })
  it('tương tự với khung giờ: X có khung giờ, tài khoản X tạo mới không mang khung giờ nào', async () => {
    const r = await role([
      'platform.user.view',
      'platform.user.create',
      'platform.user.permission',
      'catalog.product.view',
    ])
    const x = await user([{ branchId: T.ids.b1, roleId: r }])
    ok(
      await T.api('PUT', `/api/v1/platform/users/${x.id}/access-windows`, {
        ...A(),
        body: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startTime: '00:00', endTime: '23:59' })),
      }),
      200,
    )
    const xTok = ok(await T.login(x.username, PW), 200).accessToken
    const z = ok(
      await T.api('POST', '/api/v1/platform/users', {
        token: xTok,
        branch: T.ids.b1,
        body: {
          username: uname(),
          password: PW,
          displayName: 'K3 Z',
          branchRoles: [{ branchId: T.ids.b1, roleId: r }],
        },
      }),
    )
    expect(
      (await q(`SELECT count(*)::int AS n FROM user_access_windows WHERE user_id = $1`, [z.id]))[0].n,
    ).toBe(7)
    // X cũng không bỏ được khung giờ của tài khoản đó.
    const free = await T.api('PUT', `/api/v1/platform/users/${z.id}/access-windows`, {
      token: xTok,
      branch: T.ids.b1,
      body: [],
    })
    expect(free.status, JSON.stringify(free.body)).toBe(403)
  })
})

describe('R1 — sửa vai trò: bỏ được quyền mà chính mình không có (hạ quyền người cao hơn)', () => {
  it('X không có cost.view vẫn bỏ cost.view khỏi vai trò đang dùng của người khác', async () => {
    const k = await role(['catalog.product.view', 'cost.view'])
    await user([{ branchId: T.ids.b1, roleId: k }])
    const x = await user([
      {
        branchId: T.ids.b1,
        roleId: await role(['platform.role.view', 'platform.role.update', 'catalog.product.view']),
      },
    ])
    const r = await T.api('PUT', `/api/v1/platform/roles/${k}`, {
      token: x.token,
      branch: T.ids.b1,
      body: { permissions: ['catalog.product.view'] },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
    expect((await q(`SELECT count(*)::int AS n FROM role_permissions WHERE role_id = $1`, [k]))[0].n).toBe(2)
  })
})

describe('CR-061 bổ sung — gợi ý nhập hàng và bảng giá theo quyền "Tồn kho" + nhóm hàng được xem', () => {
  it('gợi ý nhập hàng: không quyền "Tồn kho" → không có số tồn; hàng ngoài nhóm được xem → không trả', async () => {
    const pa = await product('Hàng K3 P3 nhóm A', catA)
    const pb = await product('Hàng K3 P3 nhóm B', catB)
    await receive(T.ids.b1, pa.id)
    await receive(T.ids.b1, pb.id)
    await groupScope(true)
    try {
      const u = await user([
        {
          branchId: T.ids.b1,
          roleId: await role(['catalog.product.view', 'purchasing.receipt.view', 'purchasing.price.view']),
        },
      ])
      ok(
        await T.api('PUT', `/api/v1/platform/users/${u.id}/product-groups`, {
          ...A(),
          body: { categoryIds: [catA] },
        }),
        200,
      )
      const h = ok(
        await T.api('GET', `/api/v1/purchasing/purchase-receipts/product-hints?ids=${pa.id},${pb.id}`, {
          token: u.token,
          branch: T.ids.b1,
        }),
        200,
      )
      expect(h.items.map((x: any) => x.productId)).toEqual([pa.id])
      expect(h.items[0].onHand).toBeUndefined()
      expect(h.items[0].lastPrice).not.toBeNull()
    } finally {
      await groupScope(false)
    }
  })
  it('bảng giá (danh sách hàng, so sánh) không liệt kê hàng nhóm không được xem', async () => {
    const pa = await product('Hàng K3 P3 bảng giá A', catA)
    const pb = await product('Hàng K3 P3 bảng giá B', catB)
    const book = ok(
      await T.api('POST', '/api/v1/catalog/price-books', { ...A(), body: { name: `BG K3 ${uname()}` } }),
    )
    await groupScope(true)
    try {
      const u = await user([
        { branchId: T.ids.b1, roleId: await role(['catalog.product.view', 'catalog.price_book.view']) },
      ])
      ok(
        await T.api('PUT', `/api/v1/platform/users/${u.id}/product-groups`, {
          ...A(),
          body: { categoryIds: [catA] },
        }),
        200,
      )
      const H = { token: u.token, branch: T.ids.b1 }
      const kw = encodeURIComponent('K3 P3 bảng giá')
      for (const path of [
        `/api/v1/catalog/price-books/${book.id}/items?q=${kw}`,
        `/api/v1/catalog/price-books/GENERAL/items?q=${kw}`,
        `/api/v1/catalog/price-books/compare?ids=GENERAL,${book.id}&q=${kw}`,
      ]) {
        const txt = JSON.stringify(ok(await T.api('GET', path, H), 200))
        expect(txt, path).toContain(pa.id)
        expect(txt, path).not.toContain(pb.id)
      }
    } finally {
      await groupScope(false)
    }
  })
})
