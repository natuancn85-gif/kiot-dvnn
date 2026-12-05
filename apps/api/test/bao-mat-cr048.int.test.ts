/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-048 (05/12/2026): được phân chi nhánh nào thì chỉ có quyền hạn ở chi nhánh đó — khuyến mại, voucher, bảng hoa hồng,
 * bảng giá áp cho chi nhánh khác / toàn chuỗi và thiết lập toàn hệ thống cần quyền ở MỌI chi nhánh liên quan.
 * Dữ liệu mẫu: quanly = Quản lý chi nhánh chỉ ở CN1 (b1); admin = Chủ cửa hàng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let productId: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const M = (extra: Partial<Call> = {}): Call => ({ token: manager, branch: T.ids.b1, ...extra })
const expectDenied = (r: { status: number; body: any }) => {
  expect(r.status, JSON.stringify(r.body)).toBe(403)
  expect(r.body.code).toBe('BRANCH_SCOPE_DENIED')
}
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const PRO = '/api/v1/promotions'
const HR = '/api/v1/hr'
const PB = '/api/v1/catalog/price-books'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  const cat = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm 048' } })).id
  productId = ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name: 'Hàng 048', categoryId: cat, unitName: 'Cái', basePrice: '10000' },
    }),
  ).id
}, 180_000)
afterAll(async () => T?.close())

describe('Khuyến mại', () => {
  const body = (branchIds: string[] | null) => ({
    name: `KM ${randomUUID().slice(0, 6)}`,
    kind: 'PRODUCT_DISCOUNT',
    branchIds,
    rules: { items: [{ productId, discountRatio: '10' }] },
  })
  it('quản lý CN1 chỉ tạo / sửa khuyến mại của CN1', async () => {
    const own = ok(await T.api('POST', PRO, { ...M(), body: body([T.ids.b1]) }))
    expectDenied(await T.api('POST', PRO, { ...M(), body: body(null) }))
    expectDenied(await T.api('POST', PRO, { ...M(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('POST', PRO, { ...M(), body: body([T.ids.b1, T.ids.b2]) }))
    // Mở rộng khuyến mại của mình sang chi nhánh khác / toàn chuỗi → chặn; sửa trong CN1 → được.
    expectDenied(
      await T.api('PUT', `${PRO}/${own.id}`, {
        ...M(),
        body: { ...body([T.ids.b1, T.ids.b2]), name: own.name },
      }),
    )
    expectDenied(await T.api('PUT', `${PRO}/${own.id}`, { ...M(), body: { ...body(null), name: own.name } }))
    ok(
      await T.api('PUT', `${PRO}/${own.id}`, { ...M(), body: { ...body([T.ids.b1]), name: 'Đổi tên' } }),
      200,
    )
    // Khuyến mại của chi nhánh khác / toàn chuỗi (Chủ cửa hàng tạo) → quản lý CN1 không sửa được.
    const other = ok(await T.api('POST', PRO, { ...A(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('PUT', `${PRO}/${other.id}`, { ...M(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('PUT', `${PRO}/${other.id}`, { ...M(), body: body([T.ids.b1]) }))
    const chain = ok(await T.api('POST', PRO, { ...A(), body: body(null) }))
    expectDenied(await T.api('PUT', `${PRO}/${chain.id}`, { ...M(), body: body([T.ids.b1]) }))
  })
})

describe('Voucher', () => {
  const body = (branchIds: string[] | null) => ({
    name: `VC ${randomUUID().slice(0, 6)}`,
    value: '20000',
    branchIds,
  })
  it('quản lý CN1 chỉ phát hành / hủy voucher của đợt áp cho CN1', async () => {
    const own = ok(await T.api('POST', `${PRO}/voucher-campaigns`, { ...M(), body: body([T.ids.b1]) }))
    ok(await T.api('POST', `${PRO}/voucher-campaigns/${own.id}/vouchers`, { ...M(), body: { count: 1 } }))
    expectDenied(await T.api('POST', `${PRO}/voucher-campaigns`, { ...M(), body: body(null) }))
    expectDenied(await T.api('PUT', `${PRO}/voucher-campaigns/${own.id}`, { ...M(), body: body(null) }))

    const chain = ok(await T.api('POST', `${PRO}/voucher-campaigns`, { ...A(), body: body(null) }))
    expectDenied(
      await T.api('PUT', `${PRO}/voucher-campaigns/${chain.id}`, { ...M(), body: body([T.ids.b1]) }),
    )
    expectDenied(
      await T.api('POST', `${PRO}/voucher-campaigns/${chain.id}/vouchers`, { ...M(), body: { count: 5 } }),
    )
    const v = ok(
      await T.api('POST', `${PRO}/voucher-campaigns/${chain.id}/vouchers`, { ...A(), body: { count: 1 } }),
    )
    expectDenied(await T.api('POST', `${PRO}/vouchers/${v.items[0].id}/cancel`, M()))
    ok(await T.api('POST', `${PRO}/vouchers/${v.items[0].id}/cancel`, A()), 204)
  })
})

describe('Bảng hoa hồng', () => {
  const body = (branchIds: string[] | null) => ({
    name: `HH ${randomUUID().slice(0, 6)}`,
    branchIds,
    items: [{ productId, kind: 'PERCENT', value: '2' }],
  })
  it('quản lý CN1 không xem / sửa / xóa bảng của chi nhánh khác, không tạo bảng toàn chuỗi', async () => {
    const own = ok(await T.api('POST', `${HR}/commission-tables`, { ...M(), body: body([T.ids.b1]) }))
    expectDenied(await T.api('POST', `${HR}/commission-tables`, { ...M(), body: body(null) }))
    expectDenied(await T.api('PUT', `${HR}/commission-tables/${own.id}`, { ...M(), body: body([T.ids.b2]) }))
    ok(await T.api('PUT', `${HR}/commission-tables/${own.id}`, { ...M(), body: body([T.ids.b1]) }), 200)

    const other = ok(await T.api('POST', `${HR}/commission-tables`, { ...A(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('GET', `${HR}/commission-tables/${other.id}`, M()))
    expectDenied(
      await T.api('PUT', `${HR}/commission-tables/${other.id}`, { ...M(), body: body([T.ids.b1]) }),
    )
    expectDenied(await T.api('DELETE', `${HR}/commission-tables/${other.id}`, M()))
    const chain = ok(await T.api('POST', `${HR}/commission-tables`, { ...A(), body: body(null) }))
    ok(await T.api('GET', `${HR}/commission-tables/${chain.id}`, M()), 200) // xem được (áp cả CN1)
    expectDenied(await T.api('PUT', `${HR}/commission-tables/${chain.id}`, { ...M(), body: body(null) }))
    ok(await T.api('DELETE', `${HR}/commission-tables/${own.id}`, M()), 204)
  })
})

describe('Bảng giá', () => {
  const body = (branches: string[]) => ({
    name: `BG ${randomUUID().slice(0, 6)}`,
    scopes: branches.map((id) => ({ type: 'BRANCH', id })),
  })
  it('quản lý CN1 chỉ tạo / sửa bảng giá áp riêng cho CN1', async () => {
    const own = ok(await T.api('POST', PB, { ...M(), body: body([T.ids.b1]) }))
    expectDenied(await T.api('POST', PB, { ...M(), body: body([]) })) // không giới hạn chi nhánh = toàn chuỗi
    expectDenied(await T.api('POST', PB, { ...M(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('PUT', `${PB}/${own.id}`, { ...M(), body: body([]) }))
    ok(await T.api('PUT', `${PB}/${own.id}/items`, { ...M(), body: [{ productId, price: '9000' }] }), 200)

    const other = ok(await T.api('POST', PB, { ...A(), body: body([T.ids.b2]) }))
    expectDenied(await T.api('PUT', `${PB}/${other.id}/items`, { ...M(), body: [{ productId, price: '1' }] }))
    expectDenied(
      await T.api('POST', `${PB}/${other.id}/items/add`, { ...M(), body: { productIds: [productId] } }),
    )
    expectDenied(await T.api('PUT', `${PB}/${other.id}`, { ...M(), body: body([T.ids.b1]) }))
    expectDenied(await T.api('DELETE', `${PB}/${other.id}`, M()))
  })
})

describe('Thiết lập toàn hệ thống', () => {
  it('Quản trị chỉ ở CN1 sửa được thiết lập chi nhánh CN1, không sửa thiết lập cả chuỗi', async () => {
    const username = `qt${randomUUID().slice(0, 6)}`
    ok(
      await T.api('POST', '/api/v1/platform/users', {
        ...A(),
        body: {
          username,
          password: 'mat-khau-8',
          displayName: 'Quản trị CN1',
          branchRoles: [{ branchId: T.ids.b1, roleId: T.ids.roles['Quản trị'] }],
        },
      }),
    )
    const tk = ok(await T.login(username, 'mat-khau-8'), 200).accessToken as string
    expectDenied(
      await T.api('PUT', '/api/v1/platform/settings', {
        token: tk,
        branch: T.ids.b1,
        body: [{ scope: 'SYSTEM', key: 'max_discount_ratio', value: 100 }],
      }),
    )
    ok(
      await T.api('PUT', '/api/v1/platform/settings', {
        token: tk,
        branch: T.ids.b1,
        body: [{ scope: 'BRANCH', branchId: T.ids.b1, key: 'cash_rounding', value: 'NONE' }],
      }),
      200,
    )
  })
})
