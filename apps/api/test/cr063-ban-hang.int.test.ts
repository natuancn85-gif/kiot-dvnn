/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-063 — chặn 4 kẽ hở phần bán hàng (chủ dự án duyệt 06/12/2026):
 * 1. Số lượng lẻ chỉ bán cho hàng bật "Cho bán số lượng lẻ" (hàng cân / đo bật sẵn).
 * 2. Trả món chính mà giữ quà tặng → trừ tiền quà.
 * 3. In tạm tính rồi bỏ giỏ hàng / lập hóa đơn thấp hơn → báo Chủ cửa hàng.
 * 4. Một khách được tích điểm nhiều hóa đơn trong ngày → báo Chủ cửa hàng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let wh: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const C = (): Partial<Call> => ({ token: cashier })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const INV = '/api/v1/sales/invoices'
const RET = '/api/v1/sales/returns'
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
let pSeq = 0
const product = async (price: string, unitName = 'Cái', extra: Record<string, unknown> = {}) => {
  const p = ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: `Hàng CR063 ${++pSeq}`,
        categoryId: catId,
        unitName,
        basePrice: price,
        barcode: `9963${String(pSeq).padStart(8, '0')}`,
        ...extra,
      },
    }),
  )
  ok(
    await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: p.id, qty: '50', unitPrice: '1000' }],
    }),
  )
  return p.id as string
}
const alerts = (kind: string) =>
  q(
    `SELECT data FROM notifications WHERE user_id = $1 AND template = 'doc.alert' AND data->>'kind' = $2 ORDER BY created_at`,
    [T.ids.admin, kind],
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm CR063' } })).id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC CR063' } })).id
}, 180_000)
afterAll(async () => T?.close())

describe('CR-063 — số lượng lẻ', () => {
  it('hàng thường: bán / trả 0,5 → chặn; hàng cân (kg) bật sẵn; bật cờ thì bán được', async () => {
    const chai = await product('10000', 'Chai')
    const half = await cmd('POST', INV, {
      lines: [{ productId: chai, qty: '0.5' }],
      payments: [{ method: 'CASH', amount: '5000' }],
    })
    expect(half.status, JSON.stringify(half.body)).toBe(400)
    expect(half.body.message).toMatch(/không bán số lượng lẻ/)
    const inv = ok(
      await cmd('POST', INV, {
        lines: [{ productId: chai, qty: '2' }],
        payments: [{ method: 'CASH', amount: '20000' }],
      }),
    )
    const lineId = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines[0].invoiceLineId
    const ret = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: lineId, qty: '0.5' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(400)

    const kg = await product('10000', 'kg')
    expect((await T.api('GET', `/api/v1/catalog/products/${kg}`, H())).body.allowFractionQty).toBe(true)
    ok(
      await cmd('POST', INV, {
        lines: [{ productId: kg, qty: '0.5' }],
        payments: [{ method: 'CASH', amount: '5000' }],
      }),
    )
    const on = await product('10000', 'Chai', { allowFractionQty: true })
    ok(
      await cmd('POST', INV, {
        lines: [{ productId: on, qty: '0.5' }],
        payments: [{ method: 'CASH', amount: '5000' }],
      }),
    )
    await assertInvariants(T.t.pool)
  })
})

describe('CR-063 — trả hàng có quà tặng', () => {
  it('mua 2 tặng 1: trả 2 món chính, giữ quà → trừ tiền quà; trả kèm quà → không trừ', async () => {
    const a = await product('10000')
    const b = await product('4000')
    ok(
      await T.api('POST', '/api/v1/promotions', {
        ...H(),
        body: {
          name: `Mua 2 tặng 1 ${randomUUID().slice(0, 6)}`,
          kind: 'BUY_GET',
          rules: { buyGet: [{ buyProductId: a, buyQty: '2', giftProductId: b, giftQty: '1' }] },
        },
      }),
    )
    const sell = async () => {
      const inv = ok(
        await cmd('POST', INV, {
          lines: [{ productId: a, qty: '2' }],
          payments: [{ method: 'CASH', amount: '20000' }],
        }),
      )
      const lines = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines
      expect(lines.length).toBe(2)
      return { id: inv.docId as string, main: lines[0].invoiceLineId, gift: lines[1].invoiceLineId }
    }
    // Giữ quà: hoàn 20.000 − 4.000.
    const x = await sell()
    const keep = ok(
      await T.api('POST', `${RET}/quote`, {
        ...H(),
        body: { invoiceId: x.id, lines: [{ invoiceLineId: x.main, qty: '2' }] },
      }),
      200,
    )
    expect(keep.totals.payable).toBe('16000')
    expect(keep.warnings.map((w: any) => w.code)).toContain('GIFT_NOT_RETURNED')
    const r1 = ok(await cmd('POST', RET, { invoiceId: x.id, lines: [{ invoiceLineId: x.main, qty: '2' }] }))
    expect(r1.warnings.map((w: any) => w.code)).toContain('GIFT_NOT_RETURNED')
    // Sau đó trả quà: không trừ thêm lần nữa (hoàn 0đ cho dòng quà).
    const later = ok(
      await T.api('POST', `${RET}/quote`, {
        ...H(),
        body: { invoiceId: x.id, lines: [{ invoiceLineId: x.gift, qty: '1' }] },
      }),
      200,
    )
    expect(later.warnings.map((w: any) => w.code)).not.toContain('GIFT_NOT_RETURNED')
    // Trả kèm quà: hoàn đủ 20.000.
    const y = await sell()
    const both = ok(
      await T.api('POST', `${RET}/quote`, {
        ...H(),
        body: {
          invoiceId: y.id,
          lines: [
            { invoiceLineId: y.main, qty: '2' },
            { invoiceLineId: y.gift, qty: '1' },
          ],
        },
      }),
      200,
    )
    expect(both.totals.payable).toBe('20000')
    expect(both.warnings.map((w: any) => w.code)).not.toContain('GIFT_NOT_RETURNED')
    await assertInvariants(T.t.pool)
  })
})

describe('CR-063 — in tạm tính', () => {
  it('in → chỉ ghi nhật ký; in rồi bỏ giỏ / lập hóa đơn thấp hơn → báo Chủ cửa hàng; chủ tự làm → không báo', async () => {
    const lines = [{ code: 'SP1', name: 'Hàng thử', qty: '2' }]
    const post = (c: Partial<Call>, body: Record<string, unknown>) =>
      T.api('POST', '/api/v1/sales/pos-events', { ...H(c), body: { id: randomUUID(), lines, ...body } })
    expect((await post(C(), { kind: 'PROVISIONAL_PRINT', total: '500000' })).status).toBe(204)
    expect((await alerts('CART_DISCARDED')).length).toBe(0)
    expect((await post(C(), { kind: 'CART_DISCARDED', total: '500000' })).status).toBe(204)
    const a1 = await alerts('CART_DISCARDED')
    expect(a1.length).toBe(1)
    expect(a1[0].data.summary).toContain('500000')
    expect(
      (await post(C(), { kind: 'PAID_LESS', total: '500000', finalTotal: '100000', invoiceCode: 'HD000001' }))
        .status,
    ).toBe(204)
    expect((await alerts('PAID_LESS')).length).toBe(1)
    expect((await post({}, { kind: 'CART_DISCARDED', total: '900000' })).status).toBe(204)
    expect((await alerts('CART_DISCARDED')).length).toBe(1)
    const log = await q(`SELECT action FROM audit_logs WHERE entity_type = 'pos_cart' ORDER BY at`)
    expect(log.map((x) => x.action)).toEqual(['PRINT', 'DELETE', 'UPDATE', 'DELETE'])
  })
})

describe('CR-063 — gom điểm', () => {
  it('thu ngân gắn 1 khách vào hóa đơn thứ 4 trong ngày → báo Chủ cửa hàng 1 lần', async () => {
    ok(
      await T.api('PUT', '/api/v1/platform/settings', {
        ...H(),
        body: [
          { scope: 'SYSTEM', key: 'loyalty_enabled', value: true },
          { scope: 'SYSTEM', key: 'loyalty_earn_amount', value: 10000 },
        ],
      }),
      200,
    )
    const p = await product('20000')
    const cust = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Khách gom điểm', phone: '0906300001' },
      }),
    ).id
    for (let i = 1; i <= 5; i++) {
      ok(
        await cmd(
          'POST',
          INV,
          {
            customerId: cust,
            lines: [{ productId: p, qty: '1' }],
            payments: [{ method: 'CASH', amount: '20000' }],
          },
          C(),
        ),
      )
      expect((await alerts('POINTS_MANY')).length, `sau hóa đơn ${i}`).toBe(i >= 4 ? 1 : 0)
    }
  })
})
