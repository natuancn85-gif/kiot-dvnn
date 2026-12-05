/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-049 (05/12/2026): rà thêm 1 vòng theo luật "được phân chi nhánh nào chỉ có quyền hạn ở chi nhánh đó" —
 * tài khoản quỹ (ngân hàng / ví), nhóm khách (có chiết khấu), nhân viên, loại thu khác.
 * Dữ liệu mẫu: quanly = Quản lý chi nhánh chỉ ở CN1 (b1); admin = Chủ cửa hàng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const M = (extra: Partial<Call> = {}): Call => ({ token: manager, branch: T.ids.b1, ...extra })
const denied = (r: { status: number; body: any }) => {
  expect(r.status, JSON.stringify(r.body)).toBe(403)
  expect(r.body.code).toBe('BRANCH_SCOPE_DENIED')
}
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const tag = () => randomUUID().slice(0, 6)

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
}, 180_000)
afterAll(async () => T?.close())

describe('Tài khoản quỹ', () => {
  const F = '/api/v1/cashbook/funds'
  const body = (o: object) => ({ type: 'BANK', name: `NH ${tag()}`, accountNumber: '111', ...o })
  it('quản lý CN1 không tạo tài khoản toàn hệ thống / cho CN2, không sửa số tài khoản của CN2', async () => {
    const own = ok(await T.api('POST', F, { ...M(), body: body({ branchIds: [T.ids.b1] }) }))
    denied(await T.api('POST', F, { ...M(), body: body({ allBranches: true, branchIds: [] }) }))
    denied(await T.api('POST', F, { ...M(), body: body({ branchIds: [T.ids.b1, T.ids.b2] }) }))
    ok(await T.api('PUT', `${F}/${own.id}`, { ...M(), body: { name: own.name, accountNumber: '222' } }), 200)
    denied(await T.api('PUT', `${F}/${own.id}`, { ...M(), body: { name: own.name, allBranches: true } }))
    denied(
      await T.api('PUT', `${F}/${own.id}`, {
        ...M(),
        body: { name: own.name, branchIds: [T.ids.b1, T.ids.b2] },
      }),
    )
    // Tài khoản dùng chung CN1 + CN2 (Chủ cửa hàng tạo): quản lý CN1 thấy nhưng không đổi được số tài khoản nhận tiền.
    const shared = ok(await T.api('POST', F, { ...A(), body: body({ branchIds: [T.ids.b1, T.ids.b2] }) }))
    denied(
      await T.api('PUT', `${F}/${shared.id}`, { ...M(), body: { name: shared.name, accountNumber: '999' } }),
    )
    const chain = ok(await T.api('POST', F, { ...A(), body: body({ allBranches: true, branchIds: [] }) }))
    denied(
      await T.api('PUT', `${F}/${chain.id}`, { ...M(), body: { name: chain.name, accountNumber: '999' } }),
    )
  })
})

describe('Nhóm khách', () => {
  const G = '/api/v1/partners/customer-groups'
  const body = (branchScope: string[] | null) => ({ name: `Nhóm ${tag()}`, discountRatio: '5', branchScope })
  it('quản lý CN1 không tạo / sửa / xóa nhóm toàn chuỗi hay của CN2, không thêm khách CN2 vào nhóm', async () => {
    const own = ok(await T.api('POST', G, { ...M(), body: body([T.ids.b1]) }))
    denied(await T.api('POST', G, { ...M(), body: body(null) }))
    denied(await T.api('PUT', `${G}/${own.id}`, { ...M(), body: { ...body(null), name: own.name } }))
    ok(
      await T.api('PUT', `${G}/${own.id}`, { ...M(), body: { ...body([T.ids.b1]), discountRatio: '7' } }),
      200,
    )

    const chain = ok(await T.api('POST', G, { ...A(), body: body(null) }))
    denied(await T.api('PUT', `${G}/${chain.id}`, { ...M(), body: { ...body(null), discountRatio: '90' } }))
    denied(await T.api('DELETE', `${G}/${chain.id}`, M()))
    const other = ok(await T.api('POST', G, { ...A(), body: body([T.ids.b2]) }))
    denied(await T.api('GET', `${G}/${other.id}`, M()))
    denied(await T.api('GET', `${G}/${other.id}/members`, M()))
    denied(await T.api('DELETE', `${G}/${other.id}`, M()))

    const c1 = ok(
      await T.api('POST', '/api/v1/partners/customers', { ...A(), body: { name: `Khách CN1 ${tag()}` } }),
    )
    const c2 = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A({ branch: T.ids.b2 }),
        body: { name: `Khách CN2 ${tag()}` },
      }),
    )
    ok(await T.api('POST', `${G}/${own.id}/members`, { ...M(), body: { add: [c1.id] } }), 200)
    denied(await T.api('POST', `${G}/${own.id}/members`, { ...M(), body: { add: [c2.id] } }))
    denied(await T.api('POST', `${G}/${chain.id}/members`, { ...M(), body: { remove: [c2.id] } }))
    ok(await T.api('DELETE', `${G}/${own.id}`, M()), 204)
  })
})

describe('Nhân viên', () => {
  const E = '/api/v1/hr/employees'
  it('quản lý CN1 không xếp nhân viên sang CN2, không sửa / xóa người làm cả CN2, không gắn tài khoản chi nhánh khác', async () => {
    const own = ok(await T.api('POST', E, { ...M(), body: { name: `NV ${tag()}` } }))
    denied(await T.api('POST', E, { ...M(), body: { name: `NV ${tag()}`, payBranchId: T.ids.b2 } }))
    denied(await T.api('POST', E, { ...M(), body: { name: `NV ${tag()}`, branchIds: [T.ids.b1, T.ids.b2] } }))
    denied(await T.api('PUT', `${E}/${own.id}`, { ...M(), body: { name: own.name, branchIds: [T.ids.b2] } }))
    ok(await T.api('PUT', `${E}/${own.id}`, { ...M(), body: { name: 'Đổi tên' } }), 200)

    const both = ok(
      await T.api('POST', E, { ...A(), body: { name: `NV 2 CN ${tag()}`, branchIds: [T.ids.b1, T.ids.b2] } }),
    )
    denied(await T.api('PUT', `${E}/${both.id}`, { ...M(), body: { name: both.name } }))
    denied(await T.api('DELETE', `${E}/${both.id}`, M()))

    // Tài khoản chỉ làm ở CN2 → quản lý CN1 không gắn được vào nhân viên CN1 (hoa hồng tính theo tài khoản liên kết).
    const username = `cn2${tag()}`
    const u = ok(
      await T.api('POST', '/api/v1/platform/users', {
        ...A(),
        body: {
          username,
          password: 'mat-khau-8',
          displayName: 'Thu ngân CN2',
          branchRoles: [{ branchId: T.ids.b2, roleId: T.ids.roles['Thu ngân'] }],
        },
      }),
    )
    denied(await T.api('PUT', `${E}/${own.id}`, { ...M(), body: { name: 'Đổi tên', userId: u.id } }))
    ok(
      await T.api('PUT', `${E}/${own.id}`, { ...M(), body: { name: 'Đổi tên', userId: T.ids.cashier } }),
      200,
    )
  })
})

describe('Loại thu khác', () => {
  const S = '/api/v1/sales/surcharge-types'
  const body = (branchIds: string[] | null) => ({ name: `Thu khác ${tag()}`, value: '5000', branchIds })
  it('quản lý CN1 chỉ tạo / sửa loại thu khác của CN1', async () => {
    const own = ok(await T.api('POST', S, { ...M(), body: body([T.ids.b1]) }))
    denied(await T.api('POST', S, { ...M(), body: body(null) }))
    denied(await T.api('PUT', `${S}/${own.id}`, { ...M(), body: body(null) }))
    ok(await T.api('PUT', `${S}/${own.id}`, { ...M(), body: body([T.ids.b1]) }), 200)
    const chain = ok(await T.api('POST', S, { ...A(), body: body(null) }))
    denied(await T.api('PUT', `${S}/${chain.id}`, { ...M(), body: { ...body(null), autoApply: true } }))
  })
})
