/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Gói 3 (CR-021) — tích điểm / đổi điểm: tích theo tiền khách trả (hàng không tích điểm bỏ qua, phần trả bằng điểm không tích),
 * đổi điểm kiểm đủ điểm sau khi khóa, trả hàng trừ lại điểm theo dòng, hủy hóa đơn đảo điểm, khách lẻ không điểm (QĐ-13).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let sup: string
let catId: string
let cust: any
let A: any
let N: any
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const points = async () =>
  (await T.api('GET', `/api/v1/partners/customers/${cust.id}`, H())).body.points as string

let pSeq = 0
const product = async (name: string, price: string, extra: Record<string, unknown> = {}) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9933${String(++pSeq).padStart(8, '0')}`,
      ...extra,
    },
  })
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
const settings = (items: Record<string, unknown>) =>
  T.api('PUT', '/api/v1/platform/settings', {
    ...H(),
    body: Object.entries(items).map(([key, value]) => ({ scope: 'SYSTEM', key, value })),
  })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm tích điểm' } }))
    .body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC tích điểm' } })).body
    .id
  A = await product('Gạo tích điểm', '25000')
  N = await product('Thuốc lá không tích', '30000', { isRewardPoint: false })
  await receive(A.id, '100', '20000')
  await receive(N.id, '100', '25000')
  cust = (
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { name: 'Chị Hoa', phone: '0912000333' },
    })
  ).body
  const s = await settings({
    loyalty_enabled: true,
    loyalty_earn_amount: 10000,
    loyalty_redeem_enabled: true,
    loyalty_point_value: 1000,
    loyalty_redeem_min_points: 5,
  })
  expect(s.status, JSON.stringify(s.body)).toBe(200)
}, 180_000)
afterAll(async () => T?.close())

describe('Gói 3 — tích điểm / đổi điểm', () => {
  let inv1: string
  it('tích: 4 × 25.000 = 100.000 → 10 điểm; hàng không tích điểm bỏ qua; khách lẻ không điểm', async () => {
    const r = await cmd('POST', INV, {
      customerId: cust.id,
      lines: [
        { productId: A.id, qty: '4' },
        { productId: N.id, qty: '1' },
      ],
      payments: [{ method: 'CASH', amount: '130000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    inv1 = r.body.docId
    const d = (await T.api('GET', `${INV}/${inv1}`, H())).body
    expect(d.pointsEarned).toBe('10')
    expect(d.lines.map((l: any) => l.pointsEarned)).toEqual(['10', '0'])
    expect(await points()).toBe('10')
    const walkin = await cmd('POST', INV, {
      lines: [{ productId: A.id, qty: '1' }],
      payments: [{ method: 'CASH', amount: '25000' }],
    })
    expect((await T.api('GET', `${INV}/${walkin.body.docId}`, H())).body.pointsEarned).toBe('0')
    await check()
  })

  it('đổi điểm: dưới tối thiểu / quá số dư bị chặn; đổi 8 điểm = 8.000đ, phần đổi không tích', async () => {
    const few = await cmd('POST', INV, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      payments: [
        { method: 'POINTS', amount: '0', points: '3' },
        { method: 'CASH', amount: '22000' },
      ],
    })
    expect(few.status).toBe(400)
    const over = await cmd('POST', INV, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      payments: [
        { method: 'POINTS', amount: '0', points: '12' },
        { method: 'CASH', amount: '13000' },
      ],
    })
    expect(over.status).toBe(422)
    expect(over.body.code).toBe('POINTS_NOT_ENOUGH')
    const walkin = await cmd('POST', INV, {
      lines: [{ productId: A.id, qty: '1' }],
      payments: [
        { method: 'POINTS', amount: '0', points: '5' },
        { method: 'CASH', amount: '20000' },
      ],
    })
    expect(walkin.status).toBe(400)

    // 2 × 25.000 = 50.000: 8 điểm (8.000đ) + tiền mặt 42.000 → tích theo 42.000 = 4 điểm.
    const r = await cmd('POST', INV, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '2' }],
      payments: [
        { method: 'POINTS', amount: '0', points: '8' },
        { method: 'CASH', amount: '42000' },
      ],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d).toMatchObject({ pointsUsed: '8', pointsEarned: '4' })
    expect(d.totals).toMatchObject({ paid: '50000', debt: '0' })
    expect(d.payments.find((p: any) => p.method === 'POINTS')).toMatchObject({ amount: '8000', fundId: null })
    expect(await points()).toBe('6') // 10 − 8 + 4
    await check()

    // Hủy → đảo cả điểm đổi lẫn điểm tích.
    const c = await cmd('POST', `${INV}/${r.body.docId}/cancel`, { reason: 'Khách đổi ý' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await points()).toBe('10')
    await check()
  })

  it('trả hàng trừ lại điểm theo dòng (trả 2 / 4 → trừ 5 điểm); lịch sử điểm', async () => {
    const line = (await T.api('GET', `${INV}/${inv1}`, H())).body.lines[0]
    const r = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: inv1,
      lines: [{ invoiceLineId: line.id, qty: '2' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await points()).toBe('5')
    const h = await T.api('GET', `/api/v1/partners/customers/${cust.id}/points`, H())
    expect(h.status, JSON.stringify(h.body)).toBe(200)
    expect(h.body.items[0]).toMatchObject({
      pointsChange: '-5',
      balanceAfter: '5',
      reason: 'Trả hàng — trừ điểm',
    })
    expect(h.body.items.some((x: any) => x.isReversal)).toBe(true)
    await check()
  })

  it('tắt tích điểm → hóa đơn mới không tích', async () => {
    await settings({ loyalty_enabled: false })
    const r = await cmd('POST', INV, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '4' }],
      payments: [{ method: 'CASH', amount: '100000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await points()).toBe('5')
    await check()
  })
})
