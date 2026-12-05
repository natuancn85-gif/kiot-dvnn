/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S11 — hóa đơn bán: 3 sổ + chỉ số mua của khách, chặn bán vượt tồn khi song song, chống bấm 2 lần, 3 chế độ thuế,
 * hàng cân, hủy ngày hôm sau (QĐ-11 = B), sửa → .01, khách lẻ (QĐ-13), PRICE_CHANGED, combo (dữ liệu giả), quyền.
 * Đồng bộ danh mục: mốc xid8 (giao dịch lấy số trước commit sau), phân trang, tombstone.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type PostingEngine, StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { POSTING_ENGINE } from '../src/modules/platform'
import { invoiceHandler } from '../src/modules/sales'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let wh: string
let cash: string
let bank: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'

let pSeq = 0
const product = async (name: string, price: string, extra: Record<string, unknown> = {}) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `9911${String(++pSeq).padStart(8, '0')}`,
      ...extra,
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
const onHand = async (productId: string) =>
  (
    await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  )[0]?.onHand.toString() ?? '0'
const fundClosing = async (fundId: string) =>
  (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${fundId}`, H())).body.closing as string
const setSettings = (items: { key: string; value: unknown; scope?: string; branchId?: string }[]) =>
  T.api('PUT', '/api/v1/platform/settings', {
    ...H(),
    body: items.map((x) => ({ scope: x.scope ?? 'SYSTEM', ...x })),
  })
const sale = (lines: unknown[], payments: unknown[], extra: Record<string, unknown> = {}) => ({
  lines,
  payments,
  ...extra,
})
const cashPay = (amount: string) => ({ method: 'CASH', amount })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm bán thử' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  const b = await T.api('POST', '/api/v1/cashbook/funds', {
    ...H(),
    body: {
      type: 'BANK',
      name: 'VCB bán hàng',
      accountNumber: '0071000999',
      bankName: 'VCB',
      branchIds: [T.ids.b1],
    },
  })
  expect(b.status, JSON.stringify(b.body)).toBe(201)
  bank = b.body.id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC hàng bán' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

describe('S11 — hóa đơn bán online', () => {
  it('khách lẻ trả tiền mặt 500 cho 400 → thừa 100; kho −2, quỹ +400, giá vốn dòng ghi bởi bộ ghi sổ', async () => {
    const p = await product('Nước suối', '200')
    await receive(p.id, '10', '120')
    const f0 = await fundClosing(cash)
    const r = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '2' }], [cashPay('500')], {
        expectedTotal: '400',
        priceBookId: 'GENERAL',
      }),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^HD\d+$/)
    expect(await onHand(p.id)).toBe('8')
    expect(Number.parseInt(await fundClosing(cash), 10) - Number.parseInt(f0, 10)).toBe(400)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.totals).toMatchObject({
      totalGoods: '400',
      total: '400',
      paid: '400',
      debt: '0',
      customerGiven: '500',
      change: '100',
    })
    expect(d.lines[0]).toMatchObject({
      qty: '2',
      unitPrice: '200',
      lineAmount: '400',
      unitCost: '120',
      costAmount: '240',
    })
    expect(d.vouchers).toHaveLength(1)
    await check()
  })

  it('bấm Thanh toán 2 lần (cùng Idempotency-Key) → 1 hóa đơn', async () => {
    const p = await product('Bánh quy', '15000')
    await receive(p.id, '5', '10000')
    const key = randomUUID()
    const body = sale([{ productId: p.id, qty: '1' }], [cashPay('15000')])
    const [a, b] = await Promise.all([cmd('POST', INV, body, {}, key), cmd('POST', INV, body, {}, key)])
    const ok = [a, b].filter((x) => x.status === 201)
    expect(ok.length).toBeGreaterThanOrEqual(1)
    for (const x of [a, b]) if (x.status !== 201) expect(x.body.code).toBe('IDEMPOTENCY_IN_PROGRESS')
    const again = await cmd('POST', INV, body, {}, key)
    expect(again.status).toBe(201)
    expect(again.body.docId).toBe(key)
    expect((await q(`SELECT count(*)::int AS n FROM invoices WHERE client_uuid = $1`, [key]))[0].n).toBe(1)
    expect(await onHand(p.id)).toBe('4')
    await check()
  })

  it('10 quầy cùng bán 1 hàng còn 5 → đúng 5 hóa đơn, 5 lỗi STOCK_INSUFFICIENT (QĐ-03)', async () => {
    const p = await product('Mì gói', '5000')
    await receive(p.id, '5', '3000')
    const rs = await Promise.all(
      Array.from({ length: 10 }, () =>
        cmd('POST', INV, sale([{ productId: p.id, qty: '1' }], [cashPay('5000')])),
      ),
    )
    expect(rs.filter((r) => r.status === 201)).toHaveLength(5)
    for (const r of rs.filter((x) => x.status !== 201))
      expect(r.body.code, JSON.stringify(r.body)).toBe('STOCK_INSUFFICIENT')
    expect(await onHand(p.id)).toBe('0')
    await check()
  }, 60_000)

  it('khách lẻ trả thiếu → WALKIN_DEBT_NOT_ALLOWED; chuyển khoản thừa → lỗi (QĐ-13)', async () => {
    const p = await product('Sữa hộp', '8000')
    await receive(p.id, '5', '6000')
    const r = await cmd('POST', INV, sale([{ productId: p.id, qty: '1' }], [cashPay('5000')]))
    expect(r.status).toBe(422)
    expect(r.body.code).toBe('WALKIN_DEBT_NOT_ALLOWED')
    const r2 = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1' }], [{ method: 'BANK_TRANSFER', amount: '9000', fundId: bank }]),
    )
    expect(r2.body.code, JSON.stringify(r2.body)).toBe('VALIDATION_FAILED')
    expect(await onHand(p.id)).toBe('5')
  })

  it('khách có hồ sơ trả thiếu → ghi nợ; chia 2 phương thức → 2 phiếu thu đúng quỹ; chỉ số mua của khách', async () => {
    const p = await product('Dầu ăn', '45000')
    await receive(p.id, '10', '40000')
    const c = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Chị Lan', phone: '0909111222' },
      })
    ).body
    const r = await cmd(
      'POST',
      INV,
      sale(
        [{ productId: p.id, qty: '3' }],
        [cashPay('50000'), { method: 'BANK_TRANSFER', amount: '60000', fundId: bank }],
        {
          customerId: c.id,
        },
      ),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.totals).toMatchObject({ total: '135000', paid: '110000', debt: '25000' })
    expect(d.vouchers.map((v: any) => [v.method, v.amount]).sort()).toEqual([
      ['BANK_TRANSFER', '60000'],
      ['CASH', '50000'],
    ])
    const cu = (await T.api('GET', `/api/v1/partners/customers/${c.id}`, H())).body
    expect(cu.debt).toBe('25000')
    expect(cu.totalInvoiced ?? cu.stats?.totalInvoiced).toBe('135000')
    expect(
      (await q(`SELECT invoice_count FROM customer_stats WHERE customer_id = $1`, [c.id]))[0].invoice_count,
    ).toBe(1)
    // Thu thêm nợ cũ trong lần mua sau: trả 45.000 + 25.000 nợ cũ.
    const r2 = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1' }], [cashPay('70000')], {
        customerId: c.id,
        collectOldDebt: '25000',
      }),
    )
    expect(r2.status, JSON.stringify(r2.body)).toBe(201)
    expect((await T.api('GET', `/api/v1/partners/customers/${c.id}`, H())).body.debt).toBe('0')
    await check()
  })

  it('3 chế độ thuế: tắt VAT / giá đã gồm thuế / giá chưa gồm thuế', async () => {
    const p = await product('Nước ngọt', '10000')
    await receive(p.id, '30', '7000')
    const quote = async () =>
      (await T.api('POST', `${INV}/quote`, { ...H(), body: { lines: [{ productId: p.id, qty: '3' }] } })).body
    const none = await quote()
    expect(none).toMatchObject({ taxMode: 'NONE', preTaxTotal: '30000', vatTotal: '0', payable: '30000' })
    try {
      expect(
        (
          await setSettings([
            { key: 'vat_enabled', value: true },
            { key: 'vat_default_rate', value: 10 },
          ])
        ).status,
      ).toBe(200)
      const inc = await quote()
      expect(inc).toMatchObject({
        taxMode: 'INCLUSIVE',
        preTaxTotal: '27273',
        vatTotal: '2727',
        payable: '30000',
      })
      await setSettings([{ key: 'price_includes_vat', value: false }])
      const exc = await quote()
      expect(exc).toMatchObject({
        taxMode: 'EXCLUSIVE',
        preTaxTotal: '30000',
        vatTotal: '3000',
        payable: '33000',
      })
      const r = await cmd(
        'POST',
        INV,
        sale([{ productId: p.id, qty: '3' }], [cashPay('33000')], { expectedTotal: '33000' }),
      )
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      expect(
        (await q(`SELECT tax_mode, vat_total::text FROM invoices WHERE id = $1`, [r.body.docId]))[0],
      ).toEqual({
        tax_mode: 'EXCLUSIVE',
        vat_total: '3000.00',
      })
    } finally {
      await setSettings([
        { key: 'vat_enabled', value: false },
        { key: 'price_includes_vat', value: true },
        { key: 'vat_default_rate', value: 8 },
      ])
    }
    await check()
  })

  it('hàng cân 0,335 kg × 10.005đ → thành tiền 3.352đ; giảm giá % làm tròn sau thành tiền', async () => {
    const p = await product('Thịt heo', '10005', { unitName: 'kg' })
    await receive(p.id, '5', '8000')
    const r = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '0.335', lineDiscountRatio: '10' }], [cashPay('3017')]),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d.lines[0]).toMatchObject({ lineAmount: '3352', lineDiscount: '335', grossAmount: '3017' })
    expect(await onHand(p.id)).toBe('4.665')
    await check()
  })

  it('làm tròn tiền mặt (nghìn) chỉ khi trả tiền mặt', async () => {
    const p = await product('Kẹo', '12400')
    await receive(p.id, '5', '9000')
    await setSettings([{ key: 'cash_rounding', value: 'THOUSAND', scope: 'BRANCH', branchId: T.ids.b1 }])
    const qc = (
      await T.api('POST', `${INV}/quote`, {
        ...H(),
        body: { lines: [{ productId: p.id, qty: '1' }], payments: [cashPay('20000')] },
      })
    ).body
    expect(qc).toMatchObject({ total: '12400', cashRounding: '-400', payable: '12000' })
    const qb = (
      await T.api('POST', `${INV}/quote`, {
        ...H(),
        body: {
          lines: [{ productId: p.id, qty: '1' }],
          payments: [{ method: 'BANK_TRANSFER', amount: '12400', fundId: bank }],
        },
      })
    ).body
    expect(qb.payable).toBe('12400')
    const r = await cmd('POST', INV, sale([{ productId: p.id, qty: '1' }], [cashPay('12000')]))
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    await setSettings([{ key: 'cash_rounding', value: 'NONE', scope: 'BRANCH', branchId: T.ids.b1 }])
    await check()
  })

  it('số POS hiển thị lệch số máy chủ → PRICE_CHANGED kèm số mới; không ghi gì', async () => {
    const p = await product('Cà phê gói', '30000')
    await receive(p.id, '5', '20000')
    const r = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1' }], [cashPay('30000')], { expectedTotal: '28000' }),
    )
    expect(r.status).toBe(422)
    expect(r.body.code).toBe('PRICE_CHANGED')
    expect(r.body.details.quote.payable).toBe('30000')
    expect(await onHand(p.id)).toBe('5')
  })

  it('KV-003: chọn giờ bán lúc lập → cần quyền; tương lai bị chặn; giờ lùi ghi đúng; gửi lại không đổi 2 lần', async () => {
    const p = await product('Kẹo dẻo', '10000')
    const pn = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: p.id, qty: '5', unitPrice: '6000' }],
    })
    // Phiếu nhập dời về 3 giờ trước để bán lùi 2 giờ không làm âm kho.
    const mv = await cmd('POST', '/api/v1/platform/txn-time/change', {
      docType: 'PN',
      docId: pn.body.docId,
      newTime: new Date(Date.now() - 3 * 3600_000).toISOString(),
    })
    expect(mv.status, JSON.stringify(mv.body)).toBe(200)
    const past = new Date(Date.now() - 2 * 3600_000).toISOString()
    const body = sale([{ productId: p.id, qty: '1' }], [cashPay('10000')], { saleTime: past })
    // Thu ngân chưa được gán quyền → 403, không ghi gì.
    const r0 = await cmd('POST', INV, body, { token: cashier })
    expect(r0.status, JSON.stringify(r0.body)).toBe(403)
    expect(await onHand(p.id)).toBe('5')
    // Giờ tương lai → lỗi.
    const fut = sale([{ productId: p.id, qty: '1' }], [cashPay('10000')], {
      saleTime: new Date(Date.now() + 3600_000).toISOString(),
    })
    expect((await cmd('POST', INV, fut)).body.code).toBe('VALIDATION_FAILED')
    // Lệch ≤ 60 giây coi như bây giờ, không cần quyền.
    const near = sale([{ productId: p.id, qty: '1' }], [cashPay('10000')], {
      saleTime: new Date(Date.now() - 20_000).toISOString(),
    })
    expect((await cmd('POST', INV, near, { token: cashier })).status).toBe(201)
    // Chủ cửa hàng: hóa đơn mang giờ đã chọn; gửi lại cùng khóa → cùng kết quả.
    const key = randomUUID()
    const r1 = await cmd('POST', INV, body, {}, key)
    expect(r1.status, JSON.stringify(r1.body)).toBe(201)
    expect(r1.body.warnings, JSON.stringify(r1.body)).toEqual([])
    expect(new Date(r1.body.txnTime).toISOString()).toBe(past)
    const row = (await q(`SELECT txn_time FROM invoices WHERE id = $1`, [r1.body.docId]))[0]
    expect(new Date(row.txn_time).toISOString()).toBe(past)
    const r2 = await cmd('POST', INV, body, {}, key)
    expect(r2.status).toBe(201)
    expect(r2.body.docId).toBe(r1.body.docId)
    expect(new Date(r2.body.txnTime).toISOString()).toBe(past)
    expect(await onHand(p.id)).toBe('3')
    // KV-016: lọc hóa đơn theo mã / tên hàng (màn trả hàng).
    const byName = (await T.api('GET', `${INV}?product=${encodeURIComponent('kẹo dẻo')}`, H())).body.items
    expect(byName.map((x: any) => x.id)).toContain(r1.body.docId)
    const byCode = (await T.api('GET', `${INV}?product=${p.code}`, H())).body.items
    expect(byCode.length).toBe(2)
    expect((await T.api('GET', `${INV}?product=khong-co-hang-nay`, H())).body.items).toEqual([])
    await check()
  })

  it('quyền: thu ngân không sửa giá, không giảm vượt giới hạn; được bán giá bảng giá', async () => {
    const p = await product('Bột giặt', '50000')
    await receive(p.id, '5', '40000')
    await setSettings([{ key: 'max_discount_ratio', value: 10 }])
    const C = { token: cashier }
    const r1 = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1', unitPrice: '45000' }], [cashPay('45000')]),
      C,
    )
    expect(r1.status).toBe(403)
    const r2 = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1', lineDiscountRatio: '20' }], [cashPay('40000')]),
      C,
    )
    expect(r2.status).toBe(403)
    const r3 = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '1', lineDiscountRatio: '10' }], [cashPay('45000')]),
      C,
    )
    expect(r3.status, JSON.stringify(r3.body)).toBe(201)
    // Thu ngân chỉ thấy hóa đơn của mình.
    const mine = (await T.api('GET', INV, { token: cashier, branch: T.ids.b1 })).body.items
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((x: any) => x.soldBy === T.ids.cashier)).toBe(true)
    // Thu ngân không hủy hóa đơn của người khác.
    const other = (
      await q(`SELECT id FROM invoices WHERE sold_by = $1 AND status = 'COMPLETED' LIMIT 1`, [T.ids.admin])
    )[0].id
    const c1 = await cmd('POST', `${INV}/${other}/cancel`, { reason: 'thử' }, C)
    expect(c1.body.code).toBe('PERMISSION_DENIED')
    // CR-054: hủy của mình cần Chủ cửa hàng cấp quyền "hủy của mình trong ca".
    const c0 = await cmd('POST', `${INV}/${r3.body.docId}/cancel`, { reason: 'khách đổi ý' }, C)
    expect(c0.body.code).toBe('PERMISSION_DENIED')
    await q(
      `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted) VALUES ($1,$2,'platform.doc_cancel.own_shift',true)`,
      [T.ids.cashier, T.ids.b1],
    )
    const c2 = await cmd('POST', `${INV}/${r3.body.docId}/cancel`, { reason: 'khách đổi ý' }, C)
    expect(c2.status, JSON.stringify(c2.body)).toBe(200)
    await setSettings([{ key: 'max_discount_ratio', value: 100 }])
    await check()
  })
})

describe('S11 — hủy / sửa (QĐ-11 = B)', () => {
  it('hủy hóa đơn hôm qua → hôm qua không đổi, hôm nay ghi âm; tồn và quỹ trở lại', async () => {
    const p = await product('Gạo 5kg', '100000')
    await receive(p.id, '10', '80000')
    // Hóa đơn "hôm qua": ghi qua bộ ghi sổ với giờ bán = hôm qua (như hóa đơn offline đến muộn).
    const engine = T.app.get<PostingEngine>(POSTING_ENGINE)
    const key = randomUUID()
    const yesterday = new Date(Date.now() - 26 * 3600_000)
    const lineId = randomUUID()
    const res = await engine.post(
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
            lineId,
            productId: p.id,
            baseProductId: p.id,
            isService: false,
            conversionValue: '1',
            qty: '2',
            baseQty: '2',
            basePrice: '100000',
            unitPrice: '100000',
            lineAmount: '200000',
            lineDiscount: '0',
            lineDiscountRatio: null,
            allocatedDocDiscount: '0',
            netAmount: '200000',
            vatRate: '0',
            preTaxAmount: '200000',
            vatAmount: '0',
            grossAmount: '200000',
            netUnitPrice: '100000',
            note: null,
            components: [],
          },
        ],
        surcharges: [],
        totals: {
          totalGoods: '200000',
          lineDiscountTotal: '0',
          discount: '0',
          discountRatio: null,
          preTaxTotal: '200000',
          vatTotal: '0',
          grossTotal: '200000',
          surchargeTotal: '0',
          total: '200000',
          cashRounding: '0',
          payable: '200000',
          paid: '200000',
          debt: '0',
          customerGiven: null,
          change: '0',
        },
        payments: [{ method: 'CASH', fundId: cash, fundIsCash: true, amount: '200000', bankRef: null }],
        collectOldDebt: '0',
        note: null,
        editedFromCode: null,
        clientUuid: key,
        createdBy: T.ids.admin,
        source: 'offline',
      },
      { clientUuid: key, actorId: T.ids.admin, branchId: T.ids.b1, source: 'offline', txnTime: yesterday },
    )
    const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
    const rev = async (d: string) =>
      (
        await q(
          `SELECT COALESCE(SUM(amount), 0)::text AS v FROM daily_branch_metrics
           WHERE branch_id = $1 AND business_date = $2 AND metric = 'REVENUE_PRE_TAX'`,
          [T.ids.b1, d],
        )
      )[0].v as string
    const y0 = await rev(day(yesterday))
    const t0 = await rev(day(new Date()))
    expect(y0).toBe('200000.0000')
    const c = await cmd('POST', `${INV}/${res.docId}/cancel`, { reason: 'nhập nhầm' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await rev(day(yesterday))).toBe(y0)
    expect(Number.parseInt(await rev(day(new Date())), 10) - Number.parseInt(t0, 10)).toBe(-200000)
    expect(await onHand(p.id)).toBe('10')
    const d = (await T.api('GET', `${INV}/${res.docId}`, H())).body
    expect(d.status).toBe('CANCELLED')
    expect(d.vouchers.filter((v: any) => v.isReversal)).toHaveLength(1)
    // Hủy lần 2 cùng khóa → kết quả cũ; khóa khác → DOC_STATUS_INVALID / đã hủy.
    await check()
  })

  it('sửa hóa đơn → bản mới HD….01 mang thời điểm sửa, bản cũ hủy, thanh toán chuyển sang bản mới', async () => {
    const p = await product('Nước mắm', '40000')
    await receive(p.id, '10', '30000')
    const c = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Anh Tư', phone: '0909333444' },
      })
    ).body
    const r = await cmd(
      'POST',
      INV,
      sale([{ productId: p.id, qty: '2' }], [cashPay('80000')], { customerId: c.id }),
    )
    expect(r.status).toBe(201)
    const f0 = await fundClosing(cash)
    const e = await cmd(
      'POST',
      `${INV}/${r.body.docId}/replace`,
      sale([{ productId: p.id, qty: '3' }], [cashPay('120000')], { customerId: c.id }),
    )
    expect(e.status, JSON.stringify(e.body)).toBe(200)
    expect(e.body.code).toBe(`${r.body.code}.01`)
    const old = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    const neu = (await T.api('GET', `${INV}/${e.body.docId}`, H())).body
    expect(old.status).toBe('CANCELLED')
    expect(old.replacedBy.code).toBe(e.body.code)
    expect(neu.editedFromCode).toBe(r.body.code)
    expect(neu.replaces.id).toBe(r.body.docId)
    expect(new Date(neu.txnTime).getTime()).toBeGreaterThan(new Date(old.txnTime).getTime())
    expect(await onHand(p.id)).toBe('7')
    // Quỹ: đảo 80.000 + thu 120.000.
    expect(Number.parseInt(await fundClosing(cash), 10) - Number.parseInt(f0, 10)).toBe(40000)
    expect((await T.api('GET', `/api/v1/partners/customers/${c.id}`, H())).body.debt).toBe('0')
    // Sửa tiếp → .02
    const e2 = await cmd(
      'POST',
      `${INV}/${e.body.docId}/replace`,
      sale([{ productId: p.id, qty: '1' }], [cashPay('40000')], { customerId: c.id }),
    )
    expect(e2.body.code).toBe(`${r.body.code}.02`)
    // Sửa bản đã hủy → lỗi
    const bad = await cmd(
      'POST',
      `${INV}/${r.body.docId}/replace`,
      sale([{ productId: p.id, qty: '1' }], [cashPay('40000')]),
    )
    expect(bad.body.code).toBe('DOC_STATUS_INVALID')
    await check()
  })

  it('đã phát hành HĐĐT → chặn hủy / sửa', async () => {
    const p = await product('Xà phòng', '20000')
    await receive(p.id, '5', '15000')
    const r = await cmd('POST', INV, sale([{ productId: p.id, qty: '1' }], [cashPay('20000')]))
    await q(`UPDATE invoices SET e_invoice_status = 'ISSUED' WHERE id = $1`, [r.body.docId])
    const c = await cmd('POST', `${INV}/${r.body.docId}/cancel`, { reason: 'thử' })
    expect(c.body.code, JSON.stringify(c.body)).toBe('EINVOICE_ISSUED')
    const e = await cmd(
      'POST',
      `${INV}/${r.body.docId}/replace`,
      sale([{ productId: p.id, qty: '1' }], [cashPay('20000')]),
    )
    expect(e.body.code).toBe('EINVOICE_ISSUED')
    await q(`UPDATE invoices SET e_invoice_status = 'NONE' WHERE id = $1`, [r.body.docId])
  })

  it('sao chép → dữ liệu giỏ hàng mới; danh sách lọc theo trạng thái', async () => {
    const one = (await q(`SELECT id FROM invoices WHERE status = 'COMPLETED' ORDER BY txn_time LIMIT 1`))[0]
      .id
    const cp = await T.api('POST', `${INV}/${one}/copy`, H())
    expect(cp.status).toBe(200)
    expect(cp.body.lines.length).toBeGreaterThan(0)
    expect(cp.body.payments).toEqual([])
    const l = (await T.api('GET', `${INV}?status=CANCELLED`, H())).body.items
    expect(l.length).toBeGreaterThan(0)
    expect(l.every((x: any) => x.status === 'CANCELLED')).toBe(true)
  })
})

describe('S11 — combo (dữ liệu giả, GĐ2) + dịch vụ', () => {
  it('combo xuất kho theo thành phần, tiền phân bổ theo giá thành phần, thành phần đóng băng', async () => {
    const a = await product('Bia lon', '15000')
    const b = await product('Đậu phộng', '10000')
    await receive(a.id, '20', '10000')
    await receive(b.id, '20', '6000')
    const combo = await product('Combo nhậu', '50000', { type: 'SERVICE' })
    await q(`UPDATE products SET type = 'COMBO' WHERE id = $1`, [combo.id])
    await q(
      `INSERT INTO product_formulas(id, product_id, component_id, quantity, txid) VALUES
       (gen_random_uuid(), $1, $2, 3, pg_current_xact_id()), (gen_random_uuid(), $1, $3, 1, pg_current_xact_id())`,
      [combo.id, a.id, b.id],
    )
    const svc = await product('Phí giao hàng', '15000', { type: 'SERVICE' })
    const r = await cmd(
      'POST',
      INV,
      sale(
        [
          { productId: combo.id, qty: '2' },
          { productId: svc.id, qty: '1' },
        ],
        [cashPay('115000')],
      ),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await onHand(a.id)).toBe('14')
    expect(await onHand(b.id)).toBe('18')
    const d = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    const comps = d.lines[0].components
    expect(comps.map((c: any) => c.qtyBase).sort()).toEqual(['2', '6'])
    // 100.000 phân bổ theo 45.000 : 10.000 → 81.818 + 18.182
    expect(comps.reduce((t: number, c: any) => t + Number.parseInt(c.allocatedAmount, 10), 0)).toBe(100000)
    // Đổi định mức sau khi bán → hóa đơn cũ giữ thành phần cũ.
    await q(`UPDATE product_formulas SET quantity = 6 WHERE product_id = $1 AND component_id = $2`, [
      combo.id,
      a.id,
    ])
    const d2 = (await T.api('GET', `${INV}/${r.body.docId}`, H())).body
    expect(d2.lines[0].components.map((c: any) => c.qtyBase).sort()).toEqual(['2', '6'])
    const c = await cmd('POST', `${INV}/${r.body.docId}/cancel`, { reason: 'thử combo' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await onHand(a.id)).toBe('20')
    await check()
  })
})

describe('S11 — đồng bộ danh mục xuống máy bán (12 §6.5)', () => {
  let dev: { id: string; code: string }
  let tok: string
  const S = (extra: Partial<Call> = {}): Call => ({ token: tok, branch: T.ids.b1, ...extra })
  const pullAll = async (entity: string, from?: string) => {
    const s = (await T.api('POST', '/api/v1/sync/sessions', { ...S(), body: from ? { fromTxid: from } : {} }))
      .body
    const items: any[] = []
    const tombs: any[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const r: any = (
        await T.api(
          'GET',
          `/api/v1/sync/sessions/${s.sessionId}/changes?entity=${entity}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
          S(),
        )
      ).body
      if (!r.items) throw new Error(JSON.stringify(r))
      items.push(...r.items)
      tombs.push(...r.tombstones)
      cursor = r.nextCursor
      pages++
    } while (cursor)
    const f = await T.api('POST', `/api/v1/sync/sessions/${s.sessionId}/finish`, S())
    expect(f.body.upperTxid).toBe(s.upperTxid)
    return { session: s, items, tombs, pages }
  }

  /**
   * Máy bán đồng bộ lặp lại từ mốc mới nhất tới khi thấy điều cần thấy. Mốc trên = xmin của CẢ cụm PostgreSQL: giao dịch đang mở
   * ở nơi khác (test song song trên CSDL khác, job nền) giữ mốc lại → phần thay đổi tới ở lượt sau — đúng thiết kế (12 §6.5).
   */
  const pullUntil = async (
    entity: string,
    from: string | undefined,
    done: (items: any[], tombs: any[]) => boolean,
  ) => {
    const items: any[] = []
    const tombs: any[] = []
    let mark = from
    let pages = 0
    // Chờ theo thời gian (không theo số lượt): CI chạy nhiều file test song song, giao dịch dài ở file khác (vd. lô hóa đơn
    // offline lớn của S20) có thể giữ mốc trên hơn 10 giây.
    const until = Date.now() + 25_000
    while (Date.now() < until) {
      const r = await pullAll(entity, mark)
      items.push(...r.items)
      tombs.push(...r.tombs)
      pages += r.pages
      mark = r.session.upperTxid
      if (done(items, tombs)) break
      await new Promise((ok) => setTimeout(ok, 100))
    }
    return { items, tombs, mark: mark!, pages }
  }

  beforeAll(async () => {
    dev = (await T.api('POST', '/api/v1/platform/devices', { ...H(), body: { name: 'Quầy đồng bộ' } })).body
    tok = (await T.login('thungan', undefined, { deviceCode: dev.code })).body.accessToken
  })

  it('lần đầu tải toàn bộ theo trang (txid, khóa); lần sau chỉ phần thay đổi', async () => {
    const n = (await q(`SELECT count(*)::int AS n FROM products`))[0].n
    const first = await pullUntil('products', undefined, (items) => new Set(items.map((x) => x.id)).size >= n)
    expect(new Set(first.items.map((x) => x.id)).size).toBe(n)
    expect(first.pages).toBeGreaterThan(1)
    expect(typeof first.items[0].base_price).toBe('string')
    const p = await product('Hàng mới đồng bộ', '1000')
    const next = await pullUntil('products', first.mark, (items) => items.some((x) => x.id === p.id))
    // Chỉ phần thay đổi: không tải lại hàng cũ.
    expect(next.items.map((x) => x.id)).toEqual([p.id])
    // Khách của chi nhánh khác không xuống máy CN1 (QĐ-09).
    await T.api('POST', '/api/v1/partners/customers', {
      ...H({ branch: T.ids.b2 }),
      body: { name: 'Khách CN2', phone: '0911000222' },
    })
    const cs = await pullAll('customers')
    expect(cs.items.every((x) => x.branch_id === T.ids.b1)).toBe(true)
  })

  it('giao dịch A lấy txid trước nhưng commit sau B → máy bán vẫn nhận đủ cả hai', async () => {
    const a = await product('Hàng A sync', '1000')
    const b = await product('Hàng B sync', '1000')
    const base = (await pullAll('products')).session.upperTxid
    const ca = new pg.Client({ connectionString: T.t.url })
    const cb = new pg.Client({ connectionString: T.t.url })
    await ca.connect()
    await cb.connect()
    try {
      await ca.query('BEGIN')
      await ca.query(`UPDATE products SET name = name || ' (A)' WHERE id = $1`, [a.id]) // A lấy txid trước
      await cb.query('BEGIN')
      await cb.query(`UPDATE products SET name = name || ' (B)' WHERE id = $1`, [b.id])
      await cb.query('COMMIT') // B commit trước
      const mid = await pullAll('products', base) // máy bán đồng bộ khi A còn mở
      // Mốc xmin là của cả cụm CSDL: khi test khác chạy song song, lần kéo này có thể còn chứa bản TẠO của A —
      // điều cần kiểm là bản SỬA của A (chưa commit) không lọt vào và không bị mốc vượt qua.
      const editedA = (x: any) => x.id === a.id && String(x.name).endsWith(' (A)')
      const editedB = (x: any) => x.id === b.id && String(x.name).endsWith(' (B)')
      expect(mid.items.some(editedA)).toBe(false)
      await ca.query('COMMIT')
      const after = await pullUntil(
        'products',
        mid.session.upperTxid,
        (items) => items.some(editedA) && [...mid.items, ...items].some(editedB),
      )
      expect(after.items.some(editedA)).toBe(true)
      expect([...mid.items, ...after.items].some(editedB)).toBe(true)
    } finally {
      await ca.end()
      await cb.end()
    }
  })

  it('gỡ hàng khỏi bảng giá → máy bán nhận tombstone; xóa mềm hàng → nằm trong luồng thay đổi', async () => {
    const p = await product('Hàng bảng giá', '20000')
    const book = await T.api('POST', '/api/v1/catalog/price-books', { ...H(), body: { name: 'Giá sỉ sync' } })
    expect(book.status, JSON.stringify(book.body)).toBe(201)
    await T.api('PUT', `/api/v1/catalog/price-books/${book.body.id}/items`, {
      ...H(),
      body: [{ productId: p.id, price: '18000' }],
    })
    const mine = (x: any) => x.product_id === p.id && x.price_book_id === book.body.id
    const s1 = await pullUntil('price_book_items', undefined, (items) => items.some(mine))
    expect(s1.items.some(mine)).toBe(true)
    await T.api('PUT', `/api/v1/catalog/price-books/${book.body.id}/items`, {
      ...H(),
      body: [{ productId: p.id, price: null }],
    })
    const s2 = await pullUntil('price_book_items', s1.mark, (_i, tombs) => tombs.length > 0)
    expect(s2.tombs).toEqual([
      { key: { price_book_id: book.body.id, product_id: p.id }, txid: expect.any(String) },
    ])
    expect(s2.items.filter(mine)).toHaveLength(0)
    // Bán bằng bảng giá này: hàng không còn trong bảng → theo quy tắc ngoài bảng giá (mặc định cho phép + cảnh báo).
    const qt = (
      await T.api('POST', `${INV}/quote`, {
        ...H(),
        body: { priceBookId: book.body.id, lines: [{ productId: p.id, qty: '1' }] },
      })
    ).body
    expect(qt.payable).toBe('20000')
    expect(qt.warnings[0].code).toBe('OUTSIDE_PRICE_BOOK')
  })

  it('tồn kho của chi nhánh đồng bộ theo mỗi lần bán; web (không có máy) không được mở phiên', async () => {
    const st = await pullAll('stock_balances')
    expect(st.items.length).toBeGreaterThan(0)
    expect(st.items.every((x) => x.branch_id === T.ids.b1)).toBe(true)
    expect(typeof st.items[0].on_hand).toBe('string')
    const r = await T.api('POST', '/api/v1/sync/sessions', { ...H(), body: {} })
    expect(r.body.code).toBe('VALIDATION_FAILED')
    const bad = await T.api('GET', `/api/v1/sync/sessions/${st.session.sessionId}/changes?entity=users`, S())
    expect(bad.status).toBe(400)
  })
})
