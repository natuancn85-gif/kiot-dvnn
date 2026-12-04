/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-044 — sửa lỗi lượt thử 100 lần (04/12/2026, tooling/tai/ket-qua/thu-100-20261204-1650.md).
 * T2: hủy / sửa hóa đơn còn phiếu trả → chặn. T3: hủy / sửa phiếu nhập còn phiếu trả hàng nhập → chặn.
 * Chạy bằng tài khoản app_rw (như chạy thật).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery, defaultInvariants } from '@kiot/posting-engine'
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
const PR = '/api/v1/purchasing/purchase-receipts'
const PRT = '/api/v1/purchasing/purchase-returns'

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
const onHand = async (productId: string) => {
  const [c] = await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  return c?.onHand.toString() ?? '0'
}
const sell = async (lines: unknown[], extra: Record<string, unknown> = {}) => {
  const quote = (await T.api('POST', `${INV}/quote`, { ...H(), body: { lines, ...extra } })).body
  const r = await cmd('POST', INV, { lines, payments: [{ method: 'CASH', amount: quote.payable }], ...extra })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const returnable = async (invoiceId: string) =>
  (await T.api('GET', `${INV}/${invoiceId}/returnable`, H())).body

beforeAll(async () => {
  T = await bootApp({}, { asAppRole: true })
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm thử 100' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const fr = await T.api('GET', '/api/v1/cashbook/funds', H())
  if (!fr.body.items) throw new Error(JSON.stringify(fr))
  cash = fr.body.items.find((f: any) => f.type === 'CASH').id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC thử 100' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('T2 — hóa đơn đã có phiếu trả', () => {
  it('hủy / sửa hóa đơn còn phiếu trả → DOC_HAS_ACTIVE_RETURNS (nêu mã TH); hủy phiếu trả rồi mới hủy được, tồn đúng', async () => {
    const a = await product('Bánh thử T2', '30000')
    const b = await product('Kẹo thử T2', '20000')
    await receive([
      { productId: a.id, qty: '10', unitPrice: '10000' },
      { productId: b.id, qty: '10', unitPrice: '10000' },
    ])
    const c = (await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách T2' } })).body
    const inv = await sell(
      [
        { productId: a.id, qty: '3' },
        { productId: b.id, qty: '1' },
      ],
      { customerId: c.id },
    )
    const rl = (await returnable(inv.docId)).lines
    const ret = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: rl[0].invoiceLineId, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '30000', fundId: cash }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    expect([await onHand(a.id), await onHand(b.id)]).toEqual(['8', '9'])

    const cancel = await cmd('POST', `${INV}/${inv.docId}/cancel`, { reason: 'thử hủy khi đã trả' })
    expect(cancel.status).toBe(422)
    expect(cancel.body.code).toBe('DOC_HAS_ACTIVE_RETURNS')
    expect(cancel.body.message).toContain(ret.body.code)
    expect(cancel.body.message).toContain(inv.code)

    const rep = await cmd('POST', `${INV}/${inv.docId}/replace`, {
      lines: [{ productId: a.id, qty: '2' }],
      customerId: c.id,
      payments: [{ method: 'CASH', amount: '60000' }],
    })
    expect(rep.body.code).toBe('DOC_HAS_ACTIVE_RETURNS')
    // không đổi gì
    expect([await onHand(a.id), await onHand(b.id)]).toEqual(['8', '9'])
    expect((await T.api('GET', `${INV}/${inv.docId}`, H())).body.status).toBe('COMPLETED')

    const cr = await cmd('POST', `${RET}/${ret.body.docId}/cancel`, { reason: 'trả nhầm' })
    expect(cr.status, JSON.stringify(cr.body)).toBe(200)
    const ok = await cmd('POST', `${INV}/${inv.docId}/cancel`, { reason: 'hủy sau khi hủy phiếu trả' })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect([await onHand(a.id), await onHand(b.id)]).toEqual(['10', '10'])
    const debt =
      (await q(`SELECT debt::text FROM customer_stats WHERE customer_id = $1`, [c.id]))[0]?.debt ?? '0'
    expect(Number.parseInt(debt, 10)).toBe(0)
    await check()
  })

  it('trả hàng hóa đơn đã hủy → chặn; trả và hủy chạy song song → không bao giờ cả hai cùng thành công', async () => {
    const p = await product('Nước thử T2 song song', '15000')
    await receive([{ productId: p.id, qty: '50', unitPrice: '5000' }])
    for (let i = 0; i < 6; i++) {
      const inv = await sell([{ productId: p.id, qty: '2' }])
      const line = (await returnable(inv.docId)).lines[0]
      const [r, c] = await Promise.all([
        cmd('POST', RET, { invoiceId: inv.docId, lines: [{ invoiceLineId: line.invoiceLineId, qty: '1' }] }),
        cmd('POST', `${INV}/${inv.docId}/cancel`, { reason: 'song song' }),
      ])
      expect(
        r.status === 201 && c.status === 200,
        `${JSON.stringify(r.body)} ${JSON.stringify(c.body)}`,
      ).toBe(false)
      if (c.status === 200) {
        const late = await cmd('POST', RET, {
          invoiceId: inv.docId,
          lines: [{ invoiceLineId: line.invoiceLineId, qty: '1' }],
        })
        expect(late.body.code).toBe('DOC_STATUS_INVALID')
      }
    }
    await check()
  })
})

describe('T3 — phiếu nhập đã có phiếu trả hàng nhập', () => {
  it('hủy / sửa phiếu nhập còn phiếu THN → DOC_HAS_ACTIVE_RETURNS (nêu mã THN); hủy THN rồi hủy được, tồn + nợ NCC về 0', async () => {
    const a = await product('Gạo thử T3', '30000')
    const s2 = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC T3' } })).body
      .id
    const rec = await cmd('POST', PR, {
      action: 'complete',
      warehouseId: wh,
      supplierId: s2,
      lines: [{ productId: a.id, qty: '10', unitPrice: '12000' }],
    })
    expect(rec.status, JSON.stringify(rec.body)).toBe(201)
    const rl = (await T.api('GET', `${PR}/${rec.body.docId}/returnable`, H())).body.lines[0]
    const ret = await cmd('POST', PRT, {
      purchaseReceiptId: rec.body.docId,
      lines: [{ purchaseReceiptLineId: rl.purchaseReceiptLineId, qty: '3' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    expect(await onHand(a.id)).toBe('7')

    const cancel = await cmd('POST', `${PR}/${rec.body.docId}/cancel`, { reason: 'thử' })
    expect(cancel.body.code).toBe('DOC_HAS_ACTIVE_RETURNS')
    expect(cancel.body.message).toContain(ret.body.code)
    const rep = await cmd('POST', `${PR}/${rec.body.docId}/replace`, {
      warehouseId: wh,
      supplierId: s2,
      lines: [{ productId: a.id, qty: '8', unitPrice: '12000' }],
    })
    expect(rep.body.code).toBe('DOC_HAS_ACTIVE_RETURNS')
    expect(await onHand(a.id)).toBe('7')

    expect((await cmd('POST', `${PRT}/${ret.body.docId}/cancel`, { reason: 'nhầm' })).status).toBe(200)
    const ok = await cmd('POST', `${PR}/${rec.body.docId}/cancel`, { reason: 'hủy sau' })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(await onHand(a.id)).toBe('0')
    const debt =
      (await q(`SELECT debt::text FROM supplier_stats WHERE supplier_id = $1`, [s2]))[0]?.debt ?? '0'
    expect(Number.parseInt(debt, 10)).toBe(0)
    await check()
  })
})

describe('T4 — trả hàng nhập nhanh', () => {
  it('không gửi kho → dùng kho mặc định của chi nhánh (xem trước + lập phiếu)', async () => {
    const p = await product('Hàng trả nhanh T4', '20000')
    await receive([{ productId: p.id, qty: '5', unitPrice: '8000' }])
    const body = { supplierId: sup, lines: [{ productId: p.id, qty: '2' }] }
    const pv = await T.api('POST', `${PRT}/preview`, { ...H(), body })
    expect(pv.status, JSON.stringify(pv.body)).toBe(200)
    expect(pv.body.totalReturn).toBe('16000')
    const r = await cmd('POST', PRT, body)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await onHand(p.id)).toBe('3')
    await check()
  })
})

describe('Kiểm tra số liệu bắt được lỗi nghiệp vụ (CR-044: bất biến 11b, 4c)', () => {
  it('11b: hóa đơn đã hủy còn phiếu trả hiệu lực → báo; 4c: nợ sau phiếu điều chỉnh ≠ số nợ mới → báo', async () => {
    const reg = defaultInvariants()
    expect(await reg.runAll(T.t.pool, ['11b', '4c'])).toEqual([])
    const p = await product('Hàng thử bất biến', '10000')
    await receive([{ productId: p.id, qty: '5', unitPrice: '5000' }])
    const inv = await sell([{ productId: p.id, qty: '2' }])
    const line = (await returnable(inv.docId)).lines[0]
    const ret = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: line.invoiceLineId, qty: '1' }],
    })
    expect(ret.status).toBe(201)
    // Giả lập dữ liệu do lỗi cũ (T2): hóa đơn bị hủy dù còn phiếu trả.
    await q(
      `UPDATE posted_documents SET status = 'CANCELLED', cancelled_at = now() WHERE doc_type = 'HD' AND doc_id = $1`,
      [inv.docId],
    )
    const probs = await reg.runAll(T.t.pool, ['11b'])
    await q(
      `UPDATE posted_documents SET status = 'POSTED', cancelled_at = NULL WHERE doc_type = 'HD' AND doc_id = $1`,
      [inv.docId],
    )
    expect(probs.map((x) => x.message)).toEqual(['HD đã hủy nhưng còn phiếu trả hiệu lực'])
    expect(probs[0]!.details).toMatchObject({ goc: inv.code, phieu_tra: ret.body.code })

    // 4c: điều chỉnh nợ khách đang âm (lỗi L1 cũ) — đúng thì không báo; sửa tay new_debt lệch → báo.
    const c = (await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách 4c' } })).body
    for (const newDebt of ['-50000', '0', '30000']) {
      const r = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
        partnerType: 'CUSTOMER',
        partnerId: c.id,
        newDebt,
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      const debt = (await q(`SELECT debt::text FROM customer_stats WHERE customer_id = $1`, [c.id]))[0].debt
      expect(Number.parseInt(debt, 10)).toBe(Number.parseInt(newDebt, 10))
    }
    expect(await reg.runAll(T.t.pool, ['4c'])).toEqual([])
    await q(`UPDATE debt_adjustments SET new_debt = new_debt + 1 WHERE partner_id = $1`, [c.id])
    expect((await reg.runAll(T.t.pool, ['4c'])).length).toBe(3)
    await q(`UPDATE debt_adjustments SET new_debt = new_debt - 1 WHERE partner_id = $1`, [c.id])
    await check()
  })
})
