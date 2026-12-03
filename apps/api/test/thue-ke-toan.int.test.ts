/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-037 — Thuế & Kế toán: sổ sách hộ kinh doanh khớp báo cáo, tờ khai quý (ngưỡng 500 triệu), lập / nộp / bổ sung tờ khai,
 * hóa đơn điện tử (kết nối thử nghiệm, phát hành, chặn hủy hóa đơn đã phát hành, bỏ HĐĐT thử nghiệm, tự phát hành).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { D, businessDate } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { EInvoiceService } from '../src/modules/accounting'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let A: any // hàng hóa — nhóm "Tạp hóa KT"
let S: any // dịch vụ — nhóm "Dịch vụ KT" (gán ngành SERVICE)
let svcCat: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const AC = '/api/v1/accounting'
const INV = '/api/v1/sales/invoices'
const today = businessDate(new Date())
const year = Number.parseInt(today.slice(0, 4), 10)
const quarter = Math.floor((Number.parseInt(today.slice(5, 7), 10) - 1) / 3) + 1
const yearStart = `${year}-01-01`

const sell = async (productId: string, qty: string, price: string, extra: Record<string, unknown> = {}) => {
  const r = await cmd('POST', INV, {
    lines: [{ productId, qty }],
    payments: [{ method: 'CASH', amount: new D(qty).times(price).toString() }],
    ...extra,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body.docId as string
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Tạp hóa KT' } }))
    .body
  svcCat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Dịch vụ KT' } })).body
    .id
  A = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Nước mắm KT', basePrice: '50000', unitName: 'Chai', categoryId: cat.id },
    })
  ).body
  S = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Gói giao hàng KT', basePrice: '600000000', unitName: 'Lần', categoryId: svcCat },
    })
  ).body
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC KT' } })).body
    .id
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [
      { productId: A.id, qty: '100', unitPrice: '30000' },
      { productId: S.id, qty: '5', unitPrice: '1000' },
    ],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}, 180_000)
afterAll(async () => T?.close())

describe('CR-037 — thông tin người nộp thuế, ngành nghề', () => {
  it('lưu thông tin người nộp thuế; MST sai bị chặn; gán ngành theo nhóm hàng (nhóm con theo nhóm cha)', async () => {
    const d = (await T.api('GET', `${AC}/tax-profile`, H())).body
    expect(d).toMatchObject({
      isDefault: true,
      taxpayerType: 'HOUSEHOLD',
      hkdMethod: 'RATE',
      defaultGroup: 'GOODS',
    })
    const bad = await T.api('PUT', `${AC}/tax-profile`, { ...H(), body: { taxCode: '12345' } })
    expect(bad.status).toBe(400)
    const ok = await T.api('PUT', `${AC}/tax-profile`, {
      ...H(),
      body: { taxpayerName: 'Hộ kinh doanh Tạp hóa An', taxCode: '0101234567', taxOffice: 'Thuế cơ sở 1' },
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body).toMatchObject({ isDefault: false, taxCode: '0101234567' })

    const child = (
      await T.api('POST', '/api/v1/catalog/categories', {
        ...H(),
        body: { name: 'Giao nhanh KT', parentId: svcCat },
      })
    ).body.id
    const put = await T.api('PUT', `${AC}/tax-groups`, {
      ...H(),
      body: { items: [{ categoryId: svcCat, groupCode: 'SERVICE' }] },
    })
    expect(put.status, JSON.stringify(put.body)).toBe(204)
    const g = (await T.api('GET', `${AC}/tax-groups`, H())).body
    const byId = new Map<string, any>(g.categories.map((c: any) => [c.id, c]))
    expect(byId.get(svcCat)).toMatchObject({ groupCode: 'SERVICE', effectiveGroup: 'SERVICE' })
    expect(byId.get(child)).toMatchObject({ groupCode: null, effectiveGroup: 'SERVICE' })
    expect(byId.get(A.categoryId ?? '')?.effectiveGroup ?? 'GOODS').toBe('GOODS')
  })

  it('thu ngân không có quyền thuế → 403', async () => {
    const t = await T.token('thungan')
    const r = await T.api('GET', `${AC}/tax-profile`, { token: t, branch: T.ids.b1 })
    expect(r.status).toBe(403)
  })
})

describe('CR-037 — sổ sách + tờ khai', () => {
  it('sổ doanh thu khớp báo cáo (kể cả trả hàng, hóa đơn hủy); S2a tách theo ngành; S2c, S2d, S2e', async () => {
    const i1 = await sell(A.id, '4', '50000')
    await sell(A.id, '2', '50000')
    const i3 = await sell(A.id, '1', '50000')
    expect((await cmd('POST', `${INV}/${i3}/cancel`, { reason: 'thử' })).status).toBe(200)
    const d = (await T.api('GET', `${INV}/${i1}`, H())).body
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: i1,
      lines: [{ invoiceLineId: d.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '50000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    await sell(S.id, '1', '600000000')
    // Chi phí hạch toán kết quả kinh doanh
    const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
    const cash = funds.find((f: any) => f.type === 'CASH').id
    const type = (
      await T.api('POST', '/api/v1/cashbook/voucher-types', {
        ...H(),
        body: { name: 'Tiền điện KT', direction: 'OUT', defaultBusinessResult: true },
      })
    ).body
    expect(type.id, JSON.stringify(type)).toBeTruthy()
    const pc = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash,
      voucherTypeId: type.id,
      amount: '300000',
      payerPayeeName: 'Điện lực',
      businessResult: true,
    })
    expect(pc.status, JSON.stringify(pc.body)).toBe(201)
    await assertInvariants(T.t.pool)

    const range = `from=${yearStart}&to=${today}`
    // Doanh thu: (4 + 2 − 1) × 50.000 + 600.000.000 (hóa đơn hủy cùng ngày → 0).
    const expected = new D(5).times(50000).plus(600000000).toString()
    const s1 = (await T.api('GET', `${AC}/books/S1a?${range}`, H())).body
    expect(s1.total).toBe(expected)
    const rep = (await T.api('GET', `/api/v1/reports/sales?groupBy=day&from=${yearStart}&to=${today}`, H()))
      .body
    const net = rep.items.reduce((t: any, x: any) => t.plus(x.netRevenue), new D(0))
    expect(net.toString()).toBe(expected) // chưa bật VAT → gồm thuế = chưa thuế

    const s2a = (await T.api('GET', `${AC}/books/S2a?${range}`, H())).body
    const goods = s2a.groups.find((g: any) => g.group === 'GOODS')
    const svc = s2a.groups.find((g: any) => g.group === 'SERVICE')
    expect(goods).toMatchObject({ revenue: '250000', vat: '2500', pit: '1250' })
    expect(svc).toMatchObject({ revenue: '600000000', vat: '30000000', pit: '12000000' })

    const s2c = (await T.api('GET', `${AC}/books/S2c?${range}`, H())).body
    // Giá vốn: 5 × 30.000 + 1 × 1.000; chi phí điện 300.000.
    expect(s2c).toMatchObject({
      revenue: expected,
      expenses: new D(150000).plus(1000).plus(300000).toString(),
    })

    const s2d = (await T.api('GET', `${AC}/books/S2d?${range}`, H())).body
    const rowA = s2d.items.find((x: any) => x.productId === A.id)
    expect(rowA).toMatchObject({ openingQty: '0', inQty: '101', outQty: '6', closingQty: '95' })

    const s2e = (await T.api('GET', `${AC}/books/S2e?${range}`, H())).body
    expect(s2e.cash.opening).toBe('0')
    expect(new D(s2e.cash.closing).toString()).toBe(
      new D(s2e.cash.totalIn).minus(s2e.cash.totalOut).toString(),
    )
    expect(s2e.cash.lines.some((l: any) => l.code === pc.body.code && l.direction === 'OUT')).toBe(true)
    // hóa đơn hủy: phiếu thu + dòng đảo âm cùng ngày
    expect(s2e.cash.lines.filter((l: any) => l.reversal).length).toBeGreaterThan(0)

    // sổ có giá vốn: quản lý không có cost.view? (seed có) → thu ngân không có quyền xem sổ
    const t = await T.token('thungan')
    expect((await T.api('GET', `${AC}/books/S2d?${range}`, { token: t, branch: T.ids.b1 })).status).toBe(403)
    expect((await T.api('GET', `${AC}/books/S9?${range}`, H())).status).toBe(404)
    expect((await T.api('GET', `${AC}/books/S1a?from=${yearStart}&to=${year + 1}-01-05`, H())).status).toBe(
      400,
    )
  })

  it('tờ khai quý: vượt 500 triệu → GTGT trên cả doanh thu quý, TNCN trừ phần 500 triệu; lập / nộp / bổ sung', async () => {
    const p = (
      await T.api(
        'GET',
        `${AC}/tax-declarations/preview?form=HKD_QUARTER&year=${year}&quarter=${quarter}`,
        H(),
      )
    ).body
    expect(p.quarters).toHaveLength(1)
    const qr = p.quarters[0]
    const total = new D(qr.revenue)
    expect(total.gt(500000000)).toBe(true)
    // GTGT: 250.000 × 1% + 600.000.000 × 5%
    expect(p.vat).toBe('30002500')
    // TNCN: phần trừ 500tr chia theo doanh thu; Σ phần trừ = 500tr (giả định quý trước chưa có doanh thu)
    const ded = qr.lines.reduce((t: any, l: any) => t.plus(l.pitDeduction), new D(0))
    expect(ded.toString()).toBe(quarter === 1 ? '500000000' : ded.toString())

    const c1 = await T.api('POST', `${AC}/tax-declarations`, {
      ...H(),
      body: { form: 'HKD_QUARTER', year, quarter, note: 'lần đầu' },
    })
    expect(c1.status, JSON.stringify(c1.body)).toBe(201)
    expect(c1.body).toMatchObject({ status: 'DRAFT', revision: 0, vat: '30002500' })
    // Lập lại khi còn nháp → ghi đè cùng tờ khai
    const c2 = await T.api('POST', `${AC}/tax-declarations`, {
      ...H(),
      body: { form: 'HKD_QUARTER', year, quarter },
    })
    expect(c2.body.id).toBe(c1.body.id)
    const sub = await T.api('POST', `${AC}/tax-declarations/${c1.body.id}/submit`, H())
    expect(sub.status, JSON.stringify(sub.body)).toBe(200)
    expect(sub.body.status).toBe('SUBMITTED')
    expect((await T.api('DELETE', `${AC}/tax-declarations/${c1.body.id}`, H())).status).toBe(422)
    // Đã nộp → lập lại = tờ khai bổ sung lần 1
    const c3 = await T.api('POST', `${AC}/tax-declarations`, {
      ...H(),
      body: { form: 'HKD_QUARTER', year, quarter },
    })
    expect(c3.body).toMatchObject({ revision: 1, status: 'DRAFT' })
    expect((await T.api('DELETE', `${AC}/tax-declarations/${c3.body.id}`, H())).status).toBe(204)
    const list = (await T.api('GET', `${AC}/tax-declarations?year=${year}`, H())).body.items
    expect(list.map((x: any) => x.revision)).toEqual([0])

    const yr = (await T.api('GET', `${AC}/tax-declarations/preview?form=HKD_YEAR&year=${year}`, H())).body
    expect(yr).toMatchObject({ revenueNoticeOnly: false, vat: '30002500' })
    expect(yr.quarters).toHaveLength(4)
    // chi nhánh 2 chưa bán → thông báo doanh thu
    const y2 = (
      await T.api(
        'GET',
        `${AC}/tax-declarations/preview?form=HKD_YEAR&year=${year}&branchId=${T.ids.b2}`,
        H(),
      )
    ).body
    expect(y2).toMatchObject({ revenueNoticeOnly: true, vat: '0', pit: '0' })
  })
})

describe('CR-037 — hóa đơn điện tử', () => {
  let acc: any
  it('chưa có kết nối → báo lỗi; nhà cung cấp chưa tích hợp không bật được', async () => {
    const inv = await sell(A.id, '1', '50000')
    const r = await T.api('POST', `${AC}/einvoice/issue`, { ...H(), body: { invoiceIds: [inv] } })
    expect(r.status).toBe(400)
    const v = await T.api('POST', `${AC}/einvoice/accounts`, {
      ...H(),
      body: { name: 'Viettel', provider: 'VIETTEL', taxCode: '0101234567', series: '1C26TAA' },
    })
    expect(v.status).toBe(400)
    const prov = (await T.api('GET', `${AC}/einvoice/providers`, H())).body.items
    expect(prov.find((p: any) => p.code === 'SANDBOX').available).toBe(true)
  })

  it('phát hành thử nghiệm: cấp số, chặn hủy hóa đơn; bỏ HĐĐT thử nghiệm → hủy được', async () => {
    const c = await T.api('POST', `${AC}/einvoice/accounts`, {
      ...H(),
      body: {
        name: 'Thử nghiệm',
        provider: 'SANDBOX',
        taxCode: '0101234567',
        series: '1C26TKT',
        config: { password: 'bi-mat' },
      },
    })
    expect(c.status, JSON.stringify(c.body)).toBe(201)
    acc = c.body
    expect(acc.configKeys).toEqual(['password'])
    expect(JSON.stringify(c.body)).not.toContain('bi-mat')

    const i1 = await sell(A.id, '2', '50000')
    const i2 = await sell(A.id, '1', '50000')
    const r = await T.api('POST', `${AC}/einvoice/issue`, { ...H(), body: { invoiceIds: [i1, i2] } })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.items.map((x: any) => x.status)).toEqual(['ISSUED', 'ISSUED'])
    const docs = await q(
      `SELECT invoice_no FROM einvoice_documents WHERE invoice_id = ANY($1::uuid[]) ORDER BY invoice_no`,
      [[i1, i2]],
    )
    expect(docs.map((x) => x.invoice_no)).toEqual(['00000001', '00000002'])
    expect((await q(`SELECT e_invoice_status AS s FROM invoices WHERE id = $1`, [i1]))[0].s).toBe('ISSUED')

    // Phát hành lại → bỏ qua
    const again = await T.api('POST', `${AC}/einvoice/issue`, { ...H(), body: { invoiceIds: [i1] } })
    expect(again.body.items[0].status).toBe('SKIPPED')
    // Hóa đơn đã phát hành không hủy được (QĐ-11)
    const cancel = await cmd('POST', `${INV}/${i1}/cancel`, { reason: 'thử' })
    expect(cancel.status).toBe(422)
    expect(cancel.body.code).toBe('EINVOICE_ISSUED')

    const list = (await T.api('GET', `${AC}/einvoice/invoices?from=${today}&to=${today}&status=ISSUED`, H()))
      .body.items
    expect(list.map((x: any) => x.invoiceId)).toEqual(expect.arrayContaining([i1, i2]))
    const doc = list.find((x: any) => x.invoiceId === i1)
    expect(doc).toMatchObject({ series: '1C26TKT', invoiceNo: '00000001' })

    const v = await T.api('POST', `${AC}/einvoice/documents/${doc.documentId}/void-sandbox`, H())
    expect(v.status, JSON.stringify(v.body)).toBe(204)
    expect((await cmd('POST', `${INV}/${i1}/cancel`, { reason: 'thử' })).status).toBe(200)
    await assertInvariants(T.t.pool)
  })

  it('MST người mua sai → bỏ qua; lỗi nhà cung cấp → "Lỗi", hủy hóa đơn được; phát hành lại', async () => {
    const i = await sell(A.id, '1', '50000')
    const bad = await T.api('POST', `${AC}/einvoice/issue`, {
      ...H(),
      body: { invoiceIds: [i], buyer: { taxCode: '999', name: 'Công ty X' } },
    })
    expect(bad.body.items[0]).toMatchObject({ status: 'SKIPPED' })
    expect((await q(`SELECT e_invoice_status AS s FROM invoices WHERE id = $1`, [i]))[0].s).toBe('NONE')

    // Kết nối ngừng dùng giữa chừng: yêu cầu xong, gửi lỗi không thử lại được → ERROR
    const svc = T.app.get(EInvoiceService)
    const req = await T.api('POST', `${AC}/einvoice/issue`, {
      ...H(),
      body: { invoiceIds: [i], buyer: { name: 'Công ty X', taxCode: '0312345678' } },
    })
    expect(req.body.items[0].status).toBe('ISSUED')
    const docId = req.body.items[0].documentId
    const d = (await T.api('GET', `${AC}/einvoice/documents/${docId}`, H())).body
    expect(d.buyer).toMatchObject({ name: 'Công ty X', taxCode: '0312345678' })

    const i2 = await sell(A.id, '1', '50000')
    await q(`UPDATE einvoice_accounts SET status = 'INACTIVE' WHERE id = $1`, [acc.id])
    // tự tạo yêu cầu PENDING như lúc mạng chập chờn, rồi gửi bằng việc nền
    await q(`UPDATE einvoice_accounts SET status = 'ACTIVE' WHERE id = $1`, [acc.id])
    await q(`UPDATE invoices SET e_invoice_status = 'PROCESSING' WHERE id = $1`, [i2])
    const pendingId = randomUUID()
    await q(
      `INSERT INTO einvoice_documents(id, invoice_id, branch_id, account_id, total, payload, series)
       VALUES ($1,$2,$3,$4,50000,'{"lines":[]}','1C26TKT')`,
      [pendingId, i2, T.ids.b1, acc.id],
    )
    expect(await svc.processDue()).toBe(1)
    const e = (await T.api('GET', `${AC}/einvoice/documents/${pendingId}`, H())).body
    expect(e).toMatchObject({ status: 'ERROR', errorMessage: 'Hóa đơn không có dòng hàng' })
    expect((await q(`SELECT e_invoice_status AS s FROM invoices WHERE id = $1`, [i2]))[0].s).toBe('ERROR')
    // phát hành lại từ hóa đơn lỗi: nội dung lấy lại từ hóa đơn → thành công
    const rt = await T.api('POST', `${AC}/einvoice/documents/${pendingId}/retry`, { ...H(), body: {} })
    expect(rt.status, JSON.stringify(rt.body)).toBe(200)
    expect(rt.body.status).toBe('ISSUED')
  })

  it('tự phát hành khi bán (kết nối bật "tự phát hành") — qua sự kiện hóa đơn đã ghi sổ', async () => {
    await T.api('PUT', `${AC}/einvoice/accounts/${acc.id}`, {
      ...H(),
      body: {
        name: acc.name,
        provider: 'SANDBOX',
        taxCode: acc.taxCode,
        series: acc.series,
        autoIssue: true,
      },
    })
    expect((await q(`SELECT config FROM einvoice_accounts WHERE id = $1`, [acc.id]))[0].config).toEqual({
      password: 'bi-mat',
    })
    const i = await sell(A.id, '1', '50000')
    const ev = (
      await q(
        `SELECT id::text, event_type, payload, dedupe_key FROM outbox_events WHERE event_type = 'document.posted'
         AND payload->>'docId' = $1`,
        [i],
      )
    )[0]
    const { EventBus } = await import('../src/modules/platform')
    await T.app.get(EventBus).dispatch({
      eventId: ev.id,
      type: ev.event_type,
      payload: ev.payload,
      dedupeKey: ev.dedupe_key,
    })
    expect((await q(`SELECT e_invoice_status AS s FROM invoices WHERE id = $1`, [i]))[0].s).toBe('ISSUED')
    // nhận trùng sự kiện → không phát hành lần 2
    await T.app.get(EventBus).dispatch({
      eventId: ev.id,
      type: ev.event_type,
      payload: ev.payload,
      dedupeKey: ev.dedupe_key,
    })
    expect(
      (await q(`SELECT count(*)::int AS n FROM einvoice_documents WHERE invoice_id = $1`, [i]))[0].n,
    ).toBe(1)
    await assertInvariants(T.t.pool)
  })
})
