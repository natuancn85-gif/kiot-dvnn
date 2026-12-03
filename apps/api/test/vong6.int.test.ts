/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Vòng 6 (đối chiếu KiotViet — gói G9 → G11, CR-026): thẻ kho có loại / giá giao dịch / đối tác, tồn mọi chi nhánh + khách đặt,
 * phiếu nhập có số hóa đơn đầu vào + ghi chú dòng + gợi ý tồn / giá nhập gần nhất + lọc, danh sách khách sắp mới tạo lên đầu
 * + tổng + lọc theo nợ / tổng bán, sổ quỹ lọc trạng thái / hạch toán / người tạo / đối tượng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const P = '/api/v1/catalog/products'
const PN = '/api/v1/purchasing/purchase-receipts'
const C = '/api/v1/partners/customers'

let seq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', P, {
    ...H(),
    body: {
      categoryId: catId,
      unitName: 'Cái',
      name,
      basePrice: price,
      barcode: `9966${String(++seq).padStart(8, '0')}`,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm vòng 6' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC vòng 6' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('Vòng 6 — chi tiết hàng, nhập hàng', () => {
  let item: any
  let pnId: string
  it('phiếu nhập lưu số hóa đơn đầu vào + ghi chú dòng; lọc được; gợi ý tồn + giá nhập gần nhất', async () => {
    item = await product('Hàng vòng 6', '30000')
    const r = await cmd('POST', PN, {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      supplierInvoiceNo: ' 0001234 ',
      lines: [{ productId: item.id, qty: '10', unitPrice: '20000', note: 'hàng mới về' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    pnId = r.body.docId
    const d = (await T.api('GET', `${PN}/${pnId}`, H())).body
    expect(d.supplierInvoiceNo).toBe('0001234')
    expect(d.lines[0].note).toBe('hàng mới về')

    const byNo = (await T.api('GET', `${PN}?supplierInvoiceNo=00012&status=COMPLETED`, H())).body
    expect(byNo.items.map((x: any) => x.id)).toEqual([pnId])
    expect(byNo.items[0].supplierInvoiceNo).toBe('0001234')
    expect(byNo.total).toBe(1)
    expect(byNo.sums.totalPayable).toBe('200000.00')
    const byCreator = (await T.api('GET', `${PN}?createdBy=${T.ids.cashier}`, H())).body
    expect(byCreator.items.find((x: any) => x.id === pnId)).toBeUndefined()
    const byMe = (await T.api('GET', `${PN}?createdBy=${T.ids.admin}`, H())).body
    expect(byMe.items.find((x: any) => x.id === pnId)).toBeDefined()

    // Sửa số HĐ đầu vào ở chi tiết (không ghi sổ lại).
    const info = await T.api('PATCH', `${PN}/${pnId}/info`, { ...H(), body: { supplierInvoiceNo: 'HD-99' } })
    expect(info.status, JSON.stringify(info.body)).toBeLessThan(300)
    expect((await T.api('GET', `${PN}/${pnId}`, H())).body.supplierInvoiceNo).toBe('HD-99')

    const hints = (await T.api('GET', `${PN}/product-hints?ids=${item.id}`, H())).body.items
    expect(hints).toEqual([{ productId: item.id, onHand: '10', lastPrice: '20000' }])
    // Chi nhánh khác: chưa nhập → tồn 0, không có giá gần nhất.
    const other = (await T.api('GET', `${PN}/product-hints?ids=${item.id}`, H({ branch: T.ids.b2 }))).body
      .items
    expect(other).toEqual([{ productId: item.id, onHand: '0', lastPrice: null }])
    const bad = await T.api('GET', `${PN}/product-hints?ids=abc`, H())
    expect(bad.status).toBe(400)
    await check()
  })

  it('thẻ kho có loại giao dịch, giá giao dịch, tên đối tác; tồn liệt kê mọi chi nhánh (kể cả 0) + khách đặt', async () => {
    const cus = (await T.api('POST', C, { ...H(), body: { name: 'Khách thẻ kho', phone: '0966000001' } }))
      .body
    const sale = await cmd('POST', '/api/v1/sales/invoices', {
      customerId: cus.id,
      lines: [{ productId: item.id, qty: '2', unitPrice: '30000' }],
      payments: [{ method: 'CASH', amount: '60000' }],
    })
    expect(sale.status, JSON.stringify(sale.body)).toBe(201)
    const card = (await T.api('GET', `${P}/${item.id}/stock-card`, H())).body.items
    const pn = card.find((x: any) => x.docType === 'PN')
    const hd = card.find((x: any) => x.docType === 'HD')
    expect(pn).toMatchObject({ partnerName: 'NCC vòng 6', txnPrice: '20000' })
    expect(hd).toMatchObject({ partnerName: 'Khách thẻ kho', txnPrice: '30000' })

    // Đặt hàng chưa giao → khách đặt.
    const order = await cmd('POST', '/api/v1/sales/orders', {
      customerId: cus.id,
      lines: [{ productId: item.id, qty: '3', unitPrice: '30000' }],
    })
    expect(order.status, JSON.stringify(order.body)).toBe(201)
    const stock = (await T.api('GET', `${P}/${item.id}/stock`, H())).body.items
    const branches = new Set(stock.map((x: any) => x.branchId))
    expect(branches.has(T.ids.b1)).toBe(true)
    expect(branches.has(T.ids.b2)).toBe(true)
    const b1 = stock.filter((x: any) => x.branchId === T.ids.b1)
    const b2 = stock.filter((x: any) => x.branchId === T.ids.b2)
    expect(b1.find((x: any) => x.warehouseId === wh).onHand).toBe('8')
    expect(b2.every((x: any) => x.onHand === '0')).toBe(true)
    expect(b1.map((x: any) => x.customerOrdered).filter((x: string) => x !== '0')).toEqual(['3'])
    await check()
  })
})

describe('Vòng 6 — khách hàng, sổ quỹ', () => {
  it('khách: mặc định mới tạo lên đầu qua nhiều trang, tổng số + dòng tổng, lọc ngày tạo / tháng sinh / tổng bán', async () => {
    const made: string[] = []
    for (let i = 0; i < 5; i++) {
      const r = await T.api('POST', C, {
        ...H(),
        body: { name: `Khách V6 ${i}`, phone: `09770000${i}0`, birthDate: `1990-0${i + 1}-15` },
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      made.push(r.body.id)
    }
    for (const [i, id] of made.entries())
      await q(
        `UPDATE customers SET created_at = '2026-01-01'::timestamptz + make_interval(days => $2) WHERE id = $1`,
        [id, i],
      )
    const all: any[] = []
    let cursor: string | null = null
    let first: any = null
    do {
      const r: any = (await T.api('GET', `${C}?q=Khách V6&limit=2${cursor ? `&cursor=${cursor}` : ''}`, H()))
        .body
      first ??= r
      all.push(...r.items)
      cursor = r.nextCursor
    } while (cursor)
    expect(all.map((x) => x.id)).toEqual([...made].reverse())
    expect(first.total).toBe(5)
    expect(first.sums).toEqual({ debt: '0', totalInvoiced: '0', totalNet: '0' })

    const byCode = (await T.api('GET', `${C}?q=Khách V6&sort=code`, H())).body.items.map((x: any) => x.code)
    expect(byCode).toEqual([...byCode].sort())
    const created = (await T.api('GET', `${C}?q=Khách V6&createdFrom=2026-01-02&createdTo=2026-01-03`, H()))
      .body
    expect(created.items.map((x: any) => x.id)).toEqual([made[2], made[1]])
    const march = (await T.api('GET', `${C}?q=Khách V6&birthMonth=3`, H())).body
    expect(march.items.map((x: any) => x.id)).toEqual([made[2]])

    // Khách có mua → lọc tổng bán từ – tới.
    const buyer = (await T.api('GET', `${C}?q=Khách thẻ kho`, H())).body.items[0]
    const rich = (await T.api('GET', `${C}?netFrom=50000&status=ALL`, H())).body
    expect(rich.items.map((x: any) => x.id)).toContain(buyer.id)
    expect(rich.items.every((x: any) => Number.parseInt(x.totalNet, 10) >= 50000)).toBe(true)
    expect(rich.sums.totalNet).toBe(
      rich.items.reduce((t: number, x: any) => t + Number.parseInt(x.totalNet, 10), 0).toString(),
    )
    const none = (await T.api('GET', `${C}?q=Khách V6&netFrom=1`, H())).body
    expect(none.items).toEqual([])
    expect(none.total).toBe(0)
    const bad = await T.api('GET', `${C}?birthMonth=13`, H())
    expect(bad.status).toBe(400)
  })

  it('sổ quỹ lọc trạng thái, hạch toán, người tạo, đối tượng nộp / nhận', async () => {
    const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
    const cash = funds.find((f: any) => f.type === 'CASH').id
    const types: Record<string, string> = {}
    for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
      types[t.systemCode ?? t.name] = t.id
    const open = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: cash,
      voucherTypeId: types.OPENING_BALANCE,
      amount: '19259000',
      payerPayeeName: 'Tồn quỹ đầu kỳ',
      businessResult: false,
    })
    expect(open.status, JSON.stringify(open.body)).toBe(201)
    const V = `/api/v1/cashbook/vouchers?fundIds=${cash}&from=2000-01-01&to=2100-01-01&limit=200`
    const no = (await T.api('GET', `${V}&businessResult=false`, H())).body.items
    expect(no.find((x: any) => x.code === open.body.code)).toBeDefined()
    expect(no.every((x: any) => x.businessResult === false)).toBe(true)
    const yes = (await T.api('GET', `${V}&businessResult=true`, H())).body.items
    expect(yes.find((x: any) => x.code === open.body.code)).toBeUndefined()
    const other = (await T.api('GET', `${V}&partnerType=OTHER`, H())).body.items
    expect(other.find((x: any) => x.code === open.body.code)).toBeDefined()
    const cust = (await T.api('GET', `${V}&partnerType=CUSTOMER`, H())).body.items
    expect(cust.every((x: any) => x.partnerType === 'CUSTOMER')).toBe(true)
    const mine = (await T.api('GET', `${V}&createdBy=${T.ids.admin}&status=COMPLETED`, H())).body.items
    expect(mine.find((x: any) => x.code === open.body.code)).toBeDefined()
    const cancelled = (await T.api('GET', `${V}&status=CANCELLED`, H())).body.items
    expect(cancelled.every((x: any) => x.status === 'CANCELLED')).toBe(true)
    await check()
  })
})
