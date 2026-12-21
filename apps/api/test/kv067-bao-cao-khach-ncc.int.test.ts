/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * KV-067 — báo cáo khách hàng / nhà cung cấp như KiotViet: công nợ theo kỳ (đầu kỳ, ghi tăng, ghi giảm, cuối kỳ), bán hàng theo
 * khách, nhập hàng theo NCC. KV-066: xuất nhập tồn trả nhóm hàng + giá trị theo loại chứng từ (giá trị kho, xuất hủy). Hủy chứng từ ghi đảo ở ngày hủy (QĐ-11); nợ cuối kỳ = số dư đối tác hiện tại.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { D, businessDate } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let A: any
let cust: string
let sup: string
let wh: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const INV = '/api/v1/sales/invoices'
const R = '/api/v1/reports'
const sum = (items: any[], k: string) => items.reduce((t, x) => t.plus(x[k] ?? '0'), new D(0)).toString()
const tomorrow = () => {
  const t = new Date(`${businessDate(new Date())}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + 1)
  return t.toISOString().slice(0, 10)
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm KV67' } }))
    .body
  A = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: 'Phân bón KV67',
        basePrice: '20000',
        unitName: 'Bao',
        categoryId: cat.id,
        barcode: '99670000001',
      },
    })
  ).body
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC KV67' } })).body.id
  cust = (
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { name: 'Khách KV67', phone: '0909067067' },
    })
  ).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('KV-067 — báo cáo khách hàng / nhà cung cấp', () => {
  it('công nợ theo kỳ, bán theo khách, nhập theo NCC khớp sổ và báo cáo theo ngày', async () => {
    // Nhập 10 × 12.000, trả NCC 0 → nợ NCC 120.000; trả hàng nhập 2 × 12.000 → nợ NCC 96.000.
    const pn = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: A.id, qty: '10', unitPrice: '12000' }],
    })
    expect(pn.status, JSON.stringify(pn.body)).toBe(201)
    const prt = await cmd('POST', '/api/v1/purchasing/purchase-returns', {
      supplierId: sup,
      warehouseId: wh,
      lines: [{ productId: A.id, qty: '2', returnPrice: '12000' }],
    })
    expect(prt.status, JSON.stringify(prt.body)).toBe(201)

    // Khách mua 3 × 20.000 trả 20.000 → nợ 40.000; mua thêm 1 ghi nợ 20.000 rồi hủy; khách lẻ mua 1.
    const sell = async (qty: string, paid: string, customerId: string | null) => {
      const r = await cmd('POST', INV, {
        lines: [{ productId: A.id, qty }],
        payments: paid === '0' ? [] : [{ method: 'CASH', amount: paid }],
        customerId,
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body.docId as string
    }
    await sell('3', '20000', cust)
    const i2 = await sell('1', '0', cust)
    expect((await cmd('POST', `${INV}/${i2}/cancel`, { reason: 'thử' })).status).toBe(200)
    await sell('1', '20000', null)
    await assertInvariants(T.t.pool)

    const debt = (await T.api('GET', `${R}/partner-debt?partnerType=CUSTOMER&q=KV67`, H())).body
    const row = debt.items.find((x: any) => x.partnerId === cust)
    expect(row).toMatchObject({
      name: 'Khách KV67',
      opening: '0',
      increase: '60000',
      decrease: '20000',
      closing: '40000',
    })
    const stat = (await q(`SELECT debt::text FROM customer_stats WHERE customer_id = $1`, [cust]))[0]
    expect(new D(stat.debt).toString()).toBe(row.closing)

    // Kỳ sau hôm nay: toàn bộ thành nợ đầu kỳ.
    const next = (
      await T.api('GET', `${R}/partner-debt?partnerType=CUSTOMER&from=${tomorrow()}&to=${tomorrow()}`, H())
    ).body
    expect(next.items.find((x: any) => x.partnerId === cust)).toMatchObject({
      opening: '40000',
      increase: '0',
      decrease: '0',
      closing: '40000',
    })

    const sd = (await T.api('GET', `${R}/partner-debt?partnerType=SUPPLIER`, H())).body
    expect(sd.items.find((x: any) => x.partnerId === sup)).toMatchObject({
      opening: '0',
      increase: '120000',
      decrease: '24000',
      closing: '96000',
    })

    // Bán theo khách: cộng lại = báo cáo theo ngày; hóa đơn hủy ghi âm cùng ngày → khách chỉ còn 1 hóa đơn.
    const cs = (await T.api('GET', `${R}/customer-sales`, H())).body
    const day = (await T.api('GET', `${R}/sales?groupBy=day`, H())).body
    for (const k of ['revenue', 'returnValue', 'netRevenue', 'invoiceCount']) {
      expect(sum(cs.items, k), k).toBe(sum(day.items, k))
    }
    expect(cs.items.find((x: any) => x.key === cust)).toMatchObject({
      revenue: '60000',
      invoiceCount: '1',
      netRevenue: '60000',
      goodsTotal: '60000',
      invoiceDiscount: '0',
      qty: '3',
      returnQty: '0',
    })
    expect(cs.items.find((x: any) => x.key === '')).toMatchObject({ label: 'Khách lẻ', revenue: '20000' })

    const sp = (await T.api('GET', `${R}/supplier-purchases`, H())).body
    expect(sp.priceHidden).toBeUndefined()
    expect(sp.items.find((x: any) => x.key === sup)).toMatchObject({
      receiptCount: '1',
      returnCount: '1',
      qty: '10',
      returnQty: '2',
      purchaseValue: '120000',
      returnValue: '24000',
      netValue: '96000',
    })

    // Hàng theo đối tác: cộng lại khớp báo cáo theo khách / theo NCC; hóa đơn hủy không còn.
    const pp = (await T.api('GET', `${R}/partner-products?dim=customer`, H())).body
    for (const [a, b] of [
      ['value', 'revenue'],
      ['returnValue', 'returnValue'],
      ['qty', 'qty'],
    ]) {
      expect(sum(pp.items, a!), a).toBe(sum(cs.items, b!))
    }
    expect(pp.items.find((x: any) => x.partnerKey === cust)).toMatchObject({
      code: A.code,
      qty: '3',
      value: '60000',
      netValue: '60000',
    })
    expect(pp.items.find((x: any) => x.partnerKey === '')).toMatchObject({ partner: 'Khách lẻ', qty: '1' })
    const one = (await T.api('GET', `${R}/partner-products?dim=customer&partnerId=${cust}`, H())).body
    expect(one.items).toHaveLength(1)
    const st = (await T.api('GET', `${R}/partner-products?dim=staff`, H())).body
    expect(sum(st.items, 'value')).toBe(sum(cs.items, 'revenue'))
    const ps = (await T.api('GET', `${R}/partner-products?dim=supplier`, H())).body
    expect(ps.items.find((x: any) => x.partnerKey === sup)).toMatchObject({
      qty: '10',
      returnQty: '2',
      value: '120000',
      returnValue: '24000',
      netValue: '96000',
    })
    // Lọc nhóm không có ai → rỗng (nhóm khách / nhóm NCC).
    const g = '00000000-0000-4000-8000-000000000001'
    for (const u of [
      `customer-sales?groupId=${g}`,
      `supplier-purchases?groupId=${g}`,
      `partner-debt?partnerType=CUSTOMER&groupId=${g}`,
      `partner-debt?partnerType=SUPPLIER&groupId=${g}`,
      `partner-products?dim=customer&groupId=${g}`,
      `partner-products?dim=supplier&groupId=${g}`,
    ]) {
      const r = await T.api('GET', `${R}/${u}`, H())
      expect(r.status, u).toBe(200)
      expect(
        r.body.items.filter((x: any) => (x.key ?? x.partnerKey ?? x.partnerId) !== ''),
        u,
      ).toEqual([])
    }
  })

  it('KV-066: xuất nhập tồn có nhóm hàng và giá trị theo loại chứng từ (giá trị xuất hủy)', async () => {
    const reasons = (await T.api('GET', '/api/v1/inventory/disposal-reasons', H())).body.items
    const r = await cmd('POST', '/api/v1/inventory/disposals', {
      action: 'complete',
      warehouseId: wh,
      categoryId: reasons[0].id,
      lines: [{ productId: A.id, qty: '2' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    await assertInvariants(T.t.pool)
    const sm = (await T.api('GET', `${R}/stock-movement?q=KV67`, H())).body
    const row = sm.items.find((x: any) => x.productId === A.id)
    expect(row.categoryName).toBe('Nhóm KV67')
    expect(row.byType.XH).toBe('-2')
    expect(row.byTypeValue.XH).toBe('-24000')
    // Thu ngân không xem giá vốn → không có giá trị theo loại.
    const cashier = await T.token('thungan')
    const c = await T.api('GET', `${R}/stock-movement?q=KV67`, { token: cashier, branch: T.ids.b1 })
    if (c.status === 200) expect(c.body.items.every((x: any) => x.byTypeValue === undefined)).toBe(true)
  })

  it('KV-065: báo cáo bán hàng theo ngày / chi nhánh có cột giảm giá', async () => {
    const before = (await T.api('GET', `${R}/sales?groupBy=day`, H())).body
    const r = await cmd('POST', INV, {
      lines: [{ productId: A.id, qty: '1' }],
      discount: '3000',
      payments: [{ method: 'CASH', amount: '17000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const after = (await T.api('GET', `${R}/sales?groupBy=day`, H())).body
    expect(new D(sum(after.items, 'discount')).minus(sum(before.items, 'discount')).toString()).toBe('3000')
    const br = (await T.api('GET', `${R}/sales?groupBy=branch`, H())).body
    expect(sum(br.items, 'discount')).toBe(sum(after.items, 'discount'))
  })

  it('thu ngân không có quyền báo cáo → 403; khoảng ngày sai → 400', async () => {
    const cashier = await T.token('thungan')
    for (const p of ['partner-debt', 'customer-sales', 'supplier-purchases', 'partner-products']) {
      const r = await T.api('GET', `${R}/${p}`, { token: cashier, branch: T.ids.b1 })
      expect(r.status, p).toBe(403)
    }
    const bad = await T.api('GET', `${R}/partner-debt?from=2026-12-31&to=2026-01-01`, H())
    expect(bad.status).toBe(400)
  })
})
