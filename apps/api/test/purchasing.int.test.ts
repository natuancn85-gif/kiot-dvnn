/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/** S09 — nhập hàng: 3 sổ (kho, công nợ NCC, quỹ), phiếu tạm, hủy, mở phiếu, song song, giá nhập cuối (05 C4a, 12 §1.4). */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type DocumentHandler,
  type PostingEngine,
  StockQuery,
  buildStockLines,
  emptyPlan,
} from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { PriceQuery } from '../src/modules/catalog'
import { POSTING_ENGINE } from '../src/modules/platform'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let engine: PostingEngine
let wh: string
let cash: string
let sup: string
let vc: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const PR = '/api/v1/purchasing/purchase-receipts'

/** Xuất bán thử (như hóa đơn S11) — dùng để kiểm "nhập 10 bán 7 rồi hủy phiếu nhập". */
interface OutDoc {
  code: string
  branchId: string
  warehouseId: string
  productId: string
  qty: string
}
const outHandler: DocumentHandler<OutDoc> = {
  docType: 'TEST_OUT_S09',
  validateStatic() {},
  lockKeys: (d) => ({
    stock: [{ branchId: d.branchId, warehouseId: d.warehouseId, productId: d.productId }],
  }),
  buildLedgerPlan(d, snap) {
    const p = emptyPlan()
    p.stock = buildStockLines(snap, [
      { warehouseId: d.warehouseId, productId: d.productId, qty: d.qty, kind: 'OUT', docLineId: null },
    ])
    return p
  },
  checkConstraints: () => [],
  async saveDocument() {},
  presetCode: (d) => d.code,
}
let outSeq = 0
const sell = (productId: string, n: string) =>
  engine.post(
    outHandler,
    { code: `TO${++outSeq}`, branchId: T.ids.b1, warehouseId: wh, productId, qty: n },
    { clientUuid: randomUUID(), actorId: T.ids.admin, branchId: T.ids.b1, source: 'web' },
  )

let pSeq = 0
const product = async (name: string, units: unknown[] = []) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: '200',
      barcode: `9900${String(++pSeq).padStart(8, '0')}`,
      units,
    },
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
const debt = async () => (await T.api('GET', `/api/v1/partners/suppliers/${sup}`, H())).body.debt as string
const fund = async () =>
  (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing as string
const receipt = (lines: unknown[], extra: Record<string, unknown> = {}) => ({
  action: 'complete',
  warehouseId: wh,
  supplierId: sup,
  lines,
  ...extra,
})

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  engine.register(outHandler)
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm nhập thử' } }))
    .body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  const types = (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items
  await cmd('POST', '/api/v1/cashbook/cash-docs', {
    docType: 'PT',
    fundId: cash,
    voucherTypeId: types.find((t: any) => t.systemCode === 'OPENING_BALANCE').id,
    amount: '50000000',
    payerPayeeName: 'Chủ',
  })
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC Tổng hợp' } })).body
    .id
  vc = (
    await T.api('POST', '/api/v1/purchasing/cost-types', {
      ...H(),
      body: { name: 'Vận chuyển NCC', kind: 'SUPPLIER', value: '100', autoApply: true, refundable: true },
    })
  ).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('S09 — nhập hàng hoàn thành', () => {
  it('ví dụ giá vốn bình quân (00 §6): tồn 10 giá 100; nhập 10 giá 130 + vận chuyển 100 → giá nhập 140, giá vốn 120', async () => {
    const p = await product('Hàng A')
    const r1 = await cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: '100' }]))
    expect(r1.status, JSON.stringify(r1.body)).toBe(201)
    expect(r1.body.code).toMatch(/^PN/)
    expect(await stock(p.id)).toEqual({ onHand: '10', cost: '100', value: '1000' })
    const d0 = await debt()
    const f0 = await fund()

    const r2 = await cmd(
      'POST',
      PR,
      receipt([{ productId: p.id, qty: '10', unitPrice: '130' }], {
        costs: [{ costTypeId: vc, value: '100' }],
        payment: { amount: '400', fundId: cash },
      }),
    )
    expect(r2.status, JSON.stringify(r2.body)).toBe(201)
    expect(await stock(p.id)).toEqual({ onHand: '20', cost: '120', value: '2400' })
    // nợ NCC tăng 1.400 − 400 đã trả; quỹ giảm 400
    expect(Number.parseInt(await debt(), 10) - Number.parseInt(d0, 10)).toBe(1000)
    expect(Number.parseInt(f0, 10) - Number.parseInt(await fund(), 10)).toBe(400)
    const det = (await T.api('GET', `${PR}/${r2.body.docId}`, H())).body
    expect(det.totals).toEqual({
      totalGoods: '1300',
      discount: '0',
      supplierCosts: '100',
      otherCosts: '0',
      totalPayable: '1400',
      paid: '400',
      debt: '1000',
    })
    expect(det.lines[0].unitCostIn).toBe('140')
    expect(det.payments.map((v: any) => [v.direction, v.amount])).toEqual([['OUT', '400']])
    const v = await q(
      `SELECT t.system_code FROM cash_vouchers v JOIN cash_voucher_types t ON t.id = v.voucher_type_id WHERE v.source_doc_id = $1`,
      [r2.body.docId],
    )
    expect(v[0].system_code).toBe('SUPPLIER_PAYMENT')
    await check()
  })

  it('đơn vị quy đổi + hàng tặng + phân bổ chi phí / giảm giá cộng lại đúng đến đồng; hàng cân 0,335 kg', async () => {
    const lon = await product('Bia lon', [{ unitName: 'Thùng', conversionValue: '24', basePrice: '300000' }])
    const thung = lon.units[0].id
    const kg = await product('Thịt heo (kg)')
    const r = await cmd(
      'POST',
      PR,
      receipt(
        [
          { productId: thung, qty: '2', unitPrice: '240000' },
          { productId: lon.id, qty: '1', unitPrice: '0' },
          { productId: kg.id, qty: '0.335', unitPrice: '10005' },
        ],
        { discount: '1001', costs: [{ costTypeId: vc, valueRatio: '1.5' }] },
      ),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const det = (await T.api('GET', `${PR}/${r.body.docId}`, H())).body
    expect(det.lines.map((l: any) => l.lineAmount)).toEqual(['480000', '0', '3352'])
    const sumOf = (k: string) => det.lines.reduce((s: bigint, l: any) => s + BigInt(l[k]), 0n).toString()
    expect(sumOf('allocatedDiscount')).toBe('1001')
    expect(sumOf('allocatedCost')).toBe(det.totals.supplierCosts)
    expect(det.lines[1].allocatedCost).toBe('0')
    expect(sumOf('stockValue')).toBe(det.totals.totalPayable)
    expect((await stock(lon.id)).onHand).toBe('49')
    expect((await stock(kg.id)).onHand).toBe('0.335')
    await check()
  })

  it('gửi lại cùng khóa → 1 phiếu; NCC chi nhánh khác / kho chi nhánh khác bị chặn', async () => {
    const p = await product('Hàng B')
    const key = randomUUID()
    const body = receipt([{ productId: p.id, qty: '5', unitPrice: '1000' }])
    const a = await cmd('POST', PR, body, {}, key)
    const b = await cmd('POST', PR, body, {}, key)
    expect(b.body.docId).toBe(a.body.docId)
    expect((await stock(p.id)).onHand).toBe('5')
    const sup2 = (
      await T.api('POST', '/api/v1/partners/suppliers', {
        ...H({ branch: T.ids.b2 }),
        body: { name: 'NCC CN2' },
      })
    ).body.id
    const x = await cmd('POST', PR, { ...body, supplierId: sup2 })
    expect(x.body.code).toBe('BRANCH_SCOPE_DENIED')
    const wh2 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))[0].id
    expect((await cmd('POST', PR, { ...body, warehouseId: wh2 })).body.code).toBe('BRANCH_SCOPE_DENIED')
  })

  it('2 phiếu nhập song song cùng hàng → cả 2 ghi được, tồn = tổng', async () => {
    const p = await product('Hàng song song')
    const rs = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: String(100 + i * 10) }])),
      ),
    )
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201])
    const s = await stock(p.id)
    expect(s.onHand).toBe('60')
    expect(s.value).toBe('7500')
    await check()
  })
})

describe('S09 — phiếu tạm, hủy, mở phiếu', () => {
  it('phiếu tạm: không ghi sổ; sửa; hoàn thành giữ mã; gửi lại lệnh hoàn thành → kết quả cũ', async () => {
    const p = await product('Hàng tạm')
    const d = await cmd('POST', PR, {
      ...receipt([{ productId: p.id, qty: '3', unitPrice: '1000' }]),
      action: 'draft',
    })
    expect(d.status, JSON.stringify(d.body)).toBe(201)
    expect(d.body.status).toBe('DRAFT')
    expect((await stock(p.id)).onHand).toBe('0')
    const u = await T.api('PUT', `${PR}/${d.body.docId}`, {
      ...H(),
      body: { warehouseId: wh, supplierId: sup, lines: [{ productId: p.id, qty: '4', unitPrice: '1000' }] },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    const key = randomUUID()
    const c = await cmd('POST', `${PR}/${d.body.docId}/complete`, {}, {}, key)
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(c.body.code).toBe(d.body.code)
    expect(c.body.status).not.toBe('DRAFT')
    const again = await cmd('POST', `${PR}/${d.body.docId}/complete`, {}, {}, key)
    expect(again.body.docId).toBe(d.body.docId)
    expect((await stock(p.id)).onHand).toBe('4')
    // sửa phiếu đã nhập bằng PUT → chặn
    const bad = await T.api('PUT', `${PR}/${d.body.docId}`, {
      ...H(),
      body: { warehouseId: wh, lines: [{ productId: p.id, qty: '1', unitPrice: '1' }] },
    })
    expect(bad.body.code).toBe('DOC_STATUS_INVALID')
    // hủy phiếu tạm khác: không ghi sổ
    const d2 = await cmd('POST', PR, {
      ...receipt([{ productId: p.id, qty: '1', unitPrice: '1' }]),
      action: 'draft',
    })
    const x = await cmd('POST', `${PR}/${d2.body.docId}/cancel`, { reason: 'Không nhập nữa' })
    expect(x.body.status).toBe('CANCELLED')
    await check()
  })

  it('nghiệm thu 3: hủy kèm phiếu chi khi chưa bán → tồn, giá vốn, công nợ, quỹ về như trước; ngày gốc giữ nguyên', async () => {
    const p = await product('Hàng hủy')
    await cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: '100' }]))
    const s0 = await stock(p.id)
    const d0 = await debt()
    const f0 = await fund()
    const r = await cmd(
      'POST',
      PR,
      receipt([{ productId: p.id, qty: '10', unitPrice: '200' }], {
        payment: { amount: '500', fundId: cash },
      }),
    )
    expect((await stock(p.id)).cost).toBe('150')
    const before = await q(
      `SELECT txn_time FROM stock_movements WHERE doc_id = $1 AND reverses_movement_id IS NULL`,
      [r.body.docId],
    )
    const c = await cmd('POST', `${PR}/${r.body.docId}/cancel`, {
      reason: 'Nhập nhầm',
      cancelLinkedVouchers: true,
    })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await stock(p.id)).toEqual(s0)
    expect(await debt()).toBe(d0)
    expect(await fund()).toBe(f0)
    const mv = await q(
      `SELECT txn_time, qty_change::text, reverses_movement_id FROM stock_movements WHERE doc_id = $1 ORDER BY seq`,
      [r.body.docId],
    )
    expect(mv.length).toBe(2)
    expect(mv[0].txn_time.getTime()).toBe(before[0].txn_time.getTime())
    expect(mv[1].reverses_movement_id).not.toBeNull()
    const det = (await T.api('GET', `${PR}/${r.body.docId}`, H())).body
    expect(det.status).toBe('CANCELLED')
    expect(det.cancelReason).toBe('Nhập nhầm')
    expect(det.payments.filter((v: any) => v.isReversal).length).toBe(1)
    await check()
  })

  it('hủy không kèm phiếu chi → tiền đã trả thành khoản NCC còn nợ lại (công nợ âm phần đã trả)', async () => {
    const p = await product('Hàng hủy giữ tiền')
    const d0 = await debt()
    const r = await cmd(
      'POST',
      PR,
      receipt([{ productId: p.id, qty: '2', unitPrice: '1000' }], {
        payment: { amount: '2000', fundId: cash },
      }),
    )
    const c = await cmd('POST', `${PR}/${r.body.docId}/cancel`, {
      reason: 'Trả lại hàng',
      cancelLinkedVouchers: false,
    })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(Number.parseInt(d0, 10) - Number.parseInt(await debt(), 10)).toBe(2000)
    await check()
  })

  it('nghiệm thu 4: nhập 10 rồi bán 7 → hủy phiếu nhập bị chặn STOCK_INSUFFICIENT', async () => {
    const p = await product('Hàng đã bán')
    const r = await cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: '100' }]))
    await sell(p.id, '7')
    const c = await cmd('POST', `${PR}/${r.body.docId}/cancel`, { reason: 'Thử' })
    expect(c.body.code).toBe('STOCK_INSUFFICIENT')
    expect((await stock(p.id)).onHand).toBe('3')
    await check()
  })

  it('nghiệm thu 5: mở phiếu sửa SL 10 → 12: mã giữ nguyên, phiên bản 2; sổ có −10 (đảo) và +12, dòng gốc giữ +10', async () => {
    const p = await product('Hàng mở phiếu')
    const r = await cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: '100' }]))
    const rep = await cmd('POST', `${PR}/${r.body.docId}/replace`, {
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: p.id, qty: '12', unitPrice: '100' }],
    })
    expect(rep.status, JSON.stringify(rep.body)).toBe(200)
    expect(rep.body.code).toBe(r.body.code)
    expect(rep.body.docId).toBe(r.body.docId)
    expect(rep.body.version).toBe(2)
    const mv = await q(
      `SELECT qty_change::text AS q, reverses_movement_id IS NOT NULL AS rev FROM stock_movements WHERE doc_id = $1 ORDER BY seq`,
      [r.body.docId],
    )
    expect(mv.map((m) => [m.q, m.rev])).toEqual([
      ['10.0000', false],
      ['-10.0000', true],
      ['12.0000', false],
    ])
    expect((await stock(p.id)).onHand).toBe('12')
    const det = (await T.api('GET', `${PR}/${r.body.docId}`, H())).body
    expect(det.versionNo).toBe(2)
    expect(det.lines[0].qty).toBe('12')
    const vs = (await T.api('GET', `${PR}/${r.body.docId}/versions`, H())).body
    expect(vs.current).toBe(2)
    expect(vs.items.map((v: any) => [v.versionNo, v.totalPayable])).toEqual([[1, '1000']])
    // mở phiếu khi tồn không đủ (đã bán 11 của 12) để giảm về 5 → chặn
    await sell(p.id, '11')
    const bad = await cmd('POST', `${PR}/${r.body.docId}/replace`, {
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: p.id, qty: '0.5', unitPrice: '100' }],
    })
    expect(bad.body.code).toBe('STOCK_INSUFFICIENT')
    await check()
  })

  it('sao chép → phiếu tạm mới cùng dòng; danh sách lọc trạng thái / tìm theo mã hàng', async () => {
    const p = await product('Hàng sao chép')
    const r = await cmd('POST', PR, receipt([{ productId: p.id, qty: '7', unitPrice: '700' }]))
    const c = await cmd('POST', `${PR}/${r.body.docId}/copy`, {})
    expect(c.status, JSON.stringify(c.body)).toBe(201)
    expect(c.body.status).toBe('DRAFT')
    const det = (await T.api('GET', `${PR}/${c.body.docId}`, H())).body
    expect(det.lines.map((l: any) => [l.productId, l.qty])).toEqual([[p.id, '7']])
    const list = (await T.api('GET', `${PR}?status=DRAFT&q=${encodeURIComponent('Hàng sao chép')}`, H())).body
      .items
    expect(list.map((x: any) => x.id)).toEqual([c.body.docId])
    const page = (await T.api('GET', `${PR}?limit=2`, H())).body
    expect(page.items.length).toBe(2)
    expect(page.nextCursor).not.toBeNull()
    const page2 = (await T.api('GET', `${PR}?limit=2&cursor=${encodeURIComponent(page.nextCursor)}`, H()))
      .body
    expect(page2.items[0].id).not.toBe(page.items[0].id)
  })
})

describe('S09 — giá bán / giá nhập cuối / chi phí nhập', () => {
  it('bảng giá nguồn "giá nhập cuối" = đơn giá phiếu gần nhất (theo đơn vị) + công thức; cập nhật giá bán từ phiếu', async () => {
    const lon = await product('Nước ngọt lon', [
      { unitName: 'Thùng', conversionValue: '24', basePrice: '200000' },
    ])
    await cmd('POST', PR, receipt([{ productId: lon.units[0].id, qty: '1', unitPrice: '168000' }]))
    const book = await T.api('POST', '/api/v1/catalog/price-books', {
      ...H(),
      body: {
        name: 'Giá nhập + 10%',
        baseSource: 'LAST_PURCHASE',
        formulaType: 'PERCENT',
        formulaValue: '10',
        rounding: 'HUNDRED',
      },
    })
    expect(book.status, JSON.stringify(book.body)).toBe(201)
    const ap = await T.api('POST', `/api/v1/catalog/price-books/${book.body.id}/apply-formula`, {
      ...H(),
      body: { addMissing: true, costBranchId: T.ids.b1 },
    })
    expect(ap.status, JSON.stringify(ap.body)).toBe(200)
    const prices = await PriceQuery.getPrices(T.t.pool, book.body.id, [lon.id, lon.units[0].id])
    expect(prices.get(lon.id)!.toString()).toBe('7700') // 7.000 × 1,1
    expect(prices.get(lon.units[0].id)!.toString()).toBe('184800') // 168.000 × 1,1

    const r = await cmd('POST', PR, receipt([{ productId: lon.id, qty: '1', unitPrice: '7000' }]))
    const up = await T.api('POST', `${PR}/${r.body.docId}/update-sale-prices`, {
      ...H(),
      body: [{ productId: lon.id, price: '9000' }],
    })
    expect(up.status, JSON.stringify(up.body)).toBe(200)
    expect((await T.api('GET', `/api/v1/catalog/products/${lon.id}`, H())).body.basePrice).toBe('9000.0000')
  })

  it('chi phí nhập: tự thêm theo thiết lập (danh sách), chỉ xóa khi chưa dùng; chi phí bên khác không vào nợ NCC', async () => {
    const list = (await T.api('GET', '/api/v1/purchasing/cost-types', H())).body.items
    expect(list.find((c: any) => c.id === vc).autoApply).toBe(true)
    const xe = (
      await T.api('POST', '/api/v1/purchasing/cost-types', {
        ...H(),
        body: { name: 'Xe ngoài', kind: 'OTHER', valueRatio: '2' },
      })
    ).body
    expect(xe.code).toMatch(/^CPN\d{3}$/)
    const p = await product('Hàng chi phí khác')
    const d0 = await debt()
    const r = await cmd(
      'POST',
      PR,
      receipt([{ productId: p.id, qty: '10', unitPrice: '1000' }], {
        costs: [{ costTypeId: xe.id, valueRatio: '2' }],
      }),
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect((await stock(p.id)).value).toBe('10200')
    expect(Number.parseInt(await debt(), 10) - Number.parseInt(d0, 10)).toBe(10000)
    expect((await T.api('DELETE', `/api/v1/purchasing/cost-types/${xe.id}`, H())).body.code).toBe(
      'ENTITY_IN_USE',
    )
    const unused = (
      await T.api('POST', '/api/v1/purchasing/cost-types', {
        ...H(),
        body: { name: 'Bốc xếp', kind: 'OTHER', value: '5000' },
      })
    ).body
    expect((await T.api('DELETE', `/api/v1/purchasing/cost-types/${unused.id}`, H())).status).toBe(204)
    await check()
  })

  it('xem trước: tổng + giá vốn dự kiến (có quyền giá vốn); thu ngân không lập được phiếu nhập', async () => {
    const p = await product('Hàng xem trước')
    await cmd('POST', PR, receipt([{ productId: p.id, qty: '10', unitPrice: '100' }]))
    const pv = await T.api('POST', `${PR}/preview`, {
      ...H(),
      body: {
        warehouseId: wh,
        supplierId: sup,
        lines: [{ productId: p.id, qty: '10', unitPrice: '130' }],
        costs: [{ costTypeId: vc, value: '100' }],
      },
    })
    expect(pv.status, JSON.stringify(pv.body)).toBe(200)
    expect(pv.body.totals.totalPayable).toBe('1400')
    expect(pv.body.lines[0].expectedCost).toBe('120')
    const cashier = await T.token('thungan')
    const no = await cmd('POST', PR, receipt([{ productId: p.id, qty: '1', unitPrice: '1' }]), {
      token: cashier,
    })
    expect(no.status).toBe(403)
  })
})
