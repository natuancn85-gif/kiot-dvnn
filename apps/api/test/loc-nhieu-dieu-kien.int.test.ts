/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Lọc nhiều điều kiện (chuẩn KiotViet, 12/2026): các ô lọc danh sách nhận 1 hoặc nhiều giá trị (cách dấu phẩy),
 * thêm bộ lọc còn thiếu (đặt hàng, trả hàng theo kênh, khách theo người tạo / ngày giao dịch cuối / số ngày nợ,
 * hàng theo vị trí, khuyến mại theo hiệu lực / hình thức, bảng lương nhiều trạng thái, lịch sử thao tác nhiều người).
 * Một giá trị đơn vẫn chạy như cũ.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let A: any
let channel: string
let book: string
let cust: any
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const M = (extra: Partial<Call> = {}): Call => ({ token: manager, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const codes = (r: any) => (r.body.items as { code: string }[]).map((x) => x.code).sort()
const INV = '/api/v1/sales/invoices'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm lọc' } })).body
  A = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Bánh lọc', basePrice: '10000', unitName: 'Gói', categoryId: cat.id },
    })
  ).body
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC lọc' } })).body
    .id
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId: A.id, qty: '50', unitPrice: '6000' }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  channel = (await T.api('POST', '/api/v1/sales/sale-channels', { ...H(), body: { name: 'Zalo lọc' } })).body
    .id
  const b = await T.api('POST', '/api/v1/catalog/price-books', {
    ...H(),
    body: { name: 'Giá sỉ lọc', baseSource: 'GENERAL', formulaType: 'AMOUNT', formulaValue: '0' },
  })
  expect(b.status, JSON.stringify(b.body)).toBe(201)
  book = b.body.id
  cust = (
    await T.api('POST', '/api/v1/partners/customers', {
      ...M(),
      body: { name: 'Khách lọc', phone: '0901000777' },
    })
  ).body
}, 180_000)
afterAll(async () => T?.close())

describe('Lọc nhiều điều kiện', () => {
  it('hóa đơn: người bán, phương thức, kênh, bảng giá (gồm bảng giá chung) chọn nhiều', async () => {
    const sell = async (extra: Record<string, unknown>, method = 'CASH') => {
      const r = await cmd('POST', INV, {
        lines: [{ productId: A.id, qty: '1' }],
        payments: [{ method, amount: '10000' }],
        ...extra,
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body.code as string
    }
    const x1 = await sell({ soldBy: T.ids.admin })
    const x2 = await sell({ soldBy: T.ids.manager, saleChannelId: channel })
    const x3 = await sell({ soldBy: T.ids.manager, customerId: cust.id })
    // Bảng giá chỉ để lọc: gắn thẳng vào hóa đơn (không ảnh hưởng tiền).
    await q(`UPDATE invoices SET price_book_id = $2 WHERE code = $1`, [x3, book])
    // 1 người bán (cũ) và 2 người bán (mới).
    const one = await T.api('GET', `${INV}?soldBy=${T.ids.admin}`, H())
    expect(codes(one)).toContain(x1)
    expect(codes(one)).not.toContain(x2)
    const two = await T.api('GET', `${INV}?soldBy=${T.ids.admin},${T.ids.manager}`, H())
    expect(codes(two)).toEqual(expect.arrayContaining([x1, x2, x3]))
    // Kênh bán + bảng giá: "general" = không chọn bảng giá riêng.
    const ch = await T.api('GET', `${INV}?saleChannelId=${channel}`, H())
    expect(codes(ch)).toEqual([x2])
    const bk = await T.api('GET', `${INV}?priceBookId=${book}`, H())
    expect(codes(bk)).toEqual([x3])
    const gen = await T.api('GET', `${INV}?priceBookId=general`, H())
    expect(codes(gen)).toEqual(expect.arrayContaining([x1, x2]))
    expect(codes(gen)).not.toContain(x3)
    const both = await T.api('GET', `${INV}?priceBookId=general,${book}`, H())
    expect(codes(both)).toEqual(expect.arrayContaining([x1, x2, x3]))
    // Phương thức nhiều giá trị.
    const pm = await T.api('GET', `${INV}?method=CASH,CARD`, H())
    expect(codes(pm)).toEqual(expect.arrayContaining([x1, x2, x3]))
    expect((await T.api('GET', `${INV}?method=CARD`, H())).body.items).toHaveLength(0)
    // Sai định dạng → báo lỗi tiếng Việt.
    const bad = await T.api('GET', `${INV}?soldBy=${T.ids.admin},abc`, H())
    expect(bad.status).toBe(400)
    expect((await T.api('GET', `${INV}?method=CASH,XYZ`, H())).status).toBe(400)
    // Dòng tổng theo bộ lọc nhiều giá trị.
    expect(two.body.total).toBeGreaterThanOrEqual(3)
  })

  it('đặt hàng: thời gian, người tạo, người nhận đặt, kênh bán, phương thức cọc', async () => {
    const O = '/api/v1/sales/orders'
    const a = await cmd('POST', O, {
      customerId: cust.id,
      lines: [{ productId: A.id, qty: '1' }],
      deposit: { method: 'CASH', amount: '5000' },
    })
    expect(a.status, JSON.stringify(a.body)).toBe(201)
    const b = await T.api('POST', O, {
      ...M(),
      body: { customerId: cust.id, lines: [{ productId: A.id, qty: '1' }], soldBy: T.ids.manager },
      headers: { 'idempotency-key': randomUUID() },
    })
    expect(b.status, JSON.stringify(b.body)).toBe(201)
    await q(`UPDATE orders SET sale_channel_id = $2 WHERE id = $1`, [b.body.docId, channel])
    const list = async (qs: string) =>
      ((await T.api('GET', `${O}?${qs}`, H())).body as { code: string }[]).map((x) => x.code).sort()
    expect(await list(`createdBy=${T.ids.admin}`)).toEqual([a.body.code])
    expect(await list(`createdBy=${T.ids.admin},${T.ids.manager}`)).toEqual([a.body.code, b.body.code].sort())
    expect(await list(`soldBy=${T.ids.manager}`)).toEqual([b.body.code])
    expect(await list(`saleChannelId=${channel}`)).toEqual([b.body.code])
    expect(await list(`method=CASH`)).toEqual([a.body.code])
    expect(await list(`method=BANK_TRANSFER,CARD`)).toEqual([])
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
    expect(await list(`from=${today}&to=${today}`)).toEqual([a.body.code, b.body.code].sort())
    expect(await list(`from=2020-01-01&to=2020-01-31`)).toEqual([])
  })

  it('khách: người tạo, người phụ trách, ngày giao dịch cuối, số ngày nợ; nhóm chọn nhiều', async () => {
    const C = '/api/v1/partners/customers'
    const other = (await T.api('POST', C, { ...H(), body: { name: 'Khách lọc 2', phone: '0901000778' } }))
      .body
    const ids = async (qs: string) =>
      ((await T.api('GET', `${C}?status=ALL&${qs}`, H())).body.items as { id: string }[]).map((x) => x.id)
    expect(await ids(`createdBy=${T.ids.manager}`)).toEqual([cust.id])
    expect((await ids(`createdBy=${T.ids.manager},${T.ids.admin}`)).sort()).toEqual(
      expect.arrayContaining([cust.id, other.id]),
    )
    // cust đã mua ở test hóa đơn (hôm nay); other chưa mua → không có ngày giao dịch cuối.
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
    const last = await ids(`lastFrom=${today}&lastTo=${today}`)
    expect(last).toContain(cust.id)
    expect(last).not.toContain(other.id)
    // Nợ: hóa đơn x3 trả đủ → chưa nợ; tạo nợ cũ 10 ngày.
    await q(`UPDATE customers SET owner_user_id = $2 WHERE id = $1`, [cust.id, T.ids.manager])
    expect(await ids(`ownerUserId=${T.ids.manager}`)).toEqual([cust.id])
    expect(await ids(`debtDaysFrom=0`)).not.toContain(other.id)
  })

  it('hàng hóa: loại hàng / vị trí chọn nhiều; trả hàng theo kênh bán; sổ quỹ nhiều người tạo', async () => {
    const sh = (await T.api('POST', '/api/v1/catalog/shelves', { ...H(), body: { name: 'Kệ lọc' } })).body.id
    const P = '/api/v1/catalog/products'
    await q(`INSERT INTO product_shelves(product_id, branch_id, shelf_id) VALUES ($1, $2, $3)`, [
      A.id,
      T.ids.b1,
      sh,
    ])
    const byShelf = await T.api('GET', `${P}?shelfId=${sh}`, H())
    expect(byShelf.body.items.map((x: any) => x.id)).toEqual([A.id])
    const types = await T.api('GET', `${P}?type=GOODS,SERVICE`, H())
    expect(types.status).toBe(200)
    expect(types.body.items.map((x: any) => x.id)).toContain(A.id)
    expect(
      (await T.api('GET', `${P}?type=SERVICE,COMBO`, H())).body.items.map((x: any) => x.id),
    ).not.toContain(A.id)
    // Trả hàng hóa đơn có kênh bán.
    const inv = (await T.api('GET', `${INV}?saleChannelId=${channel}`, H())).body.items[0]
    const d = (await T.api('GET', `${INV}/${inv.id}`, H())).body
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: inv.id,
      lines: [{ invoiceLineId: d.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '10000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    const rl = await T.api('GET', `/api/v1/sales/returns?saleChannelId=${channel}`, H())
    expect(codes(rl)).toEqual([ret.body.code])
    const rl2 = await T.api('GET', `/api/v1/sales/returns?createdBy=${T.ids.manager},${T.ids.admin}`, H())
    expect(codes(rl2)).toContain(ret.body.code)
    // Sổ quỹ: người tạo nhiều giá trị + đối tượng nhiều giá trị.
    const v = await T.api(
      'GET',
      `/api/v1/cashbook/vouchers?createdBy=${T.ids.admin},${T.ids.manager}&partnerType=CUSTOMER,OTHER`,
      H(),
    )
    expect(v.status, JSON.stringify(v.body)).toBe(200)
    expect(v.body.items.length).toBeGreaterThan(0)
    await assertInvariants(T.t.pool)
  })

  it('khuyến mại theo hiệu lực / hình thức; bảng lương nhiều trạng thái; lịch sử thao tác nhiều người', async () => {
    const PRO = '/api/v1/promotions'
    const mk = async (name: string, endAt: string | null) => {
      const r = await T.api('POST', PRO, {
        ...H(),
        body: {
          branchIds: [T.ids.b1],
          name,
          kind: 'INVOICE_DISCOUNT',
          rules: { tiers: [{ minTotal: '15000', discount: '1000' }] },
          ...(endAt ? { startAt: '2020-01-01T00:00:00Z', endAt } : {}),
        },
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body.id as string
    }
    const live = await mk('KM còn', null)
    const old = await mk('KM hết', '2020-02-01T00:00:00Z')
    const pids = async (qs: string) =>
      ((await T.api('GET', `${PRO}?${qs}`, H())).body.items as { id: string }[]).map((x) => x.id)
    expect(await pids('validity=valid')).toContain(live)
    expect(await pids('validity=valid')).not.toContain(old)
    expect(await pids('validity=expired')).toEqual([old])
    expect(await pids('kind=PRODUCT_DISCOUNT,BUY_GET')).toEqual([])
    expect((await pids('kind=INVOICE_DISCOUNT,BUY_GET')).sort()).toEqual([live, old].sort())

    // Bảng lương: chèn thẳng 3 bảng (không cần nhân viên) để thử lọc.
    for (const [code, st, ps] of [
      ['BLT1', 'DRAFT', '2026-10-01'],
      ['BLT2', 'LOCKED', '2026-11-01'],
      ['BLT3', 'CANCELLED', '2026-11-01'],
    ] as const)
      await q(
        `INSERT INTO paysheets(id, code, name, branch_id, period_start, period_end, status, created_by, cancelled_at)
         VALUES ($1, $2, $2, $3, $4::date, ($4::date + 29), $5, $6, CASE WHEN $5 = 'CANCELLED' THEN now() END)`,
        [randomUUID(), code, T.ids.b1, ps, st, T.ids.admin],
      )
    const sheets = async (qs: string) =>
      ((await T.api('GET', `/api/v1/hr/paysheets?${qs}`, H())).body.items as { code: string }[])
        .map((x) => x.code)
        .sort()
    expect(await sheets('status=DRAFT,LOCKED')).toEqual(['BLT1', 'BLT2'])
    expect(await sheets('status=CANCELLED')).toEqual(['BLT3'])
    expect(await sheets('from=2026-11-05&to=2026-11-10')).toEqual(['BLT2', 'BLT3'])

    // Lịch sử thao tác: người dùng / thao tác chọn nhiều.
    const AU = '/api/v1/platform/audit-logs'
    const all = (await T.api('GET', `${AU}?userId=${T.ids.admin},${T.ids.manager}&limit=200`, H())).body.items
    const users = new Set(all.map((x: any) => x.userId))
    expect(users.has(T.ids.admin) && users.has(T.ids.manager)).toBe(true)
    const onlyMgr = (await T.api('GET', `${AU}?userId=${T.ids.manager}&limit=200`, H())).body.items
    expect(onlyMgr.every((x: any) => x.userId === T.ids.manager)).toBe(true)
    const acts = (await T.api('GET', `${AU}?action=CREATE,UPDATE&limit=200`, H())).body.items
    expect(acts.every((x: any) => ['CREATE', 'UPDATE'].includes(x.action))).toBe(true)
  })
})
