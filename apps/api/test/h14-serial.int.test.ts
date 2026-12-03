/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H14 (CR-035, KV-069): Serial / IMEI bật theo chi nhánh — nhập (tạo serial), bán (đúng kho, không bán 2 lần), hủy hóa đơn trả serial về
 * kho, trả hàng tự lấy serial đã bán, chuyển kho (đang chuyển → kho nhận), khai báo serial cho hàng đang tồn, chi nhánh tắt → bỏ qua.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let w1: string
let w2: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const serialOf = async (productId: string, serial: string) =>
  (
    await q(
      `SELECT s.status, w.branch_id FROM product_serials s LEFT JOIN warehouses w ON w.id = s.warehouse_id
       WHERE s.product_id = $1 AND s.serial = $2`,
      [productId, serial],
    )
  )[0] ?? null
const setSerial = (branchId: string, value: boolean) =>
  T.api('PUT', '/api/v1/platform/settings', {
    ...H(),
    body: [{ scope: 'BRANCH', branchId, key: 'serial_tracking_enabled', value }],
  })

let pSeq = 0
const product = async (serialRequired = true) =>
  ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: `Xe điện H14 ${++pSeq}`,
        categoryId: catId,
        unitName: 'Chiếc',
        basePrice: '20000000',
        isSerialTracked: true,
        serialRequired,
      },
    }),
  ).id as string
const receive = (productId: string, serials: string[], qty = String(serials.length)) =>
  cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: w1,
    supplierId: sup,
    lines: [{ productId, qty, unitPrice: '15000000', serials }],
  })
const sell = (productId: string, serials: string[] | null, qty = '1', c: Partial<Call> = {}) =>
  cmd(
    'POST',
    '/api/v1/sales/invoices',
    {
      lines: [{ productId, qty, unitPrice: '20000000', ...(serials ? { serials } : {}) }],
      payments: [{ method: 'CASH', amount: String(BigInt(qty) * 20000000n) }],
    },
    c,
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Xe H14' } })).id
  w1 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  w2 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))[0].id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC xe H14' } })).id
}, 180_000)
afterAll(async () => T?.close())

describe('H14 — Serial / IMEI theo chi nhánh', () => {
  it('chưa chi nhánh nào bật → không đánh dấu hàng theo dõi serial được', async () => {
    const r = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Xe thử', categoryId: catId, unitName: 'Chiếc', basePrice: '1', isSerialTracked: true },
    })
    expect(r.status).toBe(400)
    ok(await setSerial(T.ids.b1, true), 200)
  })

  it('nhập tạo serial; bán đúng serial; bán lại serial đã bán bị chặn; thiếu serial (bắt buộc) bị chặn', async () => {
    const p = await product()
    ok(await receive(p, ['VF-A1', 'VF-A2']))
    expect(await serialOf(p, 'VF-A1')).toEqual({ status: 'IN_STOCK', branch_id: T.ids.b1 })
    // Số serial phải bằng số lượng.
    expect((await receive(p, ['VF-A3'], '2')).body.code).toBe('VALIDATION_FAILED')
    // Serial đang trong kho → không nhập trùng.
    expect((await receive(p, ['VF-A1'])).body.code).toBe('SERIAL_DUPLICATE')

    const inv = ok(await sell(p, ['vf-a1'])) // không phân biệt hoa thường
    expect(await serialOf(p, 'VF-A1')).toEqual({ status: 'SOLD', branch_id: null })
    expect((await sell(p, ['VF-A1'])).body.code).toBe('SERIAL_UNAVAILABLE')
    expect((await sell(p, null)).body.code).toBe('SERIAL_REQUIRED')

    // Hủy hóa đơn → serial về kho.
    ok(await cmd('POST', `/api/v1/sales/invoices/${inv.docId}/cancel`, { reason: 'Thử' }), 200)
    expect(await serialOf(p, 'VF-A1')).toEqual({ status: 'IN_STOCK', branch_id: T.ids.b1 })
    await check()
  })

  it('trả hàng theo hóa đơn: bỏ trống serial, trả hết dòng → tự lấy serial đã bán', async () => {
    const p = await product()
    ok(await receive(p, ['VF-B1', 'VF-B2']))
    const inv = ok(await sell(p, ['VF-B2']))
    const line = (await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1`, [inv.docId]))[0]
    ok(
      await cmd('POST', '/api/v1/sales/returns', {
        invoiceId: inv.docId,
        lines: [{ invoiceLineId: line.id, qty: '1' }],
      }),
    )
    expect(await serialOf(p, 'VF-B2')).toEqual({ status: 'IN_STOCK', branch_id: T.ids.b1 })
    await check()
  })

  it('hủy phiếu nhập khi serial đã bán → chặn; chưa bán → serial bị xóa', async () => {
    const p = await product()
    const pn = ok(await receive(p, ['VF-C1']))
    ok(await sell(p, ['VF-C1']))
    const c1 = await cmd('POST', `/api/v1/purchasing/purchase-receipts/${pn.docId}/cancel`, { reason: 'Thử' })
    expect(c1.status).toBe(422)
    const p2 = await product()
    const pn2 = ok(await receive(p2, ['VF-C2']))
    ok(await cmd('POST', `/api/v1/purchasing/purchase-receipts/${pn2.docId}/cancel`, { reason: 'Thử' }), 200)
    expect(await serialOf(p2, 'VF-C2')).toBeNull()
    await check()
  })

  it('chuyển kho: gửi → đang chuyển; nhận → vào kho chi nhánh nhận; serial đang chuyển không bán được', async () => {
    const p = await product()
    ok(await receive(p, ['VF-D1', 'VF-D2']))
    const tr = ok(
      await cmd('POST', '/api/v1/inventory/transfers', {
        action: 'send',
        fromWarehouseId: w1,
        toWarehouseId: w2,
        lines: [{ productId: p, qty: '1', serials: ['VF-D1'] }],
      }),
    )
    expect(await serialOf(p, 'VF-D1')).toEqual({ status: 'IN_TRANSIT', branch_id: T.ids.b2 })
    expect((await sell(p, ['VF-D1'])).body.code).toBe('SERIAL_UNAVAILABLE')
    ok(await cmd('POST', `/api/v1/inventory/transfers/${tr.docId}/receive`, {}, { branch: T.ids.b2 }), 200)
    expect(await serialOf(p, 'VF-D1')).toEqual({ status: 'IN_STOCK', branch_id: T.ids.b2 })
    await check()
  })

  it('chi nhánh tắt Serial/IMEI → bán không cần serial, serial gửi lên bị bỏ qua', async () => {
    const p = await product()
    ok(await receive(p, ['VF-E1']))
    ok(await setSerial(T.ids.b1, false), 200)
    try {
      ok(await sell(p, ['VF-E1']))
      expect(await serialOf(p, 'VF-E1')).toEqual({ status: 'IN_STOCK', branch_id: T.ids.b1 })
    } finally {
      ok(await setSerial(T.ids.b1, true), 200)
    }
  })

  it('khai báo serial cho hàng đang tồn (không vượt tồn) + danh sách serial của hàng', async () => {
    const p = await product(false)
    // Nhập không serial (hàng không bắt buộc) → tồn 3, chưa có serial.
    ok(
      await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: w1,
        supplierId: sup,
        lines: [{ productId: p, qty: '3', unitPrice: '15000000' }],
      }),
    )
    const D = '/api/v1/inventory/serials/declare'
    const over = await T.api('POST', D, {
      ...H(),
      body: { warehouseId: w1, productId: p, serials: ['F1', 'F2', 'F3', 'F4'] },
    })
    expect(over.status).toBe(400)
    expect(
      ok(
        await T.api('POST', D, { ...H(), body: { warehouseId: w1, productId: p, serials: ['F1', 'F2'] } }),
        200,
      ),
    ).toEqual({ declared: 2 })
    const l = ok(await T.api('GET', `/api/v1/inventory/serials?productId=${p}`, H()), 200)
    expect(l.items.map((x: any) => x.serial).sort()).toEqual(['F1', 'F2'])
    expect(l.counts).toEqual({ IN_STOCK: 2 })
    await check()
  })

  it('chi tiết phiếu nhập / hóa đơn hiện serial; còn serial trong kho thì không bỏ quản lý serial được', async () => {
    const p = await product()
    const pn = ok(await receive(p, ['VF-G1', 'VF-G2']))
    const pnd = ok(await T.api('GET', `/api/v1/purchasing/purchase-receipts/${pn.docId}`, H()), 200)
    expect(pnd.lines[0]).toMatchObject({ isSerialTracked: true, serials: ['VF-G1', 'VF-G2'] })
    const inv = ok(await sell(p, ['VF-G2']))
    const invd = ok(await T.api('GET', `/api/v1/sales/invoices/${inv.docId}`, H()), 200)
    expect(invd.lines[0].serials).toEqual(['VF-G2'])
    const prod = ok(await T.api('GET', `/api/v1/catalog/products/${p}`, H()), 200)
    const off = await T.api('PUT', `/api/v1/catalog/products/${p}`, {
      ...H(),
      body: {
        name: prod.name,
        categoryId: prod.categoryId,
        unitName: prod.unitName,
        basePrice: prod.basePrice,
        isSerialTracked: false,
      },
    })
    expect(off.status).toBe(400)
    expect(off.body.message).toMatch(/còn Serial\/IMEI trong kho/)
  })
})
