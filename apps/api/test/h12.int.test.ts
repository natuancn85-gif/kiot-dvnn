/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H12 (CR-030 — đối chiếu vòng 8 → 13, đợt 3): báo cáo kết quả kinh doanh (KV-068), tổng quan có top khách + tổng nợ phải thu
 * (KV-042), file chi tiết hóa đơn (KV-043), đổi nhóm hàng hàng loạt (KV-041), lịch sử thao tác có tên người làm (KV-073).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catId: string
let wh: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const INV = '/api/v1/sales/invoices'

let productId: string
let customerId: string
let invoiceId: string

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H12' } })).body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const p = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name: 'H12 Sữa hộp',
      categoryId: catId,
      unitName: 'Hộp',
      basePrice: '30000',
      barcode: '995500000001',
    },
  })
  expect(p.status, JSON.stringify(p.body)).toBe(201)
  productId = p.body.id
  const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC H12' } })).body
    .id
  const pr = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId, qty: '10', unitPrice: '20000' }],
  })
  expect(pr.status, JSON.stringify(pr.body)).toBe(201)
  customerId = (
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { name: 'Khách H12', phone: '0912000012' },
    })
  ).body.id
  // 3 × 30.000 = 90.000 (VAT tắt), trả 50.000 → nợ 40.000; giá vốn 60.000.
  const inv = await cmd('POST', INV, {
    lines: [{ productId, qty: '3' }],
    customerId,
    payments: [{ method: 'CASH', amount: '50000' }],
  })
  expect(inv.status, JSON.stringify(inv.body)).toBe(201)
  invoiceId = inv.body.docId
  const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
  const cash = funds.find((f: any) => f.type === 'CASH').id
  for (const [docType, dir, name, amount] of [
    ['PC', 'OUT', 'Tiền điện H12', '15000'],
    ['PT', 'IN', 'Thu thanh lý H12', '5000'],
  ] as const) {
    const t = await T.api('POST', '/api/v1/cashbook/voucher-types', {
      ...H(),
      body: { name, direction: dir, defaultBusinessResult: true },
    })
    expect(t.status, JSON.stringify(t.body)).toBe(201)
    const r = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType,
      fundId: cash,
      voucherTypeId: t.body.id,
      amount,
      businessResult: true,
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
  }
}, 180_000)
afterAll(async () => T?.close())

describe('H12 — báo cáo', () => {
  it('kết quả kinh doanh theo năm: doanh thu, giá vốn, thu nhập khác, chi phí, lợi nhuận thuần', async () => {
    const r = await T.api('GET', '/api/v1/reports/business-result?period=year', H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.showCost).toBe(true)
    expect(r.body.items).toHaveLength(1)
    expect(r.body.total).toMatchObject({
      revenue: '90000',
      returnValue: '0',
      netRevenue: '90000',
      cogs: '60000',
      grossProfit: '30000',
      otherIncome: '5000',
      expenses: '15000',
      netProfit: '20000',
    })
    expect(r.body.cashTypes).toEqual(
      expect.arrayContaining([
        { direction: 'OUT', type: 'Tiền điện H12', amount: '15000' },
        { direction: 'IN', type: 'Thu thanh lý H12', amount: '5000' },
      ]),
    )
    const m = await T.api('GET', '/api/v1/reports/business-result?period=month', H())
    expect(m.body.items[0].period).toMatch(/^\d{4}-\d{2}$/)
    expect((await T.api('GET', '/api/v1/reports/business-result?period=week', H())).status).toBe(400)
  })

  it('tổng quan: top khách tháng này + tổng nợ phải thu', async () => {
    const r = await T.api('GET', '/api/v1/reports/dashboard', H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.topCustomers[0]).toMatchObject({ customerId, name: 'Khách H12', netRevenue: '90000' })
    expect(r.body.receivable).toEqual({ amount: '40000', customerCount: 1 })
  })
})

describe('H12 — hóa đơn, hàng hóa, lịch sử', () => {
  it('file chi tiết hóa đơn: mỗi dòng hàng 1 dòng', async () => {
    const r = await T.api('GET', `${INV}/export-lines?ids=${invoiceId}`, H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.items).toHaveLength(1)
    expect(r.body.items[0]).toMatchObject({
      customerName: 'Khách H12',
      productName: 'H12 Sữa hộp',
      qty: '3',
      unitPrice: '30000',
      lineAmount: '90000',
      discount: '0',
      netAmount: '90000',
      status: 'COMPLETED',
    })
    // Hóa đơn chi nhánh khác không lọt ra.
    const other = await T.api('GET', `${INV}/export-lines?ids=${invoiceId}`, H({ branch: T.ids.b2 }))
    expect(other.body.items ?? []).toHaveLength(0)
    expect((await T.api('GET', `${INV}/export-lines?ids=abc`, H())).status).toBe(400)
  })

  it('đổi nhóm hàng hàng loạt + lịch sử thao tác có tên người làm', async () => {
    const cat2 = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H12 mới' } })
    ).body.id
    const r = await T.api('POST', '/api/v1/catalog/products/set-category', {
      ...H(),
      body: { ids: [productId], categoryId: cat2 },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.updated).toBe(1)
    expect((await T.api('GET', `/api/v1/catalog/products/${productId}`, H())).body.categoryId).toBe(cat2)
    const bad = await T.api('POST', '/api/v1/catalog/products/set-category', {
      ...H(),
      body: { ids: [productId], categoryId: randomUUID() },
    })
    expect(bad.status).toBe(404)
    const log = await T.api('GET', '/api/v1/platform/audit-logs?entityType=product', H())
    expect(log.status, JSON.stringify(log.body)).toBe(200)
    const row = log.body.items.find((x: any) => x.entityId === productId && x.after?.categoryId === cat2)
    expect(row).toMatchObject({ userName: expect.any(String), before: { categoryId: catId } })
    await assertInvariants(T.t.pool)
  })
})
