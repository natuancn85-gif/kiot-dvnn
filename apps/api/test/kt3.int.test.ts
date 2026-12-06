/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * KT3 — kiểm tích hợp lát 3 (không viết tính năng mới): 3 máy bán, 2 chi nhánh, 1 máy offline nửa ngày hôm qua rồi đồng bộ hôm nay.
 * Trong lúc máy offline: nhập hàng, trả hàng NCC, bán online, đổi giá, chuyển hàng sang CN2, bán ở CN2, hủy hóa đơn.
 * Đối chiếu với số tính tay: giá vốn 2 chi nhánh (kể cả lan qua phiếu chuyển), cảnh báo bán âm, cần xem, báo cáo cuối ngày từng ngày,
 * công nợ, sổ quỹ. Thêm: ngày đã khóa sổ → hóa đơn offline muộn ghi vào lúc nhận, số ngày đã khóa giữ nguyên.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { OutboxDispatcher, StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { EventBus } from '../src/modules/platform'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let m1: string // thu ngân, máy 1 CN1 (offline)
let m2: string // quản lý, máy 2 CN1 (online)
let m3: string // chủ, máy 3 CN2 (online)
let dev1: { id: string; code: string }
let w11: string
let w21: string
let sup: string
let sup2: string
let catId: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const B = (): Call => ({ token: admin, branch: T.ids.b2 })
const M1 = (): Call => ({ token: m1, branch: T.ids.b1 })
const M2 = (): Call => ({ token: m2, branch: T.ids.b1 })
const M3 = (): Call => ({ token: m3, branch: T.ids.b2 })
const cmd = (method: string, path: string, body: unknown, c: Call = A(), key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool) // gồm bất biến 9 chạy lại TOÀN BỘ sổ kho (không lấy mẫu)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const INV = '/api/v1/sales/invoices'
const TR = '/api/v1/inventory/transfers'
const SH = '/api/v1/sales/shifts'
const R = '/api/v1/reports'
const TT = '/api/v1/platform/txn-time/change'
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const today = day(new Date())
// Hôm qua theo lịch Việt Nam (không phụ thuộc giờ chạy test).
const yesterday = day(new Date(new Date(`${today}T00:00:00+07:00`).getTime() - 3600_000))
const dayBefore = day(new Date(new Date(`${yesterday}T00:00:00+07:00`).getTime() - 3600_000))
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`)

let pSeq = 0
const product = async (name: string, price: string) =>
  ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: {
        name,
        categoryId: catId,
        unitName: 'Cái',
        basePrice: price,
        barcode: `7733${String(++pSeq).padStart(8, '0')}`,
      },
    }),
  ).id as string
const receive = async (c: Call, warehouseId: string, productId: string, qty: string, unitPrice: string) =>
  ok(
    await cmd(
      'POST',
      '/api/v1/purchasing/purchase-receipts',
      {
        action: 'complete',
        warehouseId,
        supplierId: c.branch === T.ids.b2 ? sup2 : sup,
        lines: [{ productId, qty, unitPrice }],
      },
      c,
    ),
  )
const moveTo = async (docType: string, docId: string, t: Date) =>
  ok(await cmd('POST', TT, { docType, docId, newTime: t.toISOString(), reason: 'KT3 giả lập giờ' }), 200)
const cash = (amount: string) => ({ method: 'CASH', amount })
const onHand = async (productId: string, warehouseId: string) =>
  (await StockQuery.onHand(T.t.pool, { warehouseId, productIds: [productId] }))[0]?.onHand.toString() ?? '0'
const cost = async (branchId: string, productId: string) => {
  const c = (await StockQuery.branchCost(T.t.pool, { branchId, productIds: [productId] }))[0]
  return { cost: c?.avgCost.toString() ?? '0', value: c?.value.toString() ?? '0' }
}
const docValue = async (docId: string, branchId: string) =>
  (
    await q(
      `SELECT COALESCE(SUM(value_change), 0)::text AS v FROM stock_movements WHERE doc_id = $1 AND branch_id = $2`,
      [docId, branchId],
    )
  )[0].v as string
const eod = async (view: string, date: string, c: Call = A()) =>
  ok(await T.api('GET', `${R}/end-of-day?date=${date}&view=${view}`, c), 200)
const pump = async () => {
  const bus = T.app.get(EventBus)
  const d = new OutboxDispatcher({
    pool: T.t.pool,
    sink: {
      send: (m) => bus.dispatch({ eventId: m.id, type: m.type, payload: m.payload, dedupeKey: m.dedupeKey }),
    },
  })
  while ((await d.runOnce()).sent > 0);
}

/** Hóa đơn offline của máy 1 như máy bán gửi (tiền tính bằng cùng hàm computeInvoice, giá lúc bán). */
let seq = 0
const offline = (
  soldAt: Date,
  lines: { productId: string; qty: string; price: string }[],
  o: { pay?: string; customerId?: string } = {},
) => {
  const r = computeInvoice({
    lines: lines.map((l) => ({ qty: l.qty, unitPrice: l.price, vatRate: '0' })),
    taxMode: 'NONE',
    cashRounding: 'NONE',
  })
  const n = ++seq
  const sampled = new Date(soldAt.getTime() - 5 * 60_000)
  return {
    clientUuid: randomUUID(),
    deviceSeq: n,
    code: `HDO-${dev1.code}-${String(n).padStart(6, '0')}`,
    deviceSoldAt: soldAt.toISOString(),
    clockOffsetMs: 0,
    clockSampledAt: sampled.toISOString(),
    monotonicElapsedMs: 5 * 60_000,
    catalogTxid: '1',
    cashierId: T.ids.cashier,
    invoice: {
      customerId: o.customerId ?? null,
      lines: lines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        unitPrice: l.price,
        basePrice: l.price,
        vatRate: '0',
      })),
      payments: [cash(o.pay ?? r.payable.toString())],
      taxMode: 'NONE',
      cashRounding: 'NONE',
      computed: {
        payable: r.payable.toString(),
        total: r.total.toString(),
        preTaxTotal: r.preTaxTotal.toString(),
        vatTotal: r.vatTotal.toString(),
      },
    },
  }
}
const sync = async (...items: unknown[]) =>
  ok(await T.api('POST', '/api/v1/sync/offline-invoices', { ...M1(), body: { items } }), 200) as any[]

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm KT3' } })).id
  const wh = await q(`SELECT id, branch_id FROM warehouses WHERE is_default ORDER BY code`)
  w11 = wh.find((w) => w.branch_id === T.ids.b1).id
  w21 = wh.find((w) => w.branch_id === T.ids.b2).id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC KT3' } })).id
  sup2 = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...B(), body: { name: 'NCC KT3 CN2' } })).id
  const mk = async (name: string, c: Call) =>
    ok(await T.api('POST', '/api/v1/platform/devices', { ...c, body: { name } }))
  dev1 = await mk('KT3 máy 1', A())
  const dev2 = await mk('KT3 máy 2', A())
  const dev3 = await mk('KT3 máy 3', B())
  // Máy đăng ký từ trước hôm qua (giờ bán trước lúc đăng ký máy → cần xem, CR-046).
  await q(`UPDATE devices SET created_at = now() - interval '6 days' WHERE id = ANY($1)`, [
    [dev1.id, dev2.id, dev3.id],
  ])
  m1 = ok(await T.login('thungan', undefined, { deviceCode: dev1.code }), 200).accessToken
  m2 = ok(await T.login('quanly', undefined, { deviceCode: dev2.code }), 200).accessToken
  m3 = ok(await T.login('admin', undefined, { deviceCode: dev3.code }), 200).accessToken
  // Máy online bán cần ca đang mở (S16).
  ok(await cmd('POST', `${SH}/open`, { openingCash: '0' }, M2()))
  ok(await cmd('POST', `${SH}/open`, { openingCash: '0' }, M3()))
}, 180_000)
afterAll(async () => T?.close())

describe('KT3 — máy offline nửa ngày, 2 chi nhánh, 3 máy bán', () => {
  let pA: string
  let pB: string
  let lan: string
  let o: any[]
  let snapYesterday: { summary: any; sales: any }

  it('máy 1 offline cả buổi hôm qua → đồng bộ hôm nay: giá vốn 2 chi nhánh, cảnh báo âm, cần xem, cuối ngày từng ngày', async () => {
    pA = await product('Mì ly KT3', '20000')
    pB = await product('Nước mắm KT3', '50000')
    lan = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Chị Lan KT3', phone: '0909300300' },
      }),
    ).id

    // ── Hôm qua (giờ thật dời bằng "Đổi thời gian" S18 — API online luôn lấy giờ máy chủ):
    // 07:00 PN1 CN1: A 100 × 10.000, B 10 × 30.000 · PN2 CN2: A 20 × 11.000
    const pn1a = await receive(A(), w11, pA, '100', '10000')
    const pn1b = await receive(A(), w11, pB, '10', '30000')
    const pn2 = await receive(B(), w21, pA, '20', '11000')
    // 10:00 PN3 CN1: A 60 × 15.000
    const pn3 = await receive(A(), w11, pA, '60', '15000')
    // 12:00 THN CN1: trả NCC A 20 × 13.000
    const thn = ok(
      await cmd('POST', '/api/v1/purchasing/purchase-returns', {
        supplierId: sup,
        warehouseId: w11,
        lines: [{ productId: pA, qty: '20', returnPrice: '13000' }],
      }),
    )
    // 13:00 máy 2 (online) bán A × 5 = 100.000
    const h2 = ok(
      await cmd('POST', INV, { lines: [{ productId: pA, qty: '5' }], payments: [cash('100000')] }, M2()),
    )
    await moveTo('PN', pn1a.docId, at(yesterday, '07:00'))
    await moveTo('PN', pn1b.docId, at(yesterday, '07:00'))
    await moveTo('PN', pn2.docId, at(yesterday, '07:00'))
    await moveTo('PN', pn3.docId, at(yesterday, '10:00'))
    await moveTo('THN', thn.docId, at(yesterday, '12:00'))
    await moveTo('HD', h2.docId, at(yesterday, '13:00'))

    // ── Hôm nay, máy 1 vẫn chưa có mạng:
    // Đổi giá A 20.000 → 22.000.
    ok(
      await T.api('PUT', '/api/v1/catalog/price-books/GENERAL/items', {
        ...A(),
        body: [{ productId: pA, price: '22000' }],
      }),
      200,
    )
    // Chuyển A × 20 CN1 → CN2 (nhận đủ).
    const t1 = ok(
      await cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: pA, qty: '20' }],
      }),
    )
    ok(await cmd('POST', `${TR}/${t1.docId}/receive`, {}, B()), 200)
    // Máy 3 (CN2) bán A × 4 giá mới = 88.000.
    const h3 = ok(
      await cmd('POST', INV, { lines: [{ productId: pA, qty: '4' }], payments: [cash('88000')] }, M3()),
    )
    // Hủy hóa đơn máy 2 (của hôm qua).
    ok(await cmd('POST', `${INV}/${h2.docId}/cancel`, { reason: 'KT3 hủy' }), 200)

    // Trước đồng bộ: hôm qua chỉ có hóa đơn máy 2; giá chuyển theo bình quân thiếu hóa đơn offline.
    expect((await eod('summary', yesterday)).sales).toMatchObject({ revenue: '100000', invoiceCount: '1' })
    // PN1 100×10k + PN3 60×15k = 1.900.000 / 160 → trả NCC 260.000 → 1.640.000 / 140 → bán 5 → chuyển 20 × 11.714,285714 = 234.285,7143
    expect(await docValue(t1.docId, T.ids.b2)).toBe('234285.7143')

    // ── Máy 1 có mạng lại: gửi 3 hóa đơn bán từ hôm qua (giá cũ 20.000).
    o = await sync(
      offline(at(yesterday, '09:00'), [{ productId: pA, qty: '10', price: '20000' }]),
      offline(at(yesterday, '11:00'), [
        { productId: pA, qty: '30', price: '20000' },
        { productId: pB, qty: '12', price: '50000' }, // tồn B 10 → bán âm 2
      ]),
      offline(at(yesterday, '14:00'), [{ productId: pA, qty: '15', price: '20000' }], {
        customerId: lan,
        pay: '100000',
      }),
    )
    expect(o.map((x) => x.status)).toEqual(['ACCEPTED', 'ACCEPTED', 'ACCEPTED'])
    expect(o.map((x) => day(new Date(x.txnTime)))).toEqual([yesterday, yesterday, yesterday])
    expect(o.every((x) => x.clockSuspect === false)).toBe(true)

    // ═════ Đối chiếu tính tay ═════
    // CN1 A: PN1 100 × 10k → O1 −10 (100k) → PN3 +60 × 15k → 150 / 1.800.000 (12.000) → O2 −30 (360k) → THN −20 giá trả 260k
    //   → 100 / 1.180.000 (11.800) → máy 2 −5 (59k) → O3 −15 (177k) → 80 / 944.000 → chuyển −20 (236k) → hủy máy 2 +5 (59k)
    //   → 65 / 767.000.
    expect(await docValue(o[0].invoiceId, T.ids.b1)).toBe('-100000.0000')
    expect(await docValue(o[2].invoiceId, T.ids.b1)).toBe('-177000.0000')
    expect(await docValue(h2.docId, T.ids.b1)).toBe('0.0000') // bán −59.000 + hủy +59.000
    expect(await docValue(t1.docId, T.ids.b1)).toBe('-236000.0000')
    expect(await onHand(pA, w11)).toBe('65')
    expect(await cost(T.ids.b1, pA)).toEqual({ cost: '11800', value: '767000' })
    // CN1 B: 10 × 30k → O2 −12 → −2, giá trị −60.000 (phần âm mang giá vốn cuối).
    expect(await onHand(pB, w11)).toBe('-2')
    expect(await cost(T.ids.b1, pB)).toEqual({ cost: '30000', value: '-60000' })
    // CN2 A (lan qua phiếu chuyển): 20 × 11k + chuyển 236.000 = 40 / 456.000 (11.400) → máy 3 bán 4 (45.600) → 36 / 410.400.
    expect(await docValue(t1.docId, T.ids.b2)).toBe('236000.0000')
    expect(await docValue(h3.docId, T.ids.b2)).toBe('-45600.0000')
    expect(await onHand(pA, w21)).toBe('36')
    expect(await cost(T.ids.b2, pA)).toEqual({ cost: '11400', value: '410400' })

    // Cần xem: 3 hóa đơn offline đều có giá A đã đổi 20.000 → 22.000; tiền giữ nguyên.
    const review = ok(await T.api('GET', '/api/v1/sync/offline-issues?kind=REVIEW', A()), 200).items
    for (const x of o) {
      const r = review.find((i: any) => i.invoiceId === x.invoiceId)
      expect(r.reasons.join(' ')).toMatch(/20000 → 22000/)
    }
    expect((await q(`SELECT total::text FROM invoices WHERE id = $1`, [o[1].invoiceId]))[0].total).toBe(
      '1200000.00',
    )

    // Cảnh báo bán âm kho B: Mới → nhập bù hôm nay 5 × 32.000 → Đã bù tồn.
    await pump()
    let alerts = ok(await T.api('GET', '/api/v1/inventory/negative-alerts', A()), 200).items.filter(
      (x: any) => x.productId === pB,
    )
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      status: 'NEW',
      qtySold: '12.0000',
      onhandBefore: '10.0000',
      onhandAfter: '-2.0000',
    })
    expect(day(new Date(alerts[0].soldAt))).toBe(yesterday)
    await receive(A(), w11, pB, '5', '32000')
    await pump()
    alerts = ok(await T.api('GET', '/api/v1/inventory/negative-alerts', A()), 200).items.filter(
      (x: any) => x.productId === pB,
    )
    expect(alerts[0]).toMatchObject({ status: 'RECOVERED', onHandNow: '3' })
    // Nhập bù khi đang âm: giá vốn mới 32.000, 3 × 32.000 = 96.000 (chênh 4.000 vào điều chỉnh giá vốn).
    expect(await cost(T.ids.b1, pB)).toEqual({ cost: '32000', value: '96000' })

    // ── Cuối ngày HÔM QUA (CN1): O1 200k + O2 1.200k + máy 2 100k + O3 300k = 1.800.000 / 4 hóa đơn;
    // giá vốn 100k + 360k + 360k (B) + 59k + 177k = 1.056.000; khách Lan nợ thêm 200.000.
    const ys = (await eod('summary', yesterday)).sales
    expect(ys).toMatchObject({
      revenue: '1800000',
      invoiceCount: '4',
      netRevenue: '1800000',
      debtIncrease: '200000',
    })
    expect(ys.cogs).toBe('1056000')
    // Thu tiền mặt hôm qua: 200k + 1.200k + 100k (máy 2) + 100k (Lan trả) = 1.600.000.
    const ypay = Object.fromEntries(
      (await eod('summary', yesterday)).payments.map((p: any) => [p.method, p.amount]),
    )
    expect(ypay.CASH).toBe('1600000')
    const ycash = await eod('cash', yesterday)
    expect(ycash.totals).toEqual({ in: '1600000', out: '0', net: '1600000' })
    // Theo hàng hôm qua: A bán 10 + 30 + 5 + 15 = 60; B 12.
    const yp = Object.fromEntries((await eod('products', yesterday)).items.map((x: any) => [x.productId, x]))
    expect(yp[pA]).toMatchObject({ qtySold: '60' })
    expect(yp[pB]).toMatchObject({ qtySold: '12' })

    // ── Cuối ngày HÔM NAY: CN1 chỉ có hủy máy 2 (ghi âm vào ngày hủy); CN2 máy 3 bán 88.000, giá vốn 45.600 (đã tính lại).
    const ts1 = (await eod('summary', today)).sales
    expect(ts1).toMatchObject({ revenue: '-100000', cancelledCount: '1' })
    expect(ts1.cogs).toBe('-59000')
    const ts2 = (await eod('summary', today, B())).sales
    expect(ts2).toMatchObject({ revenue: '88000', invoiceCount: '1' })
    expect(ts2.cogs).toBe('45600')

    // Công nợ Lan 200.000.
    expect(ok(await T.api('GET', `/api/v1/partners/customers/${lan}`, A()), 200).debt).toBe('200000')
    // Báo cáo không còn "đang tính lại".
    expect((await T.api('GET', `${R}/dashboard`, A())).body.costRecalculating ?? false).toBe(false)
    snapYesterday = { summary: await eod('summary', yesterday), sales: await eod('sales', yesterday) }
    await check()
  })

  it('khóa sổ đến hôm qua → hóa đơn offline muộn của hôm qua ghi vào lúc nhận + cần xem; số hôm qua giữ nguyên', async () => {
    await q(`UPDATE branches SET lock_date = $2::date WHERE id = $1`, [T.ids.b1, yesterday])
    try {
      const [r] = await sync(offline(at(yesterday, '15:00'), [{ productId: pA, qty: '2', price: '20000' }]))
      expect(r.status).toBe('ACCEPTED')
      expect(day(new Date(r.txnTime))).toBe(today)
      expect(r.warnings.map((w: any) => w.code)).toContain('PERIOD_LOCKED')
      expect(await eod('summary', yesterday)).toEqual(snapYesterday.summary)
      expect(await eod('sales', yesterday)).toEqual(snapYesterday.sales)
      // Ngày trước hôm qua (không có giao dịch) vẫn trống.
      expect((await eod('summary', dayBefore)).sales.revenue).toBe('0')
      // Hóa đơn ghi hôm nay: giá vốn theo bình quân hiện tại 11.800.
      expect(await docValue(r.invoiceId, T.ids.b1)).toBe('-23600.0000')
      // Hủy hóa đơn của ngày đã khóa → chặn.
      const c = await cmd('POST', `${INV}/${o[0].invoiceId}/cancel`, { reason: 'thử' })
      expect(c.body.code).toBe('PERIOD_LOCKED')
    } finally {
      await q(`UPDATE branches SET lock_date = NULL WHERE id = $1`, [T.ids.b1])
    }
    await check()
  })
})

describe('CR-060 — hóa đơn offline trả qua tài khoản "chỉ người được chọn"', () => {
  it('thu ngân không có tên trong tài khoản → hóa đơn vẫn nhận, gắn "cần xem" FUND_NOT_ALLOWED', async () => {
    const w = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const p = await product('Hàng CR060 offline', '50000')
    await receive(A(), w, p, '5', '30000')
    const bank = ok(
      await T.api('POST', '/api/v1/cashbook/funds', {
        ...A(),
        body: {
          type: 'BANK',
          name: `NH CR060 ${randomUUID().slice(0, 4)}`,
          branchIds: [T.ids.b1],
          restrictUsers: true,
          userIds: [T.ids.admin],
        },
      }),
    )
    const inv = offline(new Date(Date.now() - 60_000), [{ productId: p, qty: '1', price: '50000' }])
    inv.invoice.payments = [{ method: 'BANK_TRANSFER', amount: '50000', fundId: bank.id } as any]
    const [res] = await sync(inv)
    expect(res.status, JSON.stringify(res)).toBe('ACCEPTED')
    const review = ok(await T.api('GET', '/api/v1/sync/offline-issues?kind=REVIEW', A()), 200).items
    const r = review.find((i: any) => i.invoiceId === res.invoiceId)
    expect(r.reasons.join(' ')).toMatch(/không được phân quyền dùng tài khoản/)
  })
})
