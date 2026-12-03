/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Gói 2 (CR-020) — khuyến mại + voucher: giảm theo hàng, mua X tặng Y, giảm theo tổng hóa đơn; giảm tay thắng khuyến mại;
 * giới hạn % giảm không chặn khuyến mại; sửa hóa đơn không nhân đôi quà; voucher dùng 1 lần, hủy hóa đơn trả lại voucher.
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
let A: any
let B: any
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const PRO = '/api/v1/promotions'

let pSeq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9922${String(++pSeq).padStart(8, '0')}`,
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
const promo = async (body: Record<string, unknown>) => {
  const r = await T.api('POST', PRO, { ...H(), body: { branchIds: [T.ids.b1], ...body } })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const quote = (body: Record<string, unknown>, c: Partial<Call> = {}) =>
  T.api('POST', `${INV}/quote`, { ...H(c), body: { payments: [], ...body } })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm khuyến mại' } }))
    .body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC khuyến mại' } })).body
    .id
  A = await product('Sữa hộp KM', '10000')
  B = await product('Bánh quà tặng', '5000')
  await receive(A.id, '100', '7000')
  await receive(B.id, '100', '3000')
}, 180_000)
afterAll(async () => T?.close())

describe('Gói 2 — khuyến mại', () => {
  let pd: any
  it('tạo 3 chương trình: kiểm quy tắc, mã tự sinh KM…', async () => {
    const bad = await T.api('POST', PRO, {
      ...H(),
      body: {
        name: 'Sai',
        kind: 'PRODUCT_DISCOUNT',
        rules: { items: [{ productId: A.id, discountRatio: '120' }] },
      },
    })
    expect(bad.status).toBe(400)
    pd = await promo({
      name: 'Giảm 10% sữa',
      kind: 'PRODUCT_DISCOUNT',
      rules: { items: [{ productId: A.id, discountRatio: '10' }] },
    })
    expect(pd.code).toMatch(/^KM\d{6}$/)
    await promo({
      name: 'Mua 2 sữa tặng 1 bánh',
      kind: 'BUY_GET',
      rules: { buyGet: [{ buyProductId: A.id, buyQty: '2', giftProductId: B.id, giftQty: '1' }] },
    })
    await promo({
      name: 'Hóa đơn từ 15.000 giảm 3.000',
      kind: 'INVOICE_DISCOUNT',
      rules: { tiers: [{ minTotal: '15000', discount: '3000' }] },
    })
    const list = await T.api('GET', PRO, H())
    expect(list.body.items).toHaveLength(3)
  })

  it('bán: giảm dòng 10%, thêm dòng tặng 0đ, giảm hóa đơn 3.000 → khách trả 15.000; sổ khớp', async () => {
    const qt = await quote({ lines: [{ productId: A.id, qty: '2' }] })
    expect(qt.status, JSON.stringify(qt.body)).toBe(200)
    expect(qt.body.lines).toHaveLength(2)
    expect(qt.body.lines[0]).toMatchObject({ lineDiscount: '2000', promotionId: pd.id })
    expect(qt.body.lines[1]).toMatchObject({ productId: B.id, qty: '1', grossAmount: '0' })
    expect(qt.body).toMatchObject({ discount: '3000', payable: '15000' })
    expect(qt.body.promotions.map((x: any) => x.name).sort()).toEqual(
      ['Giảm 10% sữa', 'Hóa đơn từ 15.000 giảm 3.000', 'Mua 2 sữa tặng 1 bánh'].sort(),
    )
    const r = await cmd('POST', INV, {
      lines: [{ productId: A.id, qty: '2' }],
      payments: [{ method: 'CASH', amount: '15000' }],
      expectedTotal: '15000',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.lines).toHaveLength(2)
    expect(d.lines[1]).toMatchObject({ productId: B.id, lineDiscountRatio: '100', note: 'Hàng tặng' })
    expect(d.lines.every((l: any) => l.promotionId)).toBe(true)
    expect(d.promotionId).toBeTruthy()
    expect(d.promotions).toHaveLength(3)
    // Sửa hóa đơn gửi lại cả dòng tặng (như màn hình sửa) → không nhân đôi quà, cùng số tiền.
    const e = await cmd('POST', `${INV}/${r.body.docId}/replace`, {
      lines: d.lines.map((l: any) => ({
        productId: l.productId,
        qty: l.qty,
        lineDiscount: l.lineDiscount,
        lineDiscountRatio: l.lineDiscountRatio,
        promotionId: l.promotionId,
      })),
      discount: d.totals.discount,
      promotionId: d.promotionId,
      payments: [{ method: 'CASH', amount: '15000' }],
    })
    expect(e.status, JSON.stringify(e.body)).toBe(200)
    const d2 = (await T.api('GET', `${INV}/${e.body.docId}`, H())).body
    expect(d2.lines).toHaveLength(2)
    expect(d2.totals.total).toBe('15000')
    await check()
  })

  it('giảm tay thắng khuyến mại; giảm tay hóa đơn tắt giảm theo hóa đơn', async () => {
    const qt = await quote({ lines: [{ productId: A.id, qty: '2', lineDiscount: '500' }], discount: '1000' })
    expect(qt.status, JSON.stringify(qt.body)).toBe(200)
    expect(qt.body.lines[0]).toMatchObject({ lineDiscount: '500', promotionId: null })
    expect(qt.body).toMatchObject({ discount: '1000', discountPromotionId: null })
    expect(qt.body.lines).toHaveLength(2) // quà mua X tặng Y vẫn có
  })

  it('giới hạn % giảm giá của thu ngân không chặn khuyến mại', async () => {
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'max_discount_ratio', value: 5 }],
    })
    const cashier = await T.token('thungan')
    const qt = await quote({ lines: [{ productId: A.id, qty: '1' }] }, { token: cashier })
    expect(qt.status, JSON.stringify(qt.body)).toBe(200)
    expect(qt.body.lines[0].lineDiscount).toBe('1000')
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'max_discount_ratio', value: 100 }],
    })
  })

  it('ngừng / hết hạn / chi nhánh khác → không áp', async () => {
    const b2 = await quote({ lines: [{ productId: A.id, qty: '1' }] }, { branch: T.ids.b2 })
    expect(b2.status, JSON.stringify(b2.body)).toBe(200)
    expect(b2.body.lines[0].lineDiscount).toBe('0')
    const upd = await T.api('PUT', `${PRO}/${pd.id}`, {
      ...H(),
      body: {
        name: pd.name,
        kind: pd.kind,
        rules: pd.rules,
        branchIds: [T.ids.b1],
        endAt: '2020-01-01T00:00:00Z',
      },
    })
    expect(upd.status, JSON.stringify(upd.body)).toBe(200)
    const qt = await quote({ lines: [{ productId: A.id, qty: '1' }] })
    expect(qt.body.lines[0].lineDiscount).toBe('0')
    const kind = await T.api('PUT', `${PRO}/${pd.id}`, {
      ...H(),
      body: { name: pd.name, kind: 'BUY_GET', rules: pd.rules },
    })
    expect(kind.status).toBe(400)
    expect(kind.body.message).toMatch(/Không đổi được loại/)
  })
})

describe('Gói 2 — voucher', () => {
  let camp: any
  let codes: string[]
  it('tạo đợt 20.000đ (hóa đơn từ 5.000), phát hành 2 mã', async () => {
    const c = await T.api('POST', `${PRO}/voucher-campaigns`, {
      ...H(),
      body: { name: 'Voucher khai trương', value: '20000', minInvoiceTotal: '5000' },
    })
    expect(c.status, JSON.stringify(c.body)).toBe(201)
    camp = c.body
    const i = await T.api('POST', `${PRO}/voucher-campaigns/${camp.id}/vouchers`, {
      ...H(),
      body: { count: 2 },
    })
    expect(i.status, JSON.stringify(i.body)).toBe(201)
    codes = i.body.items.map((x: any) => x.code)
    expect(codes).toHaveLength(2)
    const chk = await T.api(
      'GET',
      `${PRO}/vouchers/check?code=${codes[0]}&branchId=${T.ids.b1}&total=1000`,
      H(),
    )
    expect(chk.status).toBe(422)
  })

  it('trả bằng voucher + tiền mặt: voucher không vào quỹ, dùng 1 lần; hủy hóa đơn → voucher dùng lại được', async () => {
    // Khách trả 45.000 (sau khuyến mại): voucher 20.000 + tiền mặt 25.000.
    const body = {
      lines: [{ productId: A.id, qty: '5' }],
      payments: [
        { method: 'VOUCHER', amount: '0', voucherCode: codes[0]!.toLowerCase() },
        { method: 'CASH', amount: '25000' },
      ],
    }
    const qt = await quote({ lines: body.lines })
    const payable = qt.body.payable as string
    const r = await cmd('POST', INV, {
      ...body,
      payments: [body.payments[0], { method: 'CASH', amount: String(Number.parseInt(payable, 10) - 20000) }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.totals.paid).toBe(payable)
    expect(d.totals.debt).toBe('0')
    expect(d.payments.find((p: any) => p.method === 'VOUCHER')).toMatchObject({
      amount: '20000',
      fundId: null,
    })
    const [v] = await q(`SELECT status, used_invoice_id FROM vouchers WHERE code = $1`, [codes[0]])
    expect(v).toMatchObject({ status: 'USED', used_invoice_id: r.body.docId })
    await check()

    const again = await cmd('POST', INV, {
      lines: [{ productId: A.id, qty: '1' }],
      payments: [{ method: 'VOUCHER', amount: '0', voucherCode: codes[0] }],
    })
    expect(again.status).toBe(422)
    expect(again.body.code).toBe('VOUCHER_INVALID')

    // Sửa hóa đơn giữ nguyên voucher → được (bản cũ trả voucher trước).
    const e = await cmd('POST', `${INV}/${r.body.docId}/replace`, {
      lines: [{ productId: A.id, qty: '5' }],
      payments: [
        { method: 'VOUCHER', amount: '0', voucherCode: codes[0] },
        { method: 'CASH', amount: '100000' },
      ],
    })
    expect(e.status, JSON.stringify(e.body)).toBe(200)
    const [v2] = await q(`SELECT status, used_invoice_id FROM vouchers WHERE code = $1`, [codes[0]])
    expect(v2).toMatchObject({ status: 'USED', used_invoice_id: e.body.docId })

    const c = await cmd('POST', `${INV}/${e.body.docId}/cancel`, { reason: 'Khách đổi ý' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    const [v3] = await q(`SELECT status, used_invoice_id FROM vouchers WHERE code = $1`, [codes[0]])
    expect(v3).toMatchObject({ status: 'ISSUED', used_invoice_id: null })
    await check()
  })

  it('voucher lớn hơn hóa đơn: chỉ trừ bằng tiền cần trả, không thối; hủy mã chưa dùng', async () => {
    const r = await cmd('POST', INV, {
      lines: [{ productId: B.id, qty: '1' }],
      payments: [{ method: 'VOUCHER', amount: '0', voucherCode: codes[1] }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.totals).toMatchObject({ total: '5000', paid: '5000', change: '0', debt: '0' })
    const list = await T.api('GET', `${PRO}/voucher-campaigns/${camp.id}/vouchers`, H())
    const used = list.body.items.find((x: any) => x.code === codes[1])
    expect(used).toMatchObject({ status: 'USED', usedInvoiceCode: d.code })
    const cancelUsed = await T.api('POST', `${PRO}/vouchers/${used.id}/cancel`, H())
    expect(cancelUsed.status).toBe(400)
    const fresh = await T.api('POST', `${PRO}/voucher-campaigns/${camp.id}/vouchers`, {
      ...H(),
      body: { codes: ['TET-2027'] },
    })
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201)
    const ok = await T.api('POST', `${PRO}/vouchers/${fresh.body.items[0].id}/cancel`, H())
    expect(ok.status).toBe(204)
    const st = (await T.api('GET', `${PRO}/voucher-campaigns/${camp.id}`, H())).body
    expect(st).toMatchObject({ issued: 2, used: 1 })
    await check()
  })
})
