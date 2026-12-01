/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * KT2 (gọn) — kiểm tích hợp lát 2 trên 2 chi nhánh, 2 ngày giả lập ("hôm qua" ghi qua bộ ghi sổ với giờ quá khứ):
 * nhập → bán (nhiều phương thức, khách lẻ, khách nợ) → trả 1 phần → đổi hàng → hủy hóa đơn hôm qua → sửa hóa đơn →
 * chuyển hàng (1 phiếu nhận, 1 phiếu báo lệch) → kiểm kho có bán xen ngang → ca máy bán → so báo cáo cuối ngày, thẻ kho,
 * giá vốn, công nợ, sổ quỹ với số tính tay. Thêm: 5 máy bán + 1 kiểm kho + 1 phiếu chuyển cùng lúc trên cùng 1 hàng.
 * Kết quả ghi ở docs/kiem-tra/KT2.md.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, invoiceAt, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let pos: string
let w11: string
let w21: string
let sup: string
let catId: string
let cashFund: string
let bank: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const B = (): Call => ({ token: admin, branch: T.ids.b2 })
const P = (): Call => ({ token: pos, branch: T.ids.b1 })
const cmd = (method: string, path: string, body: unknown, c: Call = A(), key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const INV = '/api/v1/sales/invoices'
const RET = '/api/v1/sales/returns'
const TR = '/api/v1/inventory/transfers'
const KK = '/api/v1/inventory/stocktakes'
const SH = '/api/v1/sales/shifts'
const R = '/api/v1/reports'
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const today = day(new Date())
const yesterdayAt = new Date(Date.now() - 26 * 3600_000)
const yesterday = day(yesterdayAt)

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
        barcode: `7722${String(++pSeq).padStart(8, '0')}`,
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
        supplierId: c.branch === T.ids.b1 ? sup : null,
        lines: [{ productId, qty, unitPrice }],
      },
      c,
    ),
  )
const sell = async (
  lines: unknown[],
  payments: unknown[],
  extra: Record<string, unknown> = {},
  c: Call = A(),
) => ok(await cmd('POST', INV, { lines, payments, ...extra }, c))
const cash = (amount: string) => ({ method: 'CASH', amount })
const onHand = async (productId: string, warehouseId: string) =>
  (await StockQuery.onHand(T.t.pool, { warehouseId, productIds: [productId] }))[0]?.onHand.toString() ?? '0'
const avgCost = async (branchId: string, productId: string) => {
  const c = (await StockQuery.branchCost(T.t.pool, { branchId, productIds: [productId] }))[0]
  return { cost: c?.avgCost.toString() ?? '0', value: c?.value.toString() ?? '0' }
}
const lineOf = async (invoiceId: string, productId: string) =>
  (
    await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1 AND product_id = $2`, [invoiceId, productId])
  )[0].id as string
const eod = async (view: string, date = today, c: Call = A()) =>
  ok(await T.api('GET', `${R}/end-of-day?date=${date}&view=${view}`, c), 200)

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm KT2' } })).id
  const wh = await q(`SELECT id, branch_id FROM warehouses WHERE is_default ORDER BY code`)
  w11 = wh.find((w) => w.branch_id === T.ids.b1).id
  w21 = wh.find((w) => w.branch_id === T.ids.b2).id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC KT2' } })).id
  const funds = ok(await T.api('GET', '/api/v1/cashbook/funds', A()), 200).items
  cashFund = funds.find((f: any) => f.type === 'CASH').id
  bank = funds.find((f: any) => f.type === 'BANK').id
  const dev = ok(await T.api('POST', '/api/v1/platform/devices', { ...A(), body: { name: 'Quầy KT2' } }))
  pos = ok(await T.login('thungan', undefined, { deviceCode: dev.code }), 200).accessToken
}, 180_000)
afterAll(async () => T?.close())

describe('KT2 — kịch bản xuyên module, 2 chi nhánh, 2 ngày', () => {
  it('nhập → bán → trả → đổi → hủy hôm qua → sửa → chuyển / báo lệch → kiểm kho xen ngang → ca: số khớp tính tay', async () => {
    // ── Nhập: CN1 A 100 × 12.000, B 50 × 30.000; CN2 A 20 × 13.000.
    const pA = await product('Mì gói KT2', '20000')
    const pB = await product('Dầu ăn KT2', '50000')
    const nA = await receive(A(), w11, pA, '100', '12000')
    const nB = await receive(A(), w11, pB, '50', '30000')
    await receive(B(), w21, pA, '20', '13000')
    // Phiếu nhập CN1 thực tế làm từ hôm qua (trước Y1): Chủ cửa hàng đổi thời gian (S18) — có hàng để Y1 bán đúng giá vốn.
    for (const n of [nA, nB])
      ok(
        await cmd('POST', '/api/v1/platform/txn-time/change', {
          docType: 'PN',
          docId: n.docId,
          newTime: new Date(yesterdayAt.getTime() - 3600_000).toISOString(),
          reason: 'Nhập từ hôm qua',
        }),
        200,
      )

    // ── Ngày 1 (hôm qua) CN1: Y1 = A × 5 = 100.000 tiền mặt.
    const y1 = await invoiceAt(T, {
      branchId: T.ids.b1,
      warehouseId: w11,
      productId: pA,
      qty: '5',
      price: '20000',
      cashFund,
      at: yesterdayAt,
    })
    const yBefore = { summary: await eod('summary', yesterday), sales: await eod('sales', yesterday) }
    expect(yBefore.summary.sales).toMatchObject({
      revenue: '100000',
      invoiceCount: '1',
      netRevenue: '100000',
    })

    // ── Ngày 2 (hôm nay) CN1.
    // H1 khách lẻ: A×3 + B×1 = 110.000; tiền mặt 60.000 + chuyển khoản 50.000.
    const h1 = await sell(
      [
        { productId: pA, qty: '3' },
        { productId: pB, qty: '1' },
      ],
      [cash('60000'), { method: 'BANK_TRANSFER', amount: '50000', fundId: bank }],
    )
    // H2 khách Lan: B×2 = 100.000, trả 40.000 → nợ 60.000.
    const lan = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Chị Lan KT2', phone: '0909000222' },
      }),
    )
    await sell([{ productId: pB, qty: '2' }], [cash('40000')], { customerId: lan.id })
    // Trả 1 phần H1: A×1 → hoàn 20.000 tiền mặt (khách lẻ hoàn ngay).
    const r1 = ok(
      await cmd('POST', RET, {
        invoiceId: h1.docId,
        lines: [{ invoiceLineId: await lineOf(h1.docId, pA), qty: '1' }],
      }),
    )
    // Đổi hàng trên H1: trả A×1 (20.000), lấy B×1 (50.000) → khách trả thêm 30.000.
    const ex = ok(
      await cmd('POST', RET, {
        invoiceId: h1.docId,
        lines: [{ invoiceLineId: await lineOf(h1.docId, pA), qty: '1' }],
        exchange: { lines: [{ productId: pB, qty: '1' }] },
      }),
    )
    // Hủy Y1 (hóa đơn hôm qua) hôm nay.
    ok(await cmd('POST', `${INV}/${y1.docId}/cancel`, { reason: 'KT2 hủy hôm qua' }), 200)
    // Sửa H3: A×1 = 20.000 → A×2 = 40.000 (mã .01).
    const h3 = await sell([{ productId: pA, qty: '1' }], [cash('20000')])
    const h3e = ok(
      await cmd('POST', `${INV}/${h3.docId}/replace`, {
        lines: [{ productId: pA, qty: '2' }],
        payments: [cash('40000')],
      }),
      200,
    )
    expect(h3e.code).toBe(`${h3.code}.01`)

    // ── Chuyển CN1 → CN2: T1 A×4 nhận đủ; T2 A×2 bị báo lệch (chặn nhận, hiện cảnh báo).
    const t1 = ok(
      await cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: pA, qty: '4' }],
      }),
    )
    ok(await cmd('POST', `${TR}/${t1.docId}/receive`, {}, B()), 200)
    const t2 = ok(
      await cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: pA, qty: '2' }],
      }),
    )
    ok(await T.api('POST', `${TR}/${t2.docId}/discrepancies`, { ...B(), body: { note: 'Thiếu 1 gói' } }), 200)

    // ── Kiểm kho B có bán xen ngang: tồn lúc đếm 46 (50 − H1 1 − H2 2 − đổi 1), đếm 44; bán B×1 → 45; hoàn thành → −2 → 43.
    const kk = ok(
      await cmd('POST', KK, {
        action: 'draft',
        warehouseId: w11,
        lines: [{ productId: pB, actualQty: '44' }],
      }),
    )
    await sell([{ productId: pB, qty: '1' }], [cash('50000')])
    ok(await cmd('POST', `${KK}/${kk.docId}/complete`, {}), 200)

    // ── Ca máy bán (thu ngân): đầu ca 200.000, bán A×1 tiền mặt 20.000 → kết ca 220.000, lệch 0.
    const shift = ok(await cmd('POST', `${SH}/open`, { openingCash: '200000' }, P()))
    await sell([{ productId: pA, qty: '1' }], [cash('20000')], {}, P())
    const closed = ok(
      await T.api('POST', `${SH}/${shift.id}/close`, { ...P(), body: { actualCash: '220000' } }),
      200,
    )
    expect(closed).toMatchObject({ expectedCash: '220000', difference: '0' })

    // ═════ Đối chiếu với số tính tay ═════
    // Hôm qua: không đổi (QĐ-11 = B).
    expect(await eod('summary', yesterday)).toEqual(yBefore.summary)
    expect(await eod('sales', yesterday)).toEqual(yBefore.sales)

    // Hôm nay CN1 — doanh thu: H1 110k + H2 100k + HĐ đổi 50k + H3 20k − H3 (sửa) 20k + H3.01 40k + bán xen ngang 50k
    //   + máy bán 20k − Y1 (hủy) 100k = 270.000. Hóa đơn: 7 lập − 2 hủy = 5. Trả: R1 20k + đổi 20k = 40k / 2 phiếu.
    const s = (await eod('summary')).sales
    expect(s).toMatchObject({
      revenue: '270000',
      invoiceCount: '5',
      returnValue: '40000',
      returnCount: '2',
      netRevenue: '230000',
      cancelledCount: '1', // chỉ Y1 — sửa H3 không tính là hủy (bộ ghi sổ countCancelled: false), danh sách đã hủy vẫn có H3
      debtIncrease: '60000',
    })
    // Giá vốn (bình quân A 12.000, B 30.000): bán A 3+1+2+1 = 7, hủy H3 −1, hủy Y1 −5 → 1 A; trả A 2 → A −1 = −12.000;
    // bán B 1+2+1+1 = 5 → 150.000; tổng 138.000.
    expect(s.cogs).toBe('138000')
    // Bán hàng theo phương thức (thu từ hóa đơn): tiền mặt H1 60 + H2 40 + HĐ đổi 50 (thu đủ; tiền trả hàng chi riêng 20)
    // + H3 20 − 20 + H3.01 40 + xen ngang 50 + máy bán 20 − Y1 100 = 160k; chuyển khoản 50k.
    const pay = Object.fromEntries((await eod('summary')).payments.map((p: any) => [p.method, p.amount]))
    expect(pay.BANK_TRANSFER).toBe('50000')
    expect(pay.CASH).toBe('160000')

    // Danh sách chứng từ trong ngày: Σ dòng = tổng hợp; Y1 hủy = 1 dòng âm.
    const sl = await eod('sales')
    expect(sl.totals).toMatchObject({ revenue: '270000', returnValue: '40000', netRevenue: '230000' })
    expect(sl.items.filter((x: any) => x.code === y1.code).map((x: any) => [x.kind, x.netRevenue])).toEqual([
      ['CANCEL', '-100000'],
    ])

    // Theo hàng: SL bán thuần A = 3 + 1 + 2 + 1 − 1 − 5 = 1 (Y1 hủy hôm nay); trả A 2. B bán 5.
    const prods = Object.fromEntries((await eod('products')).items.map((x: any) => [x.productId, x]))
    expect(prods[pA]).toMatchObject({ qtySold: '1', qtyReturned: '2' })
    expect(prods[pB]).toMatchObject({ qtySold: '5', qtyReturned: '0' })

    // Tồn kho CN1: A 100 − 5 − 3 + 1 + 1 − 1 + 1 − 2 − 4 − 2 − 1 + 5 = 90; B 50 − 1 − 2 − 1 − 1 − 2 = 43. CN2: A 20 + 4 = 24 (T2 đang chuyển).
    expect(await onHand(pA, w11)).toBe('90')
    expect(await onHand(pB, w11)).toBe('43')
    expect(await onHand(pA, w21)).toBe('24')
    // Thẻ kho A CN1: Σ thay đổi = tồn.
    const card = ok(
      await T.api('GET', `/api/v1/inventory/stock-card?productId=${pA}&warehouseId=${w11}&limit=200`, A()),
      200,
    ).items
    expect(card.reduce((t: bigint, m: any) => t + BigInt(m.qtyChange.split('.')[0]), 0n).toString()).toBe(
      '90',
    )

    // Giá vốn: CN1 không đổi (chỉ xuất / trả theo giá vốn); CN2 = (20 × 13.000 + 4 × 12.000) / 24 = 12.833,333333 (giá vốn 6 số lẻ).
    expect(await avgCost(T.ids.b1, pA)).toEqual({ cost: '12000', value: '1080000' })
    expect(await avgCost(T.ids.b1, pB)).toEqual({ cost: '30000', value: '1290000' })
    expect(await avgCost(T.ids.b2, pA)).toEqual({ cost: '12833.333333', value: '308000' })

    // Công nợ: khách Lan nợ 60.000.
    expect(ok(await T.api('GET', `/api/v1/partners/customers/${lan.id}`, A()), 200).debt).toBe('60000')

    // Sổ quỹ hôm nay: Σ phiếu = tổng thu chi; thu − chi tiền mặt từ bán hàng khớp thẻ "Thu chi".
    const cb = await eod('cash')
    const sum = (dir: string) =>
      cb.items
        .filter((x: any) => x.direction === dir)
        .reduce((t: bigint, x: any) => t + BigInt(x.amount.split('.')[0]), 0n)
    expect(cb.totals).toMatchObject({ in: sum('IN').toString(), out: sum('OUT').toString() })
    // Thu 160k tiền mặt + 50k chuyển khoản; chi 2 phiếu trả hàng 20k + 20k (phiếu nhập hàng không trả tiền ngay).
    expect(cb.totals).toEqual({ in: '210000', out: '40000', net: '170000' })
    expect((await eod('summary')).cash.net).toBe(cb.totals.net)

    // Chứng từ đã hủy: Y1 (ngày gốc hôm qua) và H3 (thay bằng H3.01).
    const cd = ok(
      await T.api('GET', `${R}/cancelled-docs?from=${today}&to=${today}&docType=HD`, A()),
      200,
    ).items
    expect(cd.find((x: any) => x.code === y1.code)).toMatchObject({
      originalDate: yesterday,
      cancelDate: today,
    })
    expect(cd.find((x: any) => x.code === h3.code)).toMatchObject({ replacedByCode: h3e.code })

    // Tổng quan: cảnh báo báo lệch T2; hôm nay = cuối ngày.
    const dash = ok(await T.api('GET', `${R}/dashboard`, A()), 200)
    expect(dash.alerts.transferDiscrepancies.map((x: any) => x.code)).toContain(t2.code)
    expect(dash.today).toMatchObject({ revenue: '270000', netRevenue: '230000', invoiceCount: '5' })

    // Báo cáo ca: 1 hóa đơn của ca.
    expect(r1.code).toMatch(/^TH/)
    expect(ex.related[0].code).toMatch(/^HD/)
    await check()
  })
})

describe('KT2 — đồng thời: 5 máy bán + 1 kiểm kho + 1 phiếu chuyển trên cùng 1 hàng', () => {
  it('không lỗi máy chủ, không âm kho, tồn cuối = tồn đầu + lệch kiểm − Σ đã xuất thành công', async () => {
    const p = await product('Nước ngọt KT2', '10000')
    await receive(A(), w11, p, '20', '6000')
    // Phiếu kiểm đếm được 21 (thừa 1 so với tồn lúc đếm 20).
    const kk = ok(
      await cmd('POST', KK, {
        action: 'draft',
        warehouseId: w11,
        lines: [{ productId: p, actualQty: '21' }],
      }),
    )
    const jobs = [
      ...Array.from({ length: 5 }, () =>
        cmd('POST', INV, { lines: [{ productId: p, qty: '4' }], payments: [cash('40000')] }).then((r) => ({
          kind: 'HD',
          qty: 4n,
          r,
        })),
      ),
      cmd('POST', `${KK}/${kk.docId}/complete`, {}).then((r) => ({ kind: 'KK', qty: -1n, r })),
      cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: p, qty: '3' }],
      }).then((r) => ({ kind: 'CH', qty: 3n, r })),
    ]
    const res = await Promise.all(jobs)
    for (const x of res) {
      expect(x.r.status, `${x.kind} ${JSON.stringify(x.r.body)}`).toBeLessThan(500)
      if (x.r.status >= 400) expect(x.r.body.code).toBe('STOCK_INSUFFICIENT')
    }
    expect(res.find((x) => x.kind === 'KK')!.r.status).toBe(200) // kiểm kho cộng thêm → không bị chặn
    const out = res.filter((x) => x.r.status < 300).reduce((t, x) => t + x.qty, 0n)
    const end = await onHand(p, w11)
    expect(end).toBe((20n - out).toString())
    expect(BigInt(end) >= 0n).toBe(true)
    expect(res.filter((x) => x.kind === 'HD' && x.r.status === 201).length).toBeGreaterThanOrEqual(4)
    await check()
  })
})
