/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S13 — trả hàng, đổi hàng, trả hàng nhập (04 C3, 05 C4b, 12 §1.3, §1.4): trả 3 lần 1 dòng → tổng hoàn = gốc từng cột;
 * giảm giá hóa đơn → hoàn theo tỷ lệ; khách lẻ hoàn ngay / khách có hồ sơ ghi có; đổi hàng chênh lệch dương / âm (1 giao dịch);
 * trả hóa đơn chi nhánh khác → chặn; quá hạn trả; trả song song; hủy phiếu trả (QĐ-11 = B);
 * trả NCC: giá trị kho / giá vốn / cost_adjustment theo 12 §1.4, vượt tồn → chặn, theo phiếu nhập + chi phí hoàn, hủy.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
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
const RET = '/api/v1/sales/returns'
const PRT = '/api/v1/purchasing/purchase-returns'
const int = (v: string) => Number.parseInt(v, 10)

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
const receive = async (
  productId: string,
  qty: string,
  unitPrice: string,
  extra: Record<string, unknown> = {},
) => {
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId, qty, unitPrice }],
    ...extra,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const stock = async (productId: string) => {
  const [c] = await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  return {
    onHand: c?.onHand.toString() ?? '0',
    cost: c?.avgCost.toString() ?? '0',
    value: c?.value.toString() ?? '0',
  }
}
const fund = async () =>
  (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing as string
const sell = async (lines: unknown[], extra: Record<string, unknown> = {}, pay?: string) => {
  const quote = (await T.api('POST', `${INV}/quote`, { ...H(), body: { lines, ...extra } })).body
  const r = await cmd('POST', INV, {
    lines,
    payments: [{ method: 'CASH', amount: pay ?? quote.payable }],
    ...extra,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return { ...r.body, payable: quote.payable as string }
}
const lineOf = async (invoiceId: string, i = 0) =>
  (await T.api('GET', `${INV}/${invoiceId}/returnable`, H())).body.lines[i]

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm trả thử' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC trả thử' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('S13 — trả hàng theo hóa đơn', () => {
  it('trả 3 lần 1 dòng (1 + 1 + phần còn lại) → tổng hoàn = gross gốc, từng cột thuế khớp; tồn + giá vốn trở lại', async () => {
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [
        { scope: 'SYSTEM', key: 'vat_enabled', value: true },
        { scope: 'SYSTEM', key: 'vat_default_rate', value: 8 },
      ],
    })
    try {
      const p = await product('Dầu gội', '40000')
      await receive(p.id, '10', '25000')
      const before = await stock(p.id)
      // 3 × 40.000 = 120.000 − giảm 20.000 = gross 100.000 → net_unit_price 33.333,333333
      const inv = await sell([{ productId: p.id, qty: '3' }], { discount: '20000' })
      const line = (await q(`SELECT * FROM invoice_lines WHERE invoice_id = $1`, [inv.docId]))[0]
      expect(line.gross_amount).toBe('100000.00')
      const refunds: any[] = []
      for (const n of ['1', '1', '1']) {
        const l = await lineOf(inv.docId)
        const r = await cmd('POST', RET, {
          invoiceId: inv.docId,
          lines: [{ invoiceLineId: l.invoiceLineId, qty: n }],
        })
        expect(r.status, JSON.stringify(r.body)).toBe(201)
        expect(r.body.code).toMatch(/^TH/)
        refunds.push((await T.api('GET', `${RET}/${r.body.docId}`, H())).body.lines[0])
      }
      expect(refunds.map((x) => x.refundGross)).toEqual(['33333', '33333', '33334'])
      expect(refunds.map((x) => x.isFinal)).toEqual([false, false, true])
      const sum = (k: string) => refunds.reduce((t, x) => t + int(x[k]), 0)
      expect(sum('refundGross')).toBe(100000)
      expect(sum('refundPreTax')).toBe(int(line.pre_tax_amount))
      expect(sum('refundVat')).toBe(int(line.vat_amount))
      const after = (
        await q(`SELECT qty_returned::text, refunded_gross::text FROM invoice_lines WHERE id = $1`, [line.id])
      )[0]
      expect(after).toEqual({ qty_returned: '3.0000', refunded_gross: '100000.00' })
      expect(await stock(p.id)).toEqual(before)
      // Trả tiếp → vượt số đã mua.
      const over = await cmd('POST', RET, {
        invoiceId: inv.docId,
        lines: [{ invoiceLineId: line.id, qty: '1' }],
      })
      expect(over.body.code).toBe('RETURN_EXCEEDS_SOLD')
    } finally {
      await T.api('PUT', '/api/v1/platform/settings', {
        ...H(),
        body: [{ scope: 'SYSTEM', key: 'vat_enabled', value: false }],
      })
    }
    await check()
  })

  it('hóa đơn 1.000.000 giảm 10%, trả hàng 400.000 → hoàn 360.000 (04 C3 nghiệm thu 2); khách lẻ hoàn ngay', async () => {
    const a = await product('Nồi cơm', '400000')
    const b = await product('Chảo', '600000')
    await receive(a.id, '5', '300000')
    await receive(b.id, '5', '450000')
    const inv = await sell(
      [
        { productId: a.id, qty: '1' },
        { productId: b.id, qty: '1' },
      ],
      { discountRatio: '10' },
    )
    expect(inv.payable).toBe('900000')
    const f0 = await fund()
    const l = await lineOf(inv.docId, 0)
    const qt = (
      await T.api('POST', `${RET}/quote`, {
        ...H(),
        body: { invoiceId: inv.docId, lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }] },
      })
    ).body
    expect(qt.totals.payable).toBe('360000')
    // Khách lẻ hoàn thiếu → chặn (QĐ-13).
    const short = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '100000' }],
    })
    expect(short.body.code).toBe('WALKIN_DEBT_NOT_ALLOWED')
    const r = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(int(f0) - int(await fund())).toBe(360000)
    expect(
      (await q(`SELECT count(*)::int AS n FROM partner_ledger WHERE doc_id = $1`, [r.body.docId]))[0].n,
    ).toBe(0)
    await check()
  })

  it('khách có hồ sơ: hoàn 1 phần → phần còn lại thành khoản có (công nợ âm)', async () => {
    const p = await product('Bàn ủi', '200000')
    await receive(p.id, '5', '150000')
    const c = (
      await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { name: 'Chị Mai', phone: '0909777888' },
      })
    ).body
    const inv = await sell([{ productId: p.id, qty: '2' }], { customerId: c.id })
    const l = await lineOf(inv.docId)
    const r = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '2' }],
      refunds: [{ method: 'CASH', amount: '150000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const cu = (await T.api('GET', `/api/v1/partners/customers/${c.id}`, H())).body
    expect(cu.debt).toBe('-250000')
    expect(
      (
        await q(`SELECT total_net::text, invoice_count FROM customer_stats WHERE customer_id = $1`, [c.id])
      )[0],
    ).toEqual({
      total_net: '0.00',
      invoice_count: 1,
    })
    await check()
  })

  it('trả hóa đơn chi nhánh khác → chặn (QĐ-09); quá số ngày trả → cảnh báo / chặn theo thiết lập', async () => {
    const p = await product('Quạt', '300000')
    await receive(p.id, '3', '200000')
    const inv = await sell([{ productId: p.id, qty: '1' }])
    const l = await lineOf(inv.docId)
    const other = await cmd(
      'POST',
      RET,
      { invoiceId: inv.docId, lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }] },
      { branch: T.ids.b2 },
    )
    expect(other.body.code).toBe('BRANCH_SCOPE_DENIED')
    await q(`UPDATE invoices SET txn_time = now() - interval '10 days' WHERE id = $1`, [inv.docId])
    const warn = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.warnings
    expect(warn[0].code).toBe('RETURN_PERIOD_EXPIRED')
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'return_overdue_rule', value: 'BLOCK' }],
    })
    const blocked = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
    })
    expect(blocked.body.code).toBe('RETURN_PERIOD_EXPIRED')
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'return_overdue_rule', value: 'WARN' }],
    })
    const ok = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    expect(ok.body.warnings.map((w: any) => w.code)).toContain('RETURN_PERIOD_EXPIRED')
    await q(`UPDATE invoices SET txn_time = now() WHERE id = $1`, [inv.docId])
  })

  it('2 phiếu trả song song cùng dòng còn 1 → đúng 1 phiếu được lập', async () => {
    const p = await product('Ấm siêu tốc', '250000')
    await receive(p.id, '3', '180000')
    const inv = await sell([{ productId: p.id, qty: '1' }])
    const l = await lineOf(inv.docId)
    const rs = await Promise.all(
      [1, 2].map(() =>
        cmd('POST', RET, { invoiceId: inv.docId, lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }] }),
      ),
    )
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    const bad = rs.find((r) => r.status !== 201)!
    expect(['VERSION_CONFLICT', 'RETURN_EXCEEDS_SOLD']).toContain(bad.body.code)
    expect(
      (await q(`SELECT qty_returned::text FROM invoice_lines WHERE id = $1`, [l.invoiceLineId]))[0]
        .qty_returned,
    ).toBe('1.0000')
    await check()
  })

  it('hủy phiếu trả → tồn, công nợ, quỹ về như trước khi trả; dòng gốc trả lại được', async () => {
    const p = await product('Máy xay', '500000')
    await receive(p.id, '5', '350000')
    const inv = await sell([{ productId: p.id, qty: '2' }])
    const s0 = await stock(p.id)
    const f0 = await fund()
    const l = await lineOf(inv.docId)
    const r = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '2' }],
    })
    expect(int(f0) - int(await fund())).toBe(1000000)
    const c = await cmd('POST', `${RET}/${r.body.docId}/cancel`, { reason: 'nhầm phiếu' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await stock(p.id)).toEqual(s0)
    expect(await fund()).toBe(f0)
    expect((await lineOf(inv.docId)).remaining).toBe('2')
    expect((await T.api('GET', `${RET}/${r.body.docId}`, H())).body.status).toBe('CANCELLED')
    await check()
  })
})

describe('Lỗi #1 (kiểm tra tự động) — hoàn tiền mặt khi quỹ âm', () => {
  it('tắt "chặn chi vượt quỹ" → hoàn được; bật → CASH_OVERDRAFT', async () => {
    const setBlock = (v: boolean) =>
      T.api('PUT', '/api/v1/platform/settings', {
        ...H(),
        body: [{ scope: 'SYSTEM', key: 'block_cash_overdraft', value: v }],
      })
    const p = await product('Hàng trả quỹ âm', '50000')
    await receive(p.id, '5', '30000')
    const out = (await T.api('GET', '/api/v1/cashbook/voucher-types?direction=OUT', H())).body.items
    // Chi hết quỹ tiền mặt + 1 triệu → quỹ âm.
    const bal = int(await fund())
    const pc = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash,
      voucherTypeId: out[0].id,
      amount: String(Math.max(bal, 0) + 1_000_000),
      payerPayeeName: 'Chi thử',
    })
    expect(pc.status, JSON.stringify(pc.body)).toBe(201)
    expect(int(await fund())).toBeLessThan(0)
    const quick = { lines: [{ productId: p.id, qty: '1', unitPrice: '50000' }] }
    expect((await setBlock(false)).status).toBeLessThan(300)
    const r1 = await cmd('POST', RET, quick)
    expect(r1.status, JSON.stringify(r1.body)).toBe(201)
    expect((await setBlock(true)).status).toBeLessThan(300)
    const r2 = await cmd('POST', RET, quick)
    expect(r2.body.code).toBe('CASH_OVERDRAFT')
    await setBlock(false)
    await check()
  })
})

describe('S13 — đổi hàng (1 giao dịch)', () => {
  it('trả 300.000, lấy hàng 500.000 → khách trả thêm 200.000; tồn hàng trả +, hàng mới −', async () => {
    const a = await product('Áo thun', '300000')
    const b = await product('Áo khoác', '500000')
    await receive(a.id, '5', '200000')
    await receive(b.id, '5', '350000')
    const inv = await sell([{ productId: a.id, qty: '1' }])
    const sa = await stock(a.id)
    const sb = await stock(b.id)
    const f0 = await fund()
    const l = await lineOf(inv.docId)
    const body = {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
      exchange: { lines: [{ productId: b.id, qty: '1' }] },
    }
    expect((await T.api('POST', `${RET}/quote`, { ...H(), body })).body.difference).toBe('200000')
    const r = await cmd('POST', RET, body)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.related[0].code).toMatch(/^HD/)
    expect(int(await fund()) - int(f0)).toBe(200000)
    expect(int((await stock(a.id)).onHand) - int(sa.onHand)).toBe(1)
    expect(int(sb.onHand) - int((await stock(b.id)).onHand)).toBe(1)
    const ret = (await T.api('GET', `${RET}/${r.body.docId}`, H())).body
    expect(ret.type).toBe('EXCHANGE')
    expect(ret.exchangeInvoice.code).toBe(r.body.related[0].code)
    await check()
  })

  it('trả 500.000, lấy hàng 300.000 → hoàn khách 200.000', async () => {
    const a = await product('Giày', '500000')
    const b = await product('Dép', '300000')
    await receive(a.id, '5', '300000')
    await receive(b.id, '5', '200000')
    const inv = await sell([{ productId: a.id, qty: '1' }])
    const f0 = await fund()
    const l = await lineOf(inv.docId)
    const r = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: l.invoiceLineId, qty: '1' }],
      exchange: { lines: [{ productId: b.id, qty: '1' }] },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(int(f0) - int(await fund())).toBe(200000)
    const x = (await T.api('GET', `${INV}/${r.body.related[0].docId}`, H())).body
    expect(x.totals).toMatchObject({ total: '300000', paid: '300000', debt: '0' })
    await check()
  })
})

describe('S13 — trả hàng nhập', () => {
  it('tồn 10 giá trị 1.000.000, trả NCC 4 giá 90.000 → tồn 6, giá trị 640.000, giá vốn 106.666,666667 (05 C4b nghiệm thu 1)', async () => {
    const p = await product('Bột ngọt', '150000')
    await receive(p.id, '10', '100000')
    const d0 = (await T.api('GET', `/api/v1/partners/suppliers/${sup}`, H())).body.debt as string
    const r = await cmd('POST', PRT, {
      supplierId: sup,
      warehouseId: wh,
      lines: [{ productId: p.id, qty: '4', returnPrice: '90000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^THN/)
    expect(await stock(p.id)).toEqual({ onHand: '6', cost: '106666.666667', value: '640000' })
    const d1 = (await T.api('GET', `/api/v1/partners/suppliers/${sup}`, H())).body.debt as string
    expect(int(d0) - int(d1)).toBe(360000)
    // Vượt tồn → chặn.
    const over = await cmd('POST', PRT, {
      supplierId: sup,
      warehouseId: wh,
      lines: [{ productId: p.id, qty: '8', returnPrice: '90000' }],
    })
    expect(over.body.code).toBe('SUPPLIER_RETURN_EXCEEDS_STOCK')
    await check()
  })

  it('vét hết tồn: giá trị về 0, giá vốn giữ; cost_adjustment = giá trị tồn − giá trị trả (−80.000 / +100.000)', async () => {
    const p = await product('Hạt nêm', '150000')
    await receive(p.id, '4', '100000')
    const r = await cmd('POST', PRT, {
      supplierId: sup,
      warehouseId: wh,
      lines: [{ productId: p.id, qty: '4', returnPrice: '120000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await stock(p.id)).toEqual({ onHand: '0', cost: '100000', value: '0' })
    const l = (await T.api('GET', `${PRT}/${r.body.docId}`, H())).body.lines[0]
    expect(l.costAdjustment).toBe('-80000')
    const p2 = await product('Nước tương', '50000')
    await receive(p2.id, '4', '100000')
    const r2 = await cmd('POST', PRT, {
      supplierId: sup,
      warehouseId: wh,
      lines: [{ productId: p2.id, qty: '4', returnPrice: '75000' }],
    })
    const l2 = (await T.api('GET', `${PRT}/${r2.body.docId}`, H())).body.lines[0]
    expect(l2.costAdjustment).toBe('100000')
    await check()
  })

  it('theo phiếu nhập: SL ≤ đã nhập − đã trả, chi phí hoàn theo tỷ lệ, NCC trả tiền → phiếu thu; hủy → về như cũ', async () => {
    const p = await product('Đường', '30000')
    const ct = await T.api('POST', '/api/v1/purchasing/cost-types', {
      ...H(),
      body: { name: 'Vận chuyển hoàn', kind: 'SUPPLIER', value: '10000', refundable: true },
    })
    expect(ct.status, JSON.stringify(ct.body)).toBe(201)
    const vc = ct.body.id
    const rec = await receive(p.id, '10', '20000', { costs: [{ costTypeId: vc, value: '10000' }] })
    const ret = (await T.api('GET', `/api/v1/purchasing/purchase-receipts/${rec.docId}/returnable`, H())).body
    expect(ret.lines[0]).toMatchObject({ remaining: '10', returnPrice: '20000' })
    expect(ret.refundableCostTotal).toBe('10000')
    const s0 = await stock(p.id)
    const f0 = await fund()
    const body = {
      purchaseReceiptId: rec.docId,
      lines: [{ purchaseReceiptLineId: ret.lines[0].purchaseReceiptLineId, qty: '5' }],
      supplierPaid: { amount: '105000', fundId: cash },
    }
    const pv = (await T.api('POST', `${PRT}/preview`, { ...H(), body })).body
    expect(pv).toMatchObject({
      totalReturn: '100000',
      refundableCosts: '5000',
      supplierPaid: '105000',
      debtChange: '0',
    })
    const r = await cmd('POST', PRT, body)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(int(await fund()) - int(f0)).toBe(105000)
    // giá nhập 21.000 (20.000 + 1.000 chi phí) × 5 = 105.000 ra khỏi kho → giá vốn giữ 21.000
    expect(await stock(p.id)).toEqual({ onHand: '5', cost: '21000', value: '105000' })
    const over = await cmd('POST', PRT, {
      purchaseReceiptId: rec.docId,
      lines: [{ purchaseReceiptLineId: ret.lines[0].purchaseReceiptLineId, qty: '6' }],
    })
    expect(over.body.code).toBe('RETURN_EXCEEDS_SOLD')
    const c = await cmd('POST', `${PRT}/${r.body.docId}/cancel`, { reason: 'NCC không nhận' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await stock(p.id)).toEqual(s0)
    expect(await fund()).toBe(f0)
    expect(
      (await T.api('GET', `/api/v1/purchasing/purchase-receipts/${rec.docId}/returnable`, H())).body.lines[0]
        .remaining,
    ).toBe('10')
    await check()
  })
})
