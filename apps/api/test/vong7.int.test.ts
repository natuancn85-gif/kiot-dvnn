/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Vòng 7 (điểm không khớp còn lại — CR-027): form hàng có trọng lượng + vị trí theo chi nhánh, dòng tổng tồn ở danh sách hàng,
 * danh sách hóa đơn lọc nhiều chi nhánh (quyền xét theo từng chi nhánh).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const P = '/api/v1/catalog/products'
const INV = '/api/v1/sales/invoices'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm vòng 7' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

describe('Vòng 7 — hàng hóa', () => {
  it('lưu trọng lượng + vị trí; vị trí trả theo chi nhánh đang làm', async () => {
    const sh1 = (await T.api('POST', '/api/v1/catalog/shelves', { ...H(), body: { name: 'Kệ A1' } })).body.id
    const sh2 = (await T.api('POST', '/api/v1/catalog/shelves', { ...H(), body: { name: 'Kệ B2' } })).body.id
    const r = await T.api('POST', P, {
      ...H(),
      body: {
        categoryId: catId,
        unitName: 'Gói',
        name: 'Hàng vòng 7',
        basePrice: '10000',
        weight: '250',
        shelfIds: [sh1],
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.weight).toBe('250.0000')
    expect(r.body.shelfIds).toEqual([sh1])
    // Chi nhánh 2 đặt vị trí khác → mỗi chi nhánh thấy vị trí của mình.
    const p2 = await T.api('PUT', `${P}/${r.body.id}`, {
      ...H({ branch: T.ids.b2 }),
      body: { categoryId: catId, unitName: 'Gói', name: 'Hàng vòng 7', basePrice: '10000', shelfIds: [sh2] },
    })
    expect(p2.status, JSON.stringify(p2.body)).toBe(200)
    expect(p2.body.shelfIds).toEqual([sh2])
    expect((await T.api('GET', `${P}/${r.body.id}`, H())).body.shelfIds).toEqual([sh1])
    // CR-056: xóa vị trí có ghi lịch sử thao tác; xóa vị trí / thương hiệu không có → báo không tìm thấy.
    expect((await T.api('DELETE', `/api/v1/catalog/shelves/${sh2}`, H())).status).toBe(204)
    const log = await q(
      `SELECT before FROM audit_logs WHERE entity_type = 'shelf' AND entity_id = $1 AND action = 'DELETE'`,
      [sh2],
    )
    expect(log.length).toBe(1)
    expect(log[0].before).toMatchObject({ name: 'Kệ B2', products: 1 })
    expect((await T.api('DELETE', `/api/v1/catalog/shelves/${sh2}`, H())).status).toBe(404)
    expect((await T.api('DELETE', `/api/v1/catalog/brands/${sh2}`, H())).status).toBe(404)
    const br = (await T.api('POST', '/api/v1/catalog/brands', { ...H(), body: { name: 'Hiệu xóa thử' } }))
      .body.id
    expect((await T.api('DELETE', `/api/v1/catalog/brands/${br}`, H())).status).toBe(204)
    const blog = await q(
      `SELECT before FROM audit_logs WHERE entity_type = 'brand' AND entity_id = $1 AND action = 'DELETE'`,
      [br],
    )
    expect(blog[0].before).toMatchObject({ name: 'Hiệu xóa thử' })
    expect((await T.api('DELETE', `/api/v1/catalog/brands/${br}`, H())).status).toBe(404)
    // CR-056: tạo vị trí / đổi tên thương hiệu có lịch sử; thương hiệu đang dùng → câu chặn chỉ cách làm; thương hiệu đã xóa không gắn được.
    expect(
      (
        await q(
          `SELECT 1 FROM audit_logs WHERE entity_type = 'shelf' AND entity_id = $1 AND action = 'CREATE'`,
          [sh1],
        )
      ).length,
    ).toBe(1)
    const br2 = (await T.api('POST', '/api/v1/catalog/brands', { ...H(), body: { name: 'Hiệu A' } })).body.id
    expect(
      (await T.api('PUT', `/api/v1/catalog/brands/${br2}`, { ...H(), body: { name: 'Hiệu B' } })).status,
    ).toBe(200)
    const ulog = await q(
      `SELECT before, after FROM audit_logs WHERE entity_type = 'brand' AND entity_id = $1 AND action = 'UPDATE'`,
      [br2],
    )
    expect(ulog[0]).toMatchObject({ before: { name: 'Hiệu A' }, after: { name: 'Hiệu B' } })
    const withBrand = { categoryId: catId, unitName: 'Gói', name: 'Hàng có hiệu', basePrice: '10000' }
    const pb = await T.api('POST', P, { ...H(), body: { ...withBrand, brandId: br2 } })
    expect(pb.status, JSON.stringify(pb.body)).toBe(201)
    const inUse = await T.api('DELETE', `/api/v1/catalog/brands/${br2}`, H())
    expect(inUse.body.code).toBe('ENTITY_IN_USE')
    expect(inUse.body.message).toContain('lọc theo thương hiệu')
    const dead = await T.api('POST', P, {
      ...H(),
      body: { ...withBrand, name: 'Hàng hiệu đã xóa', brandId: br },
    })
    expect(dead.status).toBe(400)
    expect(dead.body.message).toContain('vừa bị xóa')
    expect((await T.api('GET', `${P}/${r.body.id}`, H({ branch: T.ids.b2 }))).body.shelfIds).toEqual([])
  })

  it('danh sách hàng trả dòng tổng tồn (đơn vị cơ bản) theo bộ lọc', async () => {
    const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const cat = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm tổng tồn' } })
    ).body.id
    const mk = async (name: string) =>
      (
        await T.api('POST', P, {
          ...H(),
          body: { categoryId: cat, unitName: 'Cái', name, basePrice: '5000' },
        })
      ).body
    const a = await mk('Tổng tồn A')
    const b = await mk('Tổng tồn B')
    const st = await cmd('POST', '/api/v1/inventory/stocktakes', {
      action: 'complete',
      warehouseId: wh,
      isOpening: true,
      lines: [
        { productId: a.id, actualQty: '7', openingUnitCost: '1000' },
        { productId: b.id, actualQty: '5.5', openingUnitCost: '1000' },
      ],
    })
    expect(st.status, JSON.stringify(st.body)).toBe(201)
    const l = (await T.api('GET', `${P}?categoryId=${cat}&withTotal=true`, H())).body
    expect(l.total).toBe(2)
    expect(l.sums).toEqual({ onHand: '12.5' })
    // Chi nhánh 2 chưa có tồn.
    const l2 = (await T.api('GET', `${P}?categoryId=${cat}&withTotal=true`, H({ branch: T.ids.b2 }))).body
    expect(l2.sums).toEqual({ onHand: '0' })
    await assertInvariants(T.t.pool)
  })
})

describe('Vòng 7 — hóa đơn nhiều chi nhánh', () => {
  it('lọc theo danh sách chi nhánh / all; trả tên chi nhánh; tổng cộng đủ', async () => {
    const svc = (
      await T.api('POST', P, {
        ...H(),
        body: {
          categoryId: catId,
          type: 'SERVICE',
          unitName: 'Lần',
          name: 'Dịch vụ vòng 7',
          basePrice: '20000',
        },
      })
    ).body
    const sell = async (branch: string) => {
      const r = await cmd(
        'POST',
        INV,
        { lines: [{ productId: svc.id, qty: '1' }], payments: [{ method: 'CASH', amount: '20000' }] },
        { branch },
      )
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body.docId as string
    }
    const i1 = await sell(T.ids.b1)
    const i2 = await sell(T.ids.b2)
    const own = (await T.api('GET', INV, H())).body
    expect(own.items.map((x: any) => x.id)).toContain(i1)
    expect(own.items.map((x: any) => x.id)).not.toContain(i2)
    const both = (await T.api('GET', `${INV}?branchIds=${T.ids.b1},${T.ids.b2}`, H())).body
    const ids = both.items.map((x: any) => x.id)
    expect(ids).toEqual(expect.arrayContaining([i1, i2]))
    expect(both.total).toBe(own.total + 1)
    const row2 = both.items.find((x: any) => x.id === i2)
    expect(row2.branchId).toBe(T.ids.b2)
    expect(row2.branchName).toBeTruthy()
    const all = (await T.api('GET', `${INV}?branchIds=all`, H())).body
    expect(all.total).toBe(both.total)
    const only2 = (await T.api('GET', `${INV}?branchIds=${T.ids.b2}`, H())).body
    expect(only2.items.map((x: any) => x.id)).toEqual([i2])
    expect(only2.sums.total).toBe('20000')
  })

  it('chi nhánh không thuộc người dùng: chọn đích danh → lỗi; `all` bỏ qua', async () => {
    const member = await q(`SELECT branch_id FROM user_branch_roles WHERE user_id = $1`, [T.ids.cashier])
    const outside = [T.ids.b1, T.ids.b2].find((b) => !member.some((m) => m.branch_id === b))
    const inside = member[0].branch_id as string
    const tok = await T.token('thungan')
    if (outside) {
      const r = await T.api('GET', `${INV}?branchIds=${outside}`, { token: tok, branch: inside })
      expect(r.status).toBe(403)
    }
    const r = await T.api('GET', `${INV}?branchIds=all`, { token: tok, branch: inside })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.items.every((x: any) => member.some((m) => m.branch_id === x.branchId))).toBe(true)
  })
})
