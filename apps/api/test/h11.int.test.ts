/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H11 (CR-029 — đối chiếu vòng 8 → 13, đợt 2): kiểm kho / xuất hủy lọc người tạo (KV-058, KV-059), tồn + giá vốn dòng phiếu
 * (`/inventory/stock-hints`), chuyển hàng có SL nhận / người tạo / lọc theo ngày nhận (KV-062), đặt hàng nhiều trạng thái + số ngày chờ
 * + mã hóa đơn (KV-063), bảng giá có tồn + giá nhập cuối (KV-055).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let adminId: string
let w1: string
let w2: string
let catId: string
let sup: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)

let seq = 0
const product = async (name: string, price = '20000', extra: Record<string, unknown> = {}) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9944${String(++seq).padStart(8, '0')}`,
      ...extra,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const receive = async (productId: string, qty: string, unitPrice: string) => {
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: w1,
    supplierId: sup,
    lines: [{ productId, qty, unitPrice }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  adminId = (await q(`SELECT id FROM users WHERE username = 'admin'`))[0].id
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H11' } })).body.id
  w1 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  w2 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC H11' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('H11 — kho', () => {
  it('stock-hints: tồn + giá vốn theo đơn vị của hàng (đơn vị lớn quy đổi)', async () => {
    const p = await product('H11 Bia lon', '12000', {
      units: [{ unitName: 'Thùng', conversionValue: '24', basePrice: '280000' }],
    })
    const box = (await q(`SELECT id FROM products WHERE master_unit_id = $1`, [p.id]))[0].id
    await receive(p.id, '48', '10000')
    const r = await T.api('GET', `/api/v1/inventory/stock-hints?ids=${p.id},${box}`, H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const by = new Map(r.body.items.map((x: any) => [x.productId, x]))
    expect(by.get(p.id)).toEqual({ productId: p.id, onHand: '48', unitCost: '10000' })
    expect(by.get(box)).toEqual({ productId: box, onHand: '2', unitCost: '240000' })
    expect((await T.api('GET', `/api/v1/inventory/stock-hints?ids=abc`, H())).status).toBe(400)
  })

  it('kiểm kho + xuất hủy: lọc người tạo, trả tên người tạo / người kiểm', async () => {
    const p = await product('H11 Nước ngọt')
    await receive(p.id, '10', '8000')
    const st = await cmd('POST', '/api/v1/inventory/stocktakes', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId: p.id, actualQty: '9' }],
    })
    expect(st.status, JSON.stringify(st.body)).toBe(201)
    const list = await T.api(
      'GET',
      `/api/v1/inventory/stocktakes?q=${st.body.code}&createdBy=${adminId}`,
      H(),
    )
    expect(list.body.items).toHaveLength(1)
    expect(list.body.items[0].createdByName).toEqual(expect.any(String))
    expect(list.body.items[0]).toHaveProperty('countedByName')
    const none = await T.api(
      'GET',
      `/api/v1/inventory/stocktakes?q=${st.body.code}&createdBy=${randomUUID()}`,
      H(),
    )
    expect(none.body.items).toHaveLength(0)

    const reason = (await T.api('GET', '/api/v1/inventory/disposal-reasons', H())).body.items[0].id
    const xh = await cmd('POST', '/api/v1/inventory/disposals', {
      action: 'complete',
      warehouseId: w1,
      categoryId: reason,
      lines: [{ productId: p.id, qty: '1' }],
    })
    expect(xh.status, JSON.stringify(xh.body)).toBe(201)
    const xl = await T.api(
      'GET',
      `/api/v1/inventory/disposals?q=${xh.body.code}&createdBy=${adminId}&handledBy=${adminId}`,
      H(),
    )
    expect(xl.body.items).toHaveLength(1)
    expect(xl.body.items[0].createdByName).toEqual(expect.any(String))
    const xn = await T.api(
      'GET',
      `/api/v1/inventory/disposals?q=${xh.body.code}&handledBy=${randomUUID()}`,
      H(),
    )
    expect(xn.body.items).toHaveLength(0)
    await assertInvariants(T.t.pool)
  })

  it('chuyển hàng: SL nhận, số mặt hàng, người tạo / nhận; lọc người tạo, theo ngày nhận', async () => {
    const p = await product('H11 Dầu ăn')
    await receive(p.id, '10', '30000')
    const t = await cmd('POST', '/api/v1/inventory/transfers', {
      action: 'send',
      fromWarehouseId: w1,
      toWarehouseId: w2,
      lines: [{ productId: p.id, qty: '3' }],
    })
    expect(t.status, JSON.stringify(t.body)).toBe(201)
    const before = await T.api('GET', `/api/v1/inventory/transfers?q=${t.body.code}`, H())
    expect(before.body.items[0]).toMatchObject({
      totalQty: '3',
      receivedQty: '0',
      itemCount: 1,
      receivedByName: null,
    })
    const rcv = await cmd(
      'POST',
      `/api/v1/inventory/transfers/${t.body.docId}/receive`,
      {},
      { branch: T.ids.b2 },
    )
    expect(rcv.status, JSON.stringify(rcv.body)).toBe(200)
    const after = await T.api('GET', `/api/v1/inventory/transfers?q=${t.body.code}&createdBy=${adminId}`, H())
    expect(after.body.items[0]).toMatchObject({
      receivedQty: '3',
      createdByName: expect.any(String),
      receivedByName: expect.any(String),
    })
    const today = (await q(`SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS d`))[0].d
    const byRecv = await T.api(
      'GET',
      `/api/v1/inventory/transfers?q=${t.body.code}&dateBy=received&from=${today}&to=${today}`,
      H(),
    )
    expect(byRecv.body.items).toHaveLength(1)
    const old = await T.api(
      'GET',
      `/api/v1/inventory/transfers?q=${t.body.code}&dateBy=received&from=2020-01-01&to=2020-01-02`,
      H(),
    )
    expect(old.body.items).toHaveLength(0)
    await assertInvariants(T.t.pool)
  })
})

describe('H11 — đặt hàng, bảng giá', () => {
  it('đặt hàng: nhiều trạng thái, số ngày chờ, SĐT, mã hóa đơn', async () => {
    const p = await product('H11 Gạo', '50000')
    await receive(p.id, '20', '40000')
    const cust = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Khách H11', phone: '0912000011' },
      })
    ).body
    const mk = async () => {
      const r = await cmd('POST', '/api/v1/sales/orders', {
        customerId: cust.id,
        lines: [{ productId: p.id, qty: '2' }],
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body
    }
    const o1 = await mk()
    const o2 = await mk()
    const inv = await cmd('POST', '/api/v1/sales/invoices', {
      orderId: o2.docId,
      customerId: cust.id,
      lines: [{ productId: p.id, qty: '1' }],
      payments: [{ method: 'CASH', amount: '50000' }],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)
    const L = (st: string) => T.api('GET', `/api/v1/sales/orders?customerId=${cust.id}&status=${st}`, H())
    const all = (await L('OPEN_ONLY,DELIVERING')).body
    expect(all.map((x: any) => x.id).sort()).toEqual([o1.docId, o2.docId].sort())
    const delivering = (await L('DELIVERING')).body
    expect(delivering.map((x: any) => x.id)).toEqual([o2.docId])
    expect(delivering[0]).toMatchObject({ waitDays: 0, phone: '0912000011', invoiceCodes: inv.body.code })
    const tam = (await L('OPEN_ONLY')).body
    expect(tam.map((x: any) => x.id)).toEqual([o1.docId])
    expect((await L('COMPLETED,CANCELLED')).body).toHaveLength(0)
    expect((await L('WRONG')).status).toBe(400)
    await assertInvariants(T.t.pool)
  })

  it('bảng giá: tồn chi nhánh + giá nhập cuối (có quyền giá vốn), lọc nhóm hàng', async () => {
    const cat2 = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H11 giá' } })
    ).body.id
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'H11 Đường', categoryId: cat2, unitName: 'Gói', basePrice: '25000' },
      })
    ).body
    await receive(p.id, '5', '18000')
    await receive(p.id, '5', '20000')
    const r = await T.api('GET', `/api/v1/catalog/price-books/GENERAL/items?categoryId=${cat2}`, H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.items).toHaveLength(1)
    expect(r.body.items[0]).toMatchObject({
      productId: p.id,
      onHand: '10',
      cost: '19000',
      lastPurchasePrice: '20000',
    })
  })
})
