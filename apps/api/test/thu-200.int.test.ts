/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-045 — sửa lỗi lượt thử 200 lần (04/12/2026: thu-200-20261204.md + thu-200-pos-20261204-1920.md).
 * Chạy bằng tài khoản app_rw (như chạy thật).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let cash: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const PR = '/api/v1/purchasing/purchase-receipts'

let pSeq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9944${String(++pSeq).padStart(8, '0')}`,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const receive = async (lines: { productId: string; qty: string; unitPrice: string }[]) => {
  const r = await cmd('POST', PR, { action: 'complete', warehouseId: wh, supplierId: sup, lines })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}

beforeAll(async () => {
  T = await bootApp({}, { asAppRole: true })
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm thử 200' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const fr = await T.api('GET', '/api/v1/cashbook/funds', H())
  if (!fr.body.items) throw new Error(JSON.stringify(fr))
  cash = fr.body.items.find((f: any) => f.type === 'CASH').id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC thử 200 Đông Á' } }))
    .body.id
}, 180_000)
afterAll(async () => T?.close())

describe('K3 — tìm khách / NCC không dấu, nhiều từ', () => {
  it('danh sách khách, ô chọn khách khi bán, danh sách NCC: gõ không dấu / đảo từ vẫn ra', async () => {
    const c = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Phạm Thị Ngọc Quầy', phone: '0912345678' },
      })
    ).body
    expect(c.id).toBeTruthy()
    for (const s of ['pham thi ngoc', 'ngoc PHAM', 'Phạm Thị', '2345', c.code.toLowerCase()]) {
      const l = await T.api('GET', `/api/v1/partners/customers?q=${encodeURIComponent(s)}`, H())
      expect(
        l.body.items.map((x: any) => x.id),
        s,
      ).toContain(c.id)
      const f = await T.api(
        'GET',
        `/api/v1/partners/customers/search-for-sale?q=${encodeURIComponent(s)}`,
        H(),
      )
      expect(
        f.body.items.map((x: any) => x.id),
        s,
      ).toContain(c.id)
    }
    const none = await T.api('GET', `/api/v1/partners/customers?q=${encodeURIComponent('pham van')}`, H())
    expect(none.body.items.map((x: any) => x.id)).not.toContain(c.id)
    const s = await T.api('GET', `/api/v1/partners/suppliers?q=${encodeURIComponent('dong a')}`, H())
    expect(s.body.items.map((x: any) => x.id)).toContain(sup)
  })
})

describe('S1 / K5 / K6 — sổ quỹ, công nợ: câu báo thay vì lỗi hệ thống, chặn dữ liệu sai', () => {
  it('số tiền 0, chuyển quỹ vào chính nó, phân bổ vượt → 400 VALIDATION_FAILED (không 500); chiết khấu vượt nợ → chặn', async () => {
    const types = (await T.api('GET', '/api/v1/cashbook/voucher-types?direction=IN', H())).body
    const inType =
      (types.items ?? types).find((t: any) => t.direction === 'IN' && !t.systemCode)?.id ??
      (
        await T.api('POST', '/api/v1/cashbook/voucher-types', {
          ...H(),
          body: { name: 'Thu khác thử 200', direction: 'IN' },
        })
      ).body.id
    const zero = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: cash,
      voucherTypeId: inType,
      amount: '0',
    })
    expect(zero.status, JSON.stringify(zero.body)).toBe(400)
    expect(zero.body.message).toContain('lớn hơn 0')
    const self = await cmd('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
      fromFundId: cash,
      toFundId: cash,
      amount: '1000',
    })
    expect(self.status, JSON.stringify(self.body)).toBe(400)
    // Khách nợ 50.000 → chiết khấu 60.000 bị chặn, 20.000 được.
    const c = (await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách nợ CK' } }))
      .body
    const p = await product('Hàng CK 200', '50000')
    await receive([{ productId: p.id, qty: '5', unitPrice: '20000' }])
    const quote = (
      await T.api('POST', `${INV}/quote`, {
        ...H(),
        body: { lines: [{ productId: p.id, qty: '1' }], customerId: c.id },
      })
    ).body
    expect(quote.payable).toBe('50000')
    const inv = await cmd('POST', INV, {
      lines: [{ productId: p.id, qty: '1' }],
      customerId: c.id,
      payments: [],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)
    const over = await cmd('POST', '/api/v1/cashbook/payment-discounts', {
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      amount: '60000',
    })
    expect(over.status, JSON.stringify(over.body)).toBe(400)
    expect(over.body.message).toContain('vượt số đang nợ')
    const okCk = await cmd('POST', '/api/v1/cashbook/payment-discounts', {
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      amount: '20000',
    })
    expect(okCk.status, JSON.stringify(okCk.body)).toBe(201)
    // Phân bổ vượt số còn nợ của hóa đơn → câu báo nêu mã HD, không lộ id.
    const alloc = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: cash,
      voucherTypeId: inType,
      amount: '40000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'MANUAL',
      allocations: [{ docType: 'HD', docId: inv.body.docId ?? inv.body.id, amount: '40000' }],
    })
    expect(alloc.status, JSON.stringify(alloc.body)).toBe(400)
    expect(alloc.body.message).toMatch(/HD\d+/)
    expect(alloc.body.message).not.toContain(inv.body.docId ?? inv.body.id)
    await check()
  })

  it('loại thu / chi và tài khoản ngân hàng: tên trống / trùng → chặn', async () => {
    const VT = '/api/v1/cashbook/voucher-types'
    expect((await T.api('POST', VT, { ...H(), body: { name: '   ', direction: 'OUT' } })).status).toBe(400)
    expect(
      (await T.api('POST', VT, { ...H(), body: { name: 'Chi thử trùng', direction: 'OUT' } })).status,
    ).toBe(201)
    const dup = await T.api('POST', VT, { ...H(), body: { name: 'chi THỬ trùng', direction: 'OUT' } })
    expect(dup.status).toBe(422)
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
    // Khác chiều (thu) cùng tên → được.
    expect(
      (await T.api('POST', VT, { ...H(), body: { name: 'Chi thử trùng', direction: 'IN' } })).status,
    ).toBe(201)
    const F = '/api/v1/cashbook/funds'
    const fb = { type: 'BANK', name: 'NH thử trùng', bankName: 'VCB', branchIds: [T.ids.b1] }
    expect((await T.api('POST', F, { ...H(), body: fb })).status).toBe(201)
    expect((await T.api('POST', F, { ...H(), body: { ...fb, name: 'nh thử TRÙNG' } })).body.code).toBe(
      'DUPLICATE_VALUE',
    )
  })

  it('khách: tên toàn khoảng trắng, ngày sinh 31/02, ngày sinh tương lai → câu báo rõ', async () => {
    const C = '/api/v1/partners/customers'
    const blank = await T.api('POST', C, { ...H(), body: { name: '   ' } })
    expect(blank.status).toBe(400)
    const feb = await T.api('POST', C, { ...H(), body: { name: 'Khách 31/02', birthDate: '1990-02-31' } })
    expect(feb.status).toBe(400)
    expect(feb.body.message).toContain('không có thật')
    const fut = await T.api('POST', C, { ...H(), body: { name: 'Khách tương lai', birthDate: '2999-01-01' } })
    expect(fut.status).toBe(400)
    expect(fut.body.message).toContain('sau ngày hôm nay')
    const okc = await T.api('POST', C, { ...H(), body: { name: '  Khách cách  ', birthDate: '1990-01-10' } })
    expect(okc.status).toBe(201)
    expect(okc.body.name).toBe('Khách cách')
  })
})

describe('Máy bán — bảng giá vừa dùng chỉ lưu cho máy của phiên', () => {
  it('PUT user-device-prefs với mã máy khác → 403; máy mình → 204', async () => {
    const enter = async () => {
      const h = (await T.api('POST', '/api/v1/auth/handoff', { token: admin })).body.token
      const r = await T.api('POST', '/api/v1/auth/handoff/exchange', {
        body: { handoffToken: h, installId: randomUUID(), branchId: T.ids.b1 },
      })
      expect(r.status, JSON.stringify(r.body)).toBe(200)
      return { token: r.body.accessToken as string, deviceId: r.body.device.id as string }
    }
    const m1 = await enter()
    const m2 = await enter()
    const put = (tok: string, deviceId: string) =>
      T.api('PUT', '/api/v1/catalog/user-device-prefs', {
        token: tok,
        branch: T.ids.b1,
        body: { deviceId, lastPriceBookId: null },
      })
    expect((await put(m1.token, m1.deviceId)).status).toBe(204)
    expect((await put(m1.token, m2.deviceId)).status).toBe(403)
  })
})
