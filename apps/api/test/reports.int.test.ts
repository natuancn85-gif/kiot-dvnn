/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S17 — báo cáo (Tổng quan, Cuối ngày, Chứng từ đã hủy, Bán hàng):
 * - số trên báo cáo = cộng chi tiết từ dữ liệu test (tính tay bằng SQL trên bảng chứng từ);
 * - hủy hóa đơn hôm qua → báo cáo hôm qua không đổi, hôm nay ghi âm (QĐ-11 = B);
 * - người không có quyền cost.view không thấy giá vốn / lợi nhuận; phạm vi chi nhánh theo quyền.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PostingEngine } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { POSTING_ENGINE } from '../src/modules/platform'
import { invoiceHandler } from '../src/modules/sales'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let manager: string
let wh: string
let sup: string
let catId: string
let cashFund: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Call = H(), key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const R = '/api/v1/reports'
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const today = day(new Date())
const yesterdayAt = new Date(Date.now() - 26 * 3600_000)
const yesterday = day(yesterdayAt)
/** Cộng chuỗi số (có thể có phần lẻ ".0000") → chuỗi gọn như API trả. */
const add = (...xs: (string | number)[]) => {
  let t = 0n
  for (const x of xs) t += BigInt(String(x).split('.')[0]!)
  return t.toString()
}

let pSeq = 0
const product = async (price: string, cost: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: { name: `Hàng báo cáo ${++pSeq}`, categoryId: catId, unitName: 'Cái', basePrice: price },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  const rc = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId: r.body.id, qty: '100', unitPrice: cost }],
  })
  expect(rc.status, JSON.stringify(rc.body)).toBe(201)
  return r.body.id as string
}
const sell = async (lines: unknown[], payments: unknown[], extra: Record<string, unknown> = {}) => {
  const r = await cmd('POST', INV, { lines, payments, ...extra })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const cash = (amount: string) => ({ method: 'CASH', amount })

/** Hóa đơn "hôm qua" (ghi qua bộ ghi sổ với giờ bán = hôm qua, như hóa đơn offline đến muộn). */
async function invoiceYesterday(productId: string, qty: string, price: string) {
  const engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  const key = randomUUID()
  const amt = (BigInt(price) * BigInt(qty)).toString()
  const r = await engine.post(
    invoiceHandler,
    {
      id: key,
      branchId: T.ids.b1,
      warehouseId: wh,
      customerId: null,
      customerName: null,
      priceBookId: null,
      soldBy: T.ids.admin,
      cashierId: T.ids.admin,
      deviceId: null,
      saleChannelId: null,
      taxMode: 'NONE',
      isTaxInclusive: false,
      lines: [
        {
          lineId: randomUUID(),
          productId,
          baseProductId: productId,
          isService: false,
          conversionValue: '1',
          qty,
          baseQty: qty,
          basePrice: price,
          unitPrice: price,
          lineAmount: amt,
          lineDiscount: '0',
          lineDiscountRatio: null,
          allocatedDocDiscount: '0',
          netAmount: amt,
          vatRate: '0',
          preTaxAmount: amt,
          vatAmount: '0',
          grossAmount: amt,
          netUnitPrice: price,
          note: null,
          components: [],
        },
      ],
      surcharges: [],
      totals: {
        totalGoods: amt,
        lineDiscountTotal: '0',
        discount: '0',
        discountRatio: null,
        preTaxTotal: amt,
        vatTotal: '0',
        grossTotal: amt,
        surchargeTotal: '0',
        total: amt,
        cashRounding: '0',
        payable: amt,
        paid: amt,
        debt: '0',
        customerGiven: null,
        change: '0',
      },
      payments: [{ method: 'CASH', fundId: cashFund, fundIsCash: true, amount: amt, bankRef: null }],
      collectOldDebt: '0',
      note: null,
      editedFromCode: null,
      clientUuid: key,
      createdBy: T.ids.admin,
      source: 'offline',
    } as any,
    { clientUuid: key, actorId: T.ids.admin, branchId: T.ids.b1, source: 'offline', txnTime: yesterdayAt },
  )
  return r
}

/** Tính tay từ bảng chứng từ: doanh thu chưa thuế của ngày d (ngày gốc +, ngày hủy −). */
async function byHand(d: string) {
  const inv = (
    await q(
      `SELECT
         COALESCE(SUM(pre_tax_total) FILTER (WHERE (txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2), 0)
       - COALESCE(SUM(pre_tax_total) FILTER (WHERE status = 'CANCELLED' AND (cancelled_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2), 0) AS rev,
         count(*) FILTER (WHERE (txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2)
       - count(*) FILTER (WHERE status = 'CANCELLED' AND (cancelled_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2) AS n
       FROM invoices WHERE branch_id = $1`,
      [T.ids.b1, d],
    )
  )[0]
  const ret = (
    await q(
      `SELECT COALESCE(SUM(l.refund_pre_tax) FILTER (WHERE (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2), 0)
            - COALESCE(SUM(l.refund_pre_tax) FILTER (WHERE r.status = 'CANCELLED' AND (r.cancelled_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = $2), 0) AS v
       FROM sales_returns r JOIN sales_return_lines l ON l.sales_return_id = r.id WHERE r.branch_id = $1`,
      [T.ids.b1, d],
    )
  )[0]
  return { revenue: add(inv.rev), invoiceCount: add(inv.n), returnValue: add(ret.v) }
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  manager = await T.token('quanly')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm báo cáo' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC báo cáo' } })).body.id
  cashFund = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find(
    (f: any) => f.type === 'CASH',
  ).id
}, 180_000)
afterAll(async () => T?.close())

describe('S17 — báo cáo', () => {
  let p1: string
  let p2: string
  let y: { docId: string; code: string }
  let yBefore: any

  it('dữ liệu: hôm qua 1 hóa đơn; hôm nay bán, khách nợ vượt hạn mức, trả 1 phần, hủy 1 hóa đơn', async () => {
    p1 = await product('50000', '30000')
    p2 = await product('20000', '12000')
    y = await invoiceYesterday(p1, '3', '50000')
    yBefore = {
      summary: (await T.api('GET', `${R}/end-of-day?date=${yesterday}`, H())).body,
      sales: (await T.api('GET', `${R}/end-of-day?date=${yesterday}&view=sales`, H())).body,
    }
    expect(yBefore.summary.sales).toMatchObject({
      revenue: '150000',
      invoiceCount: '1',
      netRevenue: '150000',
    })

    const a = await sell([{ productId: p1, qty: '2' }], [cash('100000')])
    const cust = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Chị Lan báo cáo', phone: '0909555111', debtLimit: '10000' },
      })
    ).body
    await sell([{ productId: p2, qty: '2' }], [cash('15000')], { customerId: cust.id }) // nợ 25.000 > hạn mức 10.000
    const c = await sell([{ productId: p2, qty: '1' }], [cash('20000')])
    expect((await cmd('POST', `${INV}/${c.docId}/cancel`, { reason: 'bấm nhầm' })).status).toBe(200)
    const lineId = (await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1`, [a.docId]))[0].id
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: a.docId,
      lines: [{ invoiceLineId: lineId, qty: '1' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    await check()
  })

  it('hủy hóa đơn hôm qua → báo cáo hôm qua không đổi, hôm nay ghi âm', async () => {
    const c = await cmd('POST', `${INV}/${y.docId}/cancel`, { reason: 'nhập nhầm ngày' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    const after = {
      summary: (await T.api('GET', `${R}/end-of-day?date=${yesterday}`, H())).body,
      sales: (await T.api('GET', `${R}/end-of-day?date=${yesterday}&view=sales`, H())).body,
    }
    expect(after).toEqual(yBefore)
    const sales = (await T.api('GET', `${R}/end-of-day?date=${today}&view=sales`, H())).body
    const neg = sales.items.find((x: any) => x.code === y.code)
    expect(neg).toMatchObject({ kind: 'CANCEL', revenue: '-150000', total: '-150000' })
    const cancelled = (await T.api('GET', `${R}/cancelled-docs?from=${today}&to=${today}`, H())).body.items
    expect(cancelled.find((x: any) => x.code === y.code)).toMatchObject({
      docType: 'HD',
      originalDate: yesterday,
      cancelDate: today,
      reason: 'nhập nhầm ngày',
      value: '150000',
    })
    expect(cancelled).toHaveLength(2) // + hóa đơn hủy trong ngày
    await check()
  })

  it('số trên báo cáo = cộng chi tiết (cuối ngày, tổng quan, theo giờ, theo hàng, thu chi, bán hàng)', async () => {
    const hand = await byHand(today)
    const eod = (await T.api('GET', `${R}/end-of-day?date=${today}`, H())).body
    // 2 bán (100k + 40k) + 1 bán rồi hủy trong ngày (20k − 20k) − hủy hóa đơn hôm qua 150k = −10.000
    expect(hand.revenue).toBe('-10000')
    expect(eod.sales).toMatchObject({
      revenue: hand.revenue,
      invoiceCount: hand.invoiceCount,
      returnValue: hand.returnValue,
      netRevenue: add(hand.revenue, `-${hand.returnValue}`),
      cancelledCount: '2',
      returnCount: '1',
      debtIncrease: '25000',
    })
    // Danh sách chứng từ trong ngày cộng lại = số tổng.
    const sales = (await T.api('GET', `${R}/end-of-day?date=${today}&view=sales`, H())).body
    expect(sales.totals).toEqual({
      revenue: eod.sales.revenue,
      returnValue: eod.sales.returnValue,
      netRevenue: eod.sales.netRevenue,
    })
    expect(sales.items.filter((x: any) => x.kind === 'CANCEL')).toHaveLength(2)
    // Theo hàng: Σ doanh thu thuần, Σ giá vốn = số tổng.
    const prods = (await T.api('GET', `${R}/end-of-day?date=${today}&view=products`, H())).body
    expect(add(...prods.items.map((x: any) => x.netRevenue))).toBe(eod.sales.netRevenue)
    expect(add(...prods.items.map((x: any) => x.cogs))).toBe(eod.sales.cogs)
    // Giá vốn: hôm nay bán 2×30k + 2×12k, bán rồi hủy 12k−12k, trả 1×30k, hủy HĐ hôm qua −90k → 60+24−30−90 = −36.000
    expect(eod.sales.cogs).toBe('-36000')
    expect(eod.sales.grossProfit).toBe(add(eod.sales.netRevenue, '36000'))
    // Thu chi: cộng phiếu trong ngày (phiếu đảo âm) = số tổng; khớp tính tay từ cash_vouchers.
    const cashv = (await T.api('GET', `${R}/end-of-day?date=${today}&view=cash`, H())).body
    const hv = (
      await q(
        `SELECT COALESCE(SUM(CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END) FILTER (WHERE direction = 'IN'), 0) AS i,
                COALESCE(SUM(CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END) FILTER (WHERE direction = 'OUT'), 0) AS o
         FROM cash_vouchers WHERE branch_id = $1 AND business_date = $2`,
        [T.ids.b1, today],
      )
    )[0]
    expect(cashv.totals).toEqual({ in: add(hv.i), out: add(hv.o), net: add(hv.i, `-${add(hv.o)}`) })
    expect(eod.cash).toMatchObject({ totalIn: add(hv.i), totalOut: add(hv.o) })
    // Tổng quan: hôm nay = cuối ngày; Σ theo giờ = số ngày; hôm qua giữ 150.000.
    const dash = (await T.api('GET', `${R}/dashboard?date=${today}`, H())).body
    expect(dash.today).toEqual(
      Object.fromEntries(Object.entries(eod.sales).filter(([k]) => k !== 'debtIncrease')),
    )
    expect(dash.yesterday).toMatchObject({ revenue: '150000', invoiceCount: '1' })
    expect(add(...dash.hourly.map((x: any) => x.revenue))).toBe(dash.today.revenue)
    expect(add(...dash.hourly.map((x: any) => x.invoiceCount))).toBe(dash.today.invoiceCount)
    expect(dash.topProducts.length).toBeGreaterThan(0)
    expect(dash.alerts.overLimitCustomers).toEqual([
      expect.objectContaining({ name: 'Chị Lan báo cáo', debt: '25000', debtLimit: '10000' }),
    ])
    // Bán hàng theo ngày: dòng hôm nay = cuối ngày.
    const rep = (await T.api('GET', `${R}/sales?from=${yesterday}&to=${today}&groupBy=day`, H())).body
    expect(rep.items.find((x: any) => x.key === today)).toMatchObject({
      revenue: eod.sales.revenue,
      netRevenue: eod.sales.netRevenue,
      cogs: eod.sales.cogs,
    })
    const byProduct = (await T.api('GET', `${R}/sales?from=${yesterday}&to=${today}&groupBy=product`, H()))
      .body
    const all = (await T.api('GET', `${R}/sales?from=${yesterday}&to=${today}&groupBy=day`, H())).body
    expect(add(...byProduct.items.map((x: any) => x.netRevenue))).toBe(
      add(...all.items.map((x: any) => x.netRevenue)),
    )
    // Lợi nhuận (quyền report.profit.view) = cùng số với bán hàng theo hàng.
    const profit = (await T.api('GET', `${R}/profit?from=${yesterday}&to=${today}`, H())).body
    expect(profit.groupBy).toBe('product')
    expect(profit.items).toEqual(byProduct.items)
    await check()
  })

  it('không có quyền giá vốn → không thấy giá vốn / lợi nhuận; không có quyền báo cáo → bị chặn', async () => {
    const C = { token: cashier, branch: T.ids.b1 }
    const eod = await T.api('GET', `${R}/end-of-day?date=${today}`, C)
    expect(eod.status).toBe(200)
    expect(eod.body.sales).not.toHaveProperty('cogs')
    expect(eod.body.sales).not.toHaveProperty('grossProfit')
    const prods = (await T.api('GET', `${R}/end-of-day?date=${today}&view=products`, C)).body
    expect(prods.showCost).toBe(false)
    for (const x of prods.items) {
      expect(x).not.toHaveProperty('cogs')
      expect(x).not.toHaveProperty('grossProfit')
    }
    expect((await T.api('GET', `${R}/dashboard`, C)).body.code).toBe('PERMISSION_DENIED')
    expect((await T.api('GET', `${R}/sales`, C)).body.code).toBe('PERMISSION_DENIED')
    expect((await T.api('GET', `${R}/profit`, C)).body.code).toBe('PERMISSION_DENIED')
    // Quản lý (chỉ CN1): "all" = CN1; xin CN2 → bị chặn. Chủ cửa hàng: all = 2 chi nhánh.
    const M = { token: manager, branch: T.ids.b1 }
    expect((await T.api('GET', `${R}/dashboard?branchIds=all`, M)).body.branchIds).toEqual([T.ids.b1])
    expect((await T.api('GET', `${R}/dashboard?branchIds=${T.ids.b2}`, M)).body.code).toBe(
      'BRANCH_SCOPE_DENIED',
    )
    const all = (await T.api('GET', `${R}/dashboard?branchIds=all`, H())).body
    expect(all.branchIds.sort()).toEqual([T.ids.b1, T.ids.b2].sort())
    expect(all.today.revenue).toBe((await T.api('GET', `${R}/dashboard`, H())).body.today.revenue) // CN2 chưa bán
  })
})
