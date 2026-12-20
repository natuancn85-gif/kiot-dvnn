/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Gói 6 — báo cáo bán hàng theo nhân viên / kênh bán (đọc chứng từ, hủy ghi âm ngày hủy) phải cộng ra đúng số báo cáo theo ngày
 * (đọc bảng tổng hợp); xuất nhập tồn theo kỳ: tồn cuối = tồn hiện tại, nhập / xuất theo loại chứng từ.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { D } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let A: any
let channel: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const INV = '/api/v1/sales/invoices'
const R = '/api/v1/reports'
const sum = (items: any[], k: string) => items.reduce((t, x) => t.plus(x[k] ?? '0'), new D(0)).toString()

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm BC6' } })).body
  A = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: 'Sữa hộp BC6',
        basePrice: '20000',
        unitName: 'Hộp',
        categoryId: cat.id,
        barcode: '99660000001',
      },
    })
  ).body
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC BC6' } })).body
    .id
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId: A.id, qty: '10', unitPrice: '12000' }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  channel = (await T.api('POST', '/api/v1/sales/sale-channels', { ...H(), body: { name: 'Zalo BC6' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

describe('Gói 6 — báo cáo theo nhân viên, kênh bán, xuất nhập tồn', () => {
  it('theo nhân viên / kênh: cộng lại = báo cáo theo ngày (kể cả hóa đơn hủy, phiếu trả); xuất nhập tồn khớp tồn', async () => {
    const sell = async (qty: string, extra: Record<string, unknown> = {}) => {
      const r = await cmd('POST', INV, {
        lines: [{ productId: A.id, qty }],
        payments: [{ method: 'CASH', amount: new D(qty).times(20000).toString() }],
        ...extra,
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body.docId as string
    }
    const i1 = await sell('3')
    const i2 = await sell('2', { soldBy: T.ids.manager, saleChannelId: channel })
    const i3 = await sell('1')
    expect((await cmd('POST', `${INV}/${i3}/cancel`, { reason: 'thử' })).status).toBe(200)
    const d = (await T.api('GET', `${INV}/${i1}`, H())).body
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: i1,
      lines: [{ invoiceLineId: d.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '20000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    // Admin nhận trả 1 hộp của hóa đơn quản lý bán → trừ vào quản lý (người bán gốc), như bảng lương.
    const d2 = (await T.api('GET', `${INV}/${i2}`, H())).body
    const ret2 = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: i2,
      lines: [{ invoiceLineId: d2.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '20000' }],
    })
    expect(ret2.status, JSON.stringify(ret2.body)).toBe(201)
    await assertInvariants(T.t.pool)

    const day = (await T.api('GET', `${R}/sales?groupBy=day`, H())).body
    const staff = (await T.api('GET', `${R}/sales?groupBy=staff`, H())).body
    const ch = (await T.api('GET', `${R}/sales?groupBy=channel`, H())).body
    expect(staff.showCost).toBe(true)
    for (const k of ['revenue', 'returnValue', 'netRevenue', 'invoiceCount', 'returnCount', 'cogs']) {
      expect(sum(staff.items, k), k).toBe(sum(day.items, k))
      expect(sum(ch.items, k), k).toBe(sum(day.items, k))
    }
    const mgr = staff.items.find((x: any) => x.key === T.ids.manager)
    expect(mgr).toMatchObject({
      label: 'Quản lý CN1',
      revenue: '40000',
      returnValue: '20000',
      netRevenue: '20000',
      invoiceCount: '1',
      returnCount: '1',
    })
    // KV-065: theo bảng giá của hóa đơn — tổng phải khớp báo cáo theo ngày; hóa đơn không chọn bảng giá = "Bảng giá chung".
    const pb = (await T.api('GET', `${R}/sales?groupBy=priceBook`, H())).body
    for (const k of ['revenue', 'returnValue', 'netRevenue', 'invoiceCount', 'returnCount', 'cogs'])
      expect(sum(pb.items, k), `bảng giá ${k}`).toBe(sum(day.items, k))
    expect(pb.items.every((x: any) => x.label)).toBe(true)
    const zalo = ch.items.find((x: any) => x.key === channel)
    expect(zalo).toMatchObject({ label: 'Zalo BC6', netRevenue: '20000', cogs: '12000' })
    const ad = staff.items.find((x: any) => x.key === T.ids.admin)
    // admin: 3 + 1 (đã hủy → âm cùng ngày) bán, trả 1 → doanh thu thuần 60.000 + 20.000 − 20.000 − 20.000.
    expect(ad).toMatchObject({
      revenue: '60000',
      returnValue: '20000',
      netRevenue: '40000',
      invoiceCount: '1',
    })

    const sm = (await T.api('GET', `${R}/stock-movement?q=BC6`, H())).body
    const row = sm.items.find((x: any) => x.productId === A.id)
    const onHand = (
      await q(`SELECT SUM(on_hand)::text AS v FROM stock_balances WHERE product_id = $1`, [A.id])
    )[0].v
    expect(row).toMatchObject({
      openingQty: '0',
      inQty: '12',
      outQty: '5',
      closingQty: new D(onHand).toString(),
    })
    expect(row.byType).toMatchObject({ PN: '10', HD: '-5', TH: '2' })
    expect(row.closingValue).toBe('84000')
  })

  it('không có quyền giá vốn → bỏ giá trị; khoảng ngày sai → 400', async () => {
    const cashier = await T.token('thungan')
    const r = await T.api('GET', `${R}/stock-movement`, { token: cashier, branch: T.ids.b1 })
    expect([200, 403]).toContain(r.status)
    if (r.status === 200) expect(r.body.items.every((x: any) => x.closingValue === undefined)).toBe(true)
    const bad = await T.api('GET', `${R}/stock-movement?from=2026-12-31&to=2026-01-01`, H())
    expect(bad.status).toBe(400)
  })

  it('12/2026: lọc theo hàng / nhóm hàng, theo nhóm hàng cộng = theo ngày, chọn từng chi nhánh, Tổng quan có số liệu biểu đồ', async () => {
    const day = (await T.api('GET', `${R}/sales?groupBy=day`, H())).body
    const cat = (await T.api('GET', `${R}/sales?groupBy=category`, H())).body
    expect(cat.items.length).toBeGreaterThan(0)
    for (const k of ['revenue', 'returnValue', 'netRevenue', 'cogs'])
      expect(sum(cat.items, k), k).toBe(sum(day.items, k))
    expect(cat.items.find((x: any) => x.label === 'Nhóm BC6')).toMatchObject({ productCount: '1' })

    // Tìm không dấu, nhiều từ (như ô tìm hàng) + lọc nhóm hàng.
    const byQ = (await T.api('GET', `${R}/sales?groupBy=product&q=${encodeURIComponent('hop sua')}`, H()))
      .body
    expect(byQ.items.map((x: any) => x.key)).toEqual([A.id])
    expect(byQ.items[0].categoryName).toBe('Nhóm BC6')
    const none = (await T.api('GET', `${R}/sales?groupBy=product&q=khongcohang`, H())).body
    expect(none.items).toEqual([])
    const catId = (await q(`SELECT id FROM categories WHERE name = 'Nhóm BC6'`))[0].id
    const byCat = (await T.api('GET', `${R}/sales?groupBy=product&categoryId=${catId}`, H())).body
    expect(byCat.items.map((x: any) => x.key)).toEqual([A.id])
    const sm = (
      await T.api('GET', `${R}/stock-movement?categoryId=${catId}&q=${encodeURIComponent('sữa')}`, H())
    ).body
    expect(sm.items.map((x: any) => x.productId)).toEqual([A.id])

    // Chọn đúng 1 chi nhánh bằng id = như chi nhánh đang làm; chi nhánh không thuộc → từ chối.
    const one = (await T.api('GET', `${R}/sales?groupBy=day&branchIds=${T.ids.b1}`, H())).body
    expect(sum(one.items, 'netRevenue')).toBe(sum(day.items, 'netRevenue'))
    const cashier = await T.token('thungan')
    const deny = await T.api('GET', `${R}/sales?branchIds=${T.ids.b2}`, { token: cashier, branch: T.ids.b1 })
    expect([403, 422]).toContain(deny.status)

    const dash = (await T.api('GET', `${R}/dashboard`, H())).body
    expect(Array.isArray(dash.prevDaily)).toBe(true)
    expect(dash.byBranch).toEqual([])
    expect(sum(dash.byCategory, 'netRevenue')).toBe(dash.month.netRevenue)
    expect(dash.payments.find((x: any) => x.method === 'CASH')).toBeTruthy()
    const all = (await T.api('GET', `${R}/dashboard?branchIds=all`, H())).body
    expect(all.byBranch.length).toBeGreaterThan(1)
    expect(sum(all.byBranch, 'netRevenue')).toBe(all.month.netRevenue)

    // Chứng từ đã hủy: tìm theo lý do (không dấu).
    const c1 = (await T.api('GET', `${R}/cancelled-docs?q=thu`, H())).body
    expect(c1.items.length).toBeGreaterThan(0)
    const c0 = (await T.api('GET', `${R}/cancelled-docs?q=khongco`, H())).body
    expect(c0.items).toEqual([])
  })
})
