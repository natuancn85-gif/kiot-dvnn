/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Gói 4 (CR-022) — hàng combo: tạo / sửa combo ở danh mục (thành phần, kiểm lỗi), tồn = số combo ráp được, giá vốn = Σ thành phần,
 * bán combo xuất kho theo thành phần, trả hàng nhập lại thành phần, xóa thành phần đang trong combo bị chặn.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const P = '/api/v1/catalog/products'
const INV = '/api/v1/sales/invoices'

let pSeq = 0
const create = (body: Record<string, unknown>) =>
  T.api('POST', P, {
    ...H(),
    body: { categoryId: catId, unitName: 'Cái', barcode: `9944${String(++pSeq).padStart(8, '0')}`, ...body },
  })
const product = async (name: string, price: string, extra: Record<string, unknown> = {}) => {
  const r = await create({ name, basePrice: price, ...extra })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const receive = async (productId: string, qty: string, unitPrice: string) => {
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId, qty, unitPrice }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}
const onHand = async (productId: string) =>
  (
    await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  )[0]?.onHand.toString() ?? '0'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm combo' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC combo' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('Gói 4 — hàng combo', () => {
  let beer: any
  let nuts: any
  let combo: any
  it('tạo combo: kiểm thành phần (trống, trùng, combo lồng combo); tồn + giá vốn tính từ thành phần', async () => {
    beer = await product('Bia lon combo', '15000')
    nuts = await product('Đậu phộng combo', '10000')
    await receive(beer.id, '20', '10000')
    await receive(nuts.id, '5', '6000')
    const empty = await create({ name: 'Combo rỗng', type: 'COMBO', basePrice: '1' })
    expect(empty.status).toBe(400)
    const dup = await create({
      name: 'Combo trùng',
      type: 'COMBO',
      basePrice: '1',
      components: [
        { productId: beer.id, quantity: '1' },
        { productId: beer.id, quantity: '2' },
      ],
    })
    expect(dup.status).toBe(400)
    combo = await product('Combo nhậu', '50000', {
      type: 'COMBO',
      components: [
        { productId: beer.id, quantity: '3' },
        { productId: nuts.id, quantity: '1' },
      ],
    })
    expect(combo.components.map((c: any) => [c.code, c.quantity])).toEqual(
      [
        [beer.code, '3'],
        [nuts.code, '1'],
      ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
    )
    const nested = await create({
      name: 'Combo lồng',
      type: 'COMBO',
      basePrice: '1',
      components: [{ productId: combo.id, quantity: '1' }],
    })
    expect(nested.status).toBe(400)
    const got = (await T.api('GET', `${P}/${combo.id}`, H())).body
    // Bia 20 / 3 = 6, đậu 5 / 1 = 5 → ráp được 5 combo; giá vốn 3 × 10.000 + 6.000.
    expect(got).toMatchObject({ type: 'COMBO', onHand: '5', cost: '36000' })
  })

  it('bán combo trừ kho thành phần; trả 1 combo nhập lại thành phần; sửa định mức không đổi hóa đơn cũ', async () => {
    const r = await cmd('POST', INV, {
      lines: [{ productId: combo.id, qty: '2' }],
      payments: [{ method: 'CASH', amount: '100000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await onHand(beer.id)).toBe('14')
    expect(await onHand(nuts.id)).toBe('3')
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: r.body.docId,
      lines: [{ invoiceLineId: d.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '50000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    expect(await onHand(beer.id)).toBe('17')
    expect(await onHand(nuts.id)).toBe('4')
    const upd = await T.api('PUT', `${P}/${combo.id}`, {
      ...H(),
      body: {
        name: 'Combo nhậu',
        categoryId: catId,
        basePrice: '55000',
        components: [{ productId: beer.id, quantity: '4' }],
      },
    })
    expect(upd.status, JSON.stringify(upd.body)).toBe(200)
    expect(upd.body.components).toHaveLength(1)
    const d2 = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d2.lines[0].components.map((c: any) => c.qtyBase).sort()).toEqual(['2', '6'])
    await check()
  })

  it('xóa hàng đang nằm trong combo bị chặn; đổi loại combo ↔ hàng thường bị chặn', async () => {
    const del = await T.api('DELETE', `${P}/${beer.id}`, H())
    expect(del.status).toBe(400)
    expect(del.body.message).toMatch(/combo/)
    const toGoods = await T.api('PUT', `${P}/${combo.id}`, {
      ...H(),
      body: { name: 'Combo nhậu', type: 'GOODS', categoryId: catId, basePrice: '55000' },
    })
    expect(toGoods.status).toBe(400)
  })
})
