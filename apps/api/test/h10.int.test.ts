/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H10 (CR-028 — đối chiếu vòng 8 → 13): danh sách NCC có tổng mua + dòng tổng + lọc nợ / tổng mua (KV-051);
 * danh sách trả hàng lọc khách / loại / người tạo + cột phí trả, cần trả khách (KV-060, KV-045);
 * danh sách trả hàng nhập lọc người tạo + cột tổng SL, NCC cần trả (KV-061).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let adminId: string
let wh: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const SUP = '/api/v1/partners/suppliers'
const PR = '/api/v1/purchasing/purchase-receipts'
const PRT = '/api/v1/purchasing/purchase-returns'
const INV = '/api/v1/sales/invoices'
const RET = '/api/v1/sales/returns'

let seq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9933${String(++seq).padStart(8, '0')}`,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const supplier = async (name: string) =>
  (await T.api('POST', SUP, { ...H(), body: { name } })).body as { id: string; code: string }
const receive = async (supplierId: string, productId: string, qty: string, unitPrice: string) => {
  const r = await cmd('POST', PR, {
    action: 'complete',
    warehouseId: wh,
    supplierId,
    lines: [{ productId, qty, unitPrice }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  adminId = (await q(`SELECT id FROM users WHERE username = 'admin'`))[0].id
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H10' } })).body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
}, 180_000)
afterAll(async () => T?.close())

describe('H10 — nhà cung cấp', () => {
  it('danh sách NCC: tổng mua, tổng mua trừ trả, dòng tổng, lọc nợ / tổng mua, sắp xếp', async () => {
    const a = await supplier('H10 NCC Alpha')
    const b = await supplier('H10 NCC Beta')
    const p = await product('H10 Nước suối', '8000')
    await receive(a.id, p.id, '10', '5000') // 50.000, nợ 50.000
    await receive(b.id, p.id, '4', '5000') // 20.000
    const ret = await cmd('POST', PRT, {
      supplierId: a.id,
      warehouseId: wh,
      lines: [{ productId: p.id, qty: '2', returnPrice: '5000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)

    const r = await T.api('GET', `${SUP}?q=H10 NCC`, H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.total).toBe(2)
    const byId = new Map(r.body.items.map((x: any) => [x.id, x]))
    expect(byId.get(a.id)).toMatchObject({ totalPurchased: '50000', totalNet: '40000', debt: '40000' })
    expect(byId.get(b.id)).toMatchObject({ totalPurchased: '20000', totalNet: '20000', debt: '20000' })
    expect((byId.get(a.id) as any).createdAt).toMatch(/^\d{4}-/)
    expect(r.body.sums).toEqual({ debt: '60000', totalPurchased: '70000', totalNet: '60000' })

    const f1 = await T.api('GET', `${SUP}?q=H10 NCC&purchasedFrom=30000`, H())
    expect(f1.body.items.map((x: any) => x.id)).toEqual([a.id])
    expect(f1.body.total).toBe(1)
    const f2 = await T.api('GET', `${SUP}?q=H10 NCC&debtTo=25000`, H())
    expect(f2.body.items.map((x: any) => x.id)).toEqual([b.id])

    const byName = await T.api('GET', `${SUP}?q=H10 NCC&sort=name`, H())
    expect(byName.body.items.map((x: any) => x.id)).toEqual([a.id, b.id])
    const byCreated = await T.api('GET', `${SUP}?q=H10 NCC&sort=created`, H())
    expect(byCreated.body.items.map((x: any) => x.id)).toEqual([b.id, a.id])

    // Chi tiết NCC cũng có tổng mua.
    expect((await T.api('GET', `${SUP}/${a.id}`, H())).body.totalPurchased).toBe('50000')
    // Phân trang theo vị trí: limit 1 → trang 2 ra NCC còn lại, không có tổng.
    const p1 = await T.api('GET', `${SUP}?q=H10 NCC&limit=1`, H())
    const p2 = await T.api(
      'GET',
      `${SUP}?q=H10 NCC&limit=1&cursor=${encodeURIComponent(p1.body.nextCursor)}`,
      H(),
    )
    expect([p1.body.items[0].id, p2.body.items[0].id].sort()).toEqual([a.id, b.id].sort())
    expect(p2.body.total).toBeUndefined()
    expect(p2.body.nextCursor).toBeNull()
    await assertInvariants(T.t.pool)
  })

  it('danh sách trả hàng nhập: lọc người tạo, cột tổng SL / số mặt hàng / NCC cần trả', async () => {
    const s = await supplier('H10 NCC Gamma')
    const p1 = await product('H10 Mì gói', '5000')
    const p2 = await product('H10 Bánh quy', '15000')
    await receive(s.id, p1.id, '10', '3000')
    await receive(s.id, p2.id, '10', '10000')
    const r = await cmd('POST', PRT, {
      supplierId: s.id,
      warehouseId: wh,
      lines: [
        { productId: p1.id, qty: '3', returnPrice: '3000' },
        { productId: p2.id, qty: '1.5', returnPrice: '10000' },
      ],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const list = await T.api('GET', `${PRT}?supplierId=${s.id}&createdBy=${adminId}`, H())
    expect(list.status, JSON.stringify(list.body)).toBe(200)
    expect(list.body.items).toHaveLength(1)
    expect(list.body.items[0]).toMatchObject({
      totalQty: '4.5',
      itemCount: 2,
      totalReturn: '24000',
      payable: '24000',
      createdByName: expect.any(String),
    })
    const other = await T.api('GET', `${PRT}?supplierId=${s.id}&createdBy=${randomUUID()}`, H())
    expect(other.body.items).toHaveLength(0)
  })
})

describe('H10 — trả hàng', () => {
  it('lọc theo khách, loại trả, người tạo; cột phí trả hàng + cần trả khách', async () => {
    const p = await product('H10 Sữa hộp', '30000')
    const s = await supplier('H10 NCC Sữa')
    await receive(s.id, p.id, '20', '20000')
    const c = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Khách H10', phone: '0912000010' },
      })
    ).body
    const quote = (
      await T.api('POST', `${INV}/quote`, {
        ...H(),
        body: { lines: [{ productId: p.id, qty: '3' }], customerId: c.id },
      })
    ).body
    const inv = await cmd('POST', INV, {
      lines: [{ productId: p.id, qty: '3' }],
      customerId: c.id,
      payments: [{ method: 'CASH', amount: quote.payable }],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)
    const l = (await T.api('GET', `${INV}/${inv.body.docId}/returnable`, H())).body.lines[0]
    const byInv = await cmd('POST', RET, {
      invoiceId: inv.body.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '2' }],
      returnFee: '5000',
    })
    expect(byInv.status, JSON.stringify(byInv.body)).toBe(201)
    const quick = await cmd('POST', RET, { lines: [{ productId: p.id, qty: '1', unitPrice: '30000' }] })
    expect(quick.status, JSON.stringify(quick.body)).toBe(201)

    const mine = await T.api('GET', `${RET}?customerId=${c.id}`, H())
    expect(mine.status, JSON.stringify(mine.body)).toBe(200)
    expect(mine.body.items).toHaveLength(1)
    expect(mine.body.items[0]).toMatchObject({
      type: 'BY_INVOICE',
      totalReturn: '60000',
      returnFee: '5000',
      payable: '55000',
      createdByName: expect.any(String),
    })
    const quickOnly = await T.api('GET', `${RET}?type=QUICK&q=${quick.body.code}`, H())
    expect(quickOnly.body.items.map((x: any) => x.code)).toEqual([quick.body.code])
    const none = await T.api('GET', `${RET}?customerId=${c.id}&type=QUICK`, H())
    expect(none.body.items).toHaveLength(0)
    const byUser = await T.api('GET', `${RET}?customerId=${c.id}&createdBy=${adminId}`, H())
    expect(byUser.body.items).toHaveLength(1)
    expect((await T.api('GET', `${RET}?type=WRONG`, H())).status).toBe(400)
    await assertInvariants(T.t.pool)
  })
})
