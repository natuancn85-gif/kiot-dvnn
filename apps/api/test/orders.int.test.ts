/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Gói 5 (CR-023, KV-018, QĐ-06) — đặt hàng khách + tiền cọc: lập phiếu đặt thu cọc (phiếu thu vào quỹ), hóa đơn từ phiếu đặt tự trừ
 * cọc + cộng SL đã giao (giao một phần → "Đang giao", giao đủ → hoàn thành), hủy hóa đơn trả lại cọc / SL cho phiếu đặt,
 * hủy phiếu đặt trả cọc (phiếu đảo), chặn hủy khi đã giao, kết thúc khi còn cọc bị chặn. Bất biến 14 sau mỗi kịch bản.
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
let B: any
let bank: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const O = '/api/v1/sales/orders'
const INV = '/api/v1/sales/invoices'

let pSeq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      categoryId: catId,
      unitName: 'Cái',
      barcode: `9955${String(++pSeq).padStart(8, '0')}`,
      name,
      basePrice: price,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const depositVouchers = (orderId: string) =>
  q(
    `SELECT direction, amount::text, reverses_voucher_id FROM cash_vouchers WHERE source_doc_type = 'DH' AND source_doc_id = $1 ORDER BY seq`,
    [orderId],
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm đặt hàng' } }))
    .body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC đặt hàng' } })).body
    .id
  A = await product('Nước mắm đặt', '50000')
  B = await product('Dầu ăn đặt', '40000')
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [
      { productId: A.id, qty: '50', unitPrice: '30000' },
      { productId: B.id, qty: '50', unitPrice: '25000' },
    ],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  bank = (
    await q(
      `SELECT f.id FROM cash_funds f JOIN cash_fund_branches b ON b.fund_id = f.id WHERE f.type <> 'CASH' AND b.branch_id = $1 LIMIT 1`,
      [T.ids.b1],
    )
  )[0].id
  cust = (
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { name: 'Anh Đặt', phone: '0912000555' },
    })
  ).body
}, 180_000)
afterAll(async () => T?.close())

describe('Gói 5 — đặt hàng + tiền cọc', () => {
  let order: any
  it('lập phiếu đặt có cọc: phiếu thu cọc vào quỹ, không đổi tồn / công nợ; khách lẻ không cọc được', async () => {
    const walkin = await cmd('POST', O, {
      lines: [{ productId: A.id, qty: '1' }],
      deposit: { method: 'CASH', amount: '10000' },
    })
    expect(walkin.status).toBe(400)
    const over = await cmd('POST', O, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      deposit: { method: 'CASH', amount: '60000' },
    })
    expect(over.status).toBe(400)
    const key = randomUUID()
    const r = await cmd(
      'POST',
      O,
      {
        customerId: cust.id,
        lines: [
          { productId: A.id, qty: '2' },
          { productId: B.id, qty: '3', unitPrice: '40000' },
        ],
        expectedAt: '2026-12-10T03:00:00.000Z',
        receiverName: 'Anh Đặt',
        deposit: { method: 'CASH', amount: '100000' },
      },
      {},
      key,
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^DH/)
    // Gửi lại cùng khóa → kết quả cũ, không thu cọc 2 lần.
    const again = await cmd(
      'POST',
      O,
      { customerId: cust.id, lines: [{ productId: A.id, qty: '1' }] },
      {},
      key,
    )
    expect(again.body.docId).toBe(r.body.docId)
    order = (await T.api('GET', `${O}/${r.body.docId}`, H())).body
    expect(order.total).toBe('220000')
    expect(order.deposit).toBe('100000')
    expect(order.state).toBe('OPEN')
    expect(await depositVouchers(order.id)).toEqual([
      { direction: 'IN', amount: '100000.00', reverses_voucher_id: null },
    ])
    const debt = await q(`SELECT debt::text FROM customer_stats WHERE customer_id = $1`, [cust.id])
    expect(debt[0]?.debt ?? '0').toMatch(/^0(\.00)?$/)
    await check()
  })

  let inv1: string
  it('hóa đơn giao một phần: tự trừ cọc (≤ số cần trả), SL đã giao, "Đang giao"; không hủy được phiếu đặt', async () => {
    const wrong = await cmd('POST', INV, {
      orderId: order.id,
      lines: [{ productId: A.id, qty: '1' }],
      payments: [],
    })
    expect(wrong.status).toBe(400) // khác khách
    const r = await cmd('POST', INV, {
      orderId: order.id,
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      payments: [],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    inv1 = r.body.docId
    const inv = await q(`SELECT total::text, paid::text, order_id FROM invoices WHERE id = $1`, [inv1])
    expect(inv[0]).toEqual({ total: '50000.00', paid: '50000.00', order_id: order.id })
    const pays = await q(`SELECT method, amount::text, fund_id FROM invoice_payments WHERE invoice_id = $1`, [
      inv1,
    ])
    expect(pays).toEqual([{ method: 'DEPOSIT', amount: '50000.00', fund_id: null }])
    order = (await T.api('GET', `${O}/${order.id}`, H())).body
    expect(order.state).toBe('DELIVERING')
    expect(order.depositUsed).toBe('50000')
    expect(order.lines.find((l: any) => l.productId === A.id).deliveredQty).toBe('1')
    expect(order.invoices).toHaveLength(1)
    const c = await cmd('POST', `${O}/${order.id}/cancel`, { reason: 'thử' })
    expect(c.status).toBe(422)
    const f = await T.api('POST', `${O}/${order.id}/finish`, H())
    expect(f.status).toBe(400) // còn 50.000 cọc chưa trừ
    await check()
  })

  it('hủy hóa đơn → cọc + SL đã giao trả lại phiếu đặt; hóa đơn giao nốt → dùng hết cọc, phiếu đặt hoàn thành', async () => {
    const c = await cmd('POST', `${INV}/${inv1}/cancel`, { reason: 'khách đổi ý' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    order = (await T.api('GET', `${O}/${order.id}`, H())).body
    expect(order.state).toBe('OPEN')
    expect(order.depositUsed).toBe('0')
    await check()
    const r = await cmd('POST', INV, {
      orderId: order.id,
      customerId: cust.id,
      lines: [
        { productId: A.id, qty: '2' },
        { productId: B.id, qty: '3', unitPrice: '40000' },
      ],
      payments: [{ method: 'CASH', amount: '120000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const pays = await q(
      `SELECT method, amount::text FROM invoice_payments WHERE invoice_id = $1 ORDER BY method`,
      [r.body.docId],
    )
    expect(pays).toEqual([
      { method: 'CASH', amount: '120000.00' },
      { method: 'DEPOSIT', amount: '100000.00' },
    ])
    order = (await T.api('GET', `${O}/${order.id}`, H())).body
    expect(order.status).toBe('COMPLETED')
    const again = await cmd('POST', INV, {
      orderId: order.id,
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      payments: [{ method: 'CASH', amount: '50000' }],
    })
    expect(again.status).toBe(422)
    await check()
    // Sửa hóa đơn giao nốt: bản cũ trả cọc về phiếu đặt, bản mới trừ lại — phiếu đặt vẫn hoàn thành.
    const rep = await cmd('POST', `${INV}/${r.body.docId}/replace`, {
      orderId: order.id,
      customerId: cust.id,
      lines: [
        { productId: A.id, qty: '2' },
        { productId: B.id, qty: '3', unitPrice: '40000' },
      ],
      payments: [{ method: 'BANK_TRANSFER', amount: '120000', fundId: bank }],
    })
    expect(rep.status, JSON.stringify(rep.body)).toBe(200)
    order = (await T.api('GET', `${O}/${order.id}`, H())).body
    expect(order.status).toBe('COMPLETED')
    expect(order.depositUsed).toBe('100000')
    await check()
  })

  it('hủy phiếu đặt chưa giao → phiếu thu cọc được đảo (trả cọc); sửa phiếu đặt khi chưa giao', async () => {
    const r = await cmd('POST', O, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      deposit: { method: 'CASH', amount: '20000' },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const id = r.body.docId
    const u = await T.api('PUT', `${O}/${id}`, {
      ...H(),
      body: {
        customerId: cust.id,
        lines: [
          { productId: A.id, qty: '2' },
          { productId: B.id, qty: '1' },
        ],
      },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    expect(u.body.total).toBe('140000')
    expect(u.body.lines).toHaveLength(2)
    const c = await cmd('POST', `${O}/${id}/cancel`, { reason: 'khách hủy' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    const v = await depositVouchers(id)
    expect(v).toHaveLength(2)
    expect(v[1]!.reverses_voucher_id).not.toBeNull()
    const o = (await T.api('GET', `${O}/${id}`, H())).body
    expect(o.status).toBe('CANCELLED')
    const list = (await T.api('GET', `${O}?status=CANCELLED`, H())).body
    expect(list.some((x: any) => x.id === id)).toBe(true)
    const found = (await T.api('GET', `${O}?q=${o.code}`, H())).body
    expect(found.map((x: any) => x.id)).toEqual([id])
    await check()
  })

  it('phiếu đặt không cọc, khách lẻ: hóa đơn giao một phần rồi Kết thúc', async () => {
    const r = await cmd('POST', O, { lines: [{ productId: B.id, qty: '5' }] })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const id = r.body.docId
    const inv = await cmd('POST', INV, {
      orderId: id,
      lines: [{ productId: B.id, qty: '2' }],
      payments: [{ method: 'CASH', amount: '80000' }],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)
    const f = await T.api('POST', `${O}/${id}/finish`, H())
    expect(f.status, JSON.stringify(f.body)).toBe(200)
    expect(f.body.status).toBe('COMPLETED')
    await check()
  })

  it('chặn giao vượt số còn lại của phiếu đặt (đặt 4, giao 3 rồi giao 2 → chặn); hàng ngoài phiếu đặt vẫn bán kèm được', async () => {
    const r = await cmd('POST', O, { lines: [{ productId: A.id, qty: '4' }] })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const id = r.body.docId
    const over = await cmd('POST', INV, {
      orderId: id,
      lines: [{ productId: A.id, qty: '11' }],
      payments: [{ method: 'CASH', amount: '550000' }],
    })
    expect(over.status, JSON.stringify(over.body)).toBe(422)
    expect(over.body.message).toMatch(/Nước mắm đặt.*giao thêm tối đa 4/)
    const ok = await cmd('POST', INV, {
      orderId: id,
      lines: [
        { productId: A.id, qty: '3' },
        { productId: B.id, qty: '1' },
      ],
      payments: [{ method: 'CASH', amount: '190000' }],
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    // 2 dòng cùng hàng cộng dồn: 1 + 1 > còn 1
    const split = await cmd('POST', INV, {
      orderId: id,
      lines: [
        { productId: A.id, qty: '1' },
        { productId: A.id, qty: '1' },
      ],
      payments: [{ method: 'CASH', amount: '100000' }],
    })
    expect(split.status, JSON.stringify(split.body)).toBe(422)
    expect(split.body.message).toMatch(/giao thêm tối đa 1/)
    const line = await q(`SELECT delivered_qty::text FROM order_lines WHERE order_id = $1`, [id])
    expect(line).toEqual([{ delivered_qty: '3.0000' }])
    // sửa hóa đơn đã giao 3 thành 4 (phần của bản cũ được trả lại) → hợp lệ, phiếu đặt hoàn thành
    const rep = await cmd('POST', `${INV}/${ok.body.docId}/replace`, {
      orderId: id,
      lines: [{ productId: A.id, qty: '4' }],
      payments: [{ method: 'CASH', amount: '200000' }],
    })
    expect(rep.status, JSON.stringify(rep.body)).toBe(200)
    expect((await T.api('GET', `${O}/${id}`, H())).body.status).toBe('COMPLETED')
    await check()
  })
})
