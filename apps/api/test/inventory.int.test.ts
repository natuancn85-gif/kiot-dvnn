/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S14 — kho (03 B3, B4a/b/c, QĐ-05, QĐ-11 = B): tồn kho / thẻ kho; kiểm kho: lệch theo tồn lúc đếm (bán xen ngang không che
 * hao hụt), đếm nhiều lần (ghi đè / cộng thêm / khớp), gộp phiếu, hàng ngoài phiếu giữ nguyên tồn, kiểm toàn bộ kho, dòng trống,
 * kiểm kho đầu kỳ (giá vốn nhập tay), hủy (đảo số lệch tại lúc hủy, thiếu tồn → chặn); xuất hủy / xuất dùng nội bộ
 * (giá trị = giá vốn hiện tại, chứng từ liên quan, phiếu tạm, hủy ngày khác → ngày gốc giữ nguyên). Bất biến sau mỗi kịch bản.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let sup: string
let catId: string
let reasons: any[]
let types: any[]
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const KK = '/api/v1/inventory/stocktakes'
const XH = '/api/v1/inventory/disposals'
const XD = '/api/v1/inventory/internal-issues'
const INV = '/api/v1/sales/invoices'

let pSeq = 0
const product = async (name: string, extra: Record<string, unknown> = {}) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: '1000',
      barcode: `9933${String(++pSeq).padStart(8, '0')}`,
      ...extra,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const receive = async (productId: string, qty: string, unitPrice: string, warehouseId = wh) => {
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId,
    supplierId: sup,
    lines: [{ productId, qty, unitPrice }],
    payment: null,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const onHand = async (productId: string, warehouseId = wh) =>
  (await StockQuery.onHand(T.t.pool, { warehouseId, productIds: [productId] }))[0]?.onHand.toString() ?? '0'
const cost = async (productId: string) => {
  const [c] = await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  return { cost: c?.avgCost.toString() ?? '0', value: c?.value.toString() ?? '0' }
}
const sell = async (productId: string, qty: string) => {
  const lines = [{ productId, qty }]
  const quote = (await T.api('POST', `${INV}/quote`, { ...H(), body: { lines } })).body
  const r = await cmd('POST', INV, { lines, payments: [{ method: 'CASH', amount: quote.payable }] })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const draft = async (lines: unknown[], extra: Record<string, unknown> = {}) => {
  const r = await cmd('POST', KK, { action: 'draft', warehouseId: wh, lines, ...extra })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  expect(r.body.status).toBe('DRAFT')
  return r.body.docId as string
}
const count = async (id: string, items: unknown[]) => {
  const r = await T.api('PUT', `${KK}/${id}/lines`, { ...H(), body: items })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r.body
}
const complete = (id: string, body: Record<string, unknown> = {}, key = randomUUID()) =>
  cmd('POST', `${KK}/${id}/complete`, body, {}, key)
const movements = (docId: string) =>
  q(
    `SELECT qty_change::text, value_change::text, reverses_movement_id, txn_time FROM stock_movements WHERE doc_id = $1 ORDER BY seq`,
    [docId],
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm kho thử' } })).body
    .id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC kho thử' } })).body.id
  reasons = (await T.api('GET', '/api/v1/inventory/disposal-reasons', H())).body.items
  types = (await T.api('GET', '/api/v1/inventory/internal-issue-types', H())).body.items
}, 180_000)
afterAll(async () => T?.close())

describe('S14 — kiểm kho (03 B4a)', () => {
  it('nghiệm thu 1: tồn 10, đếm 8 → cân bằng −2, thẻ kho KK −2; hủy → tồn 10, dòng "Hủy chứng từ" +2, dòng gốc giữ', async () => {
    const p = await product('Bánh quy')
    await receive(p.id, '10', '100')
    const id = await draft([{ productId: p.id, actualQty: '8' }])
    const d = (await T.api('GET', `${KK}/${id}`, H())).body
    expect(d.code).toMatch(/^KK/)
    expect(d.lines[0]).toMatchObject({ snapshotQty: '10', currentQty: '10', actualQty: '8', diffQty: '-2' })
    expect(await onHand(p.id)).toBe('10') // phiếu tạm không ghi sổ
    const r = await complete(id)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body).toMatchObject({ docId: id, code: d.code })
    expect(await onHand(p.id)).toBe('8')
    expect(await cost(p.id)).toEqual({ cost: '100', value: '800' })
    const done = (await T.api('GET', `${KK}/${id}`, H())).body
    expect(done.status).toBe('COMPLETED')
    expect(done).toMatchObject({
      totalActual: '8',
      totalIncrease: '0',
      totalDecrease: '2',
      totalDiffValue: '-200',
    })
    expect(done.lines[0]).toMatchObject({
      diffQty: '-2',
      unitCost: '100',
      diffValue: '-200',
      currentQty: '10',
    })
    const card = (await T.api('GET', `/api/v1/inventory/stock-card?productId=${p.id}&docTypes=KK`, H())).body
      .items
    expect(card.map((m: any) => [m.docCode, m.qtyChange, m.isReversal])).toEqual([[d.code, '-2', false]])
    const stat = await q(
      `SELECT stocktake_loss_value::text AS v FROM daily_product_stats WHERE product_id = $1 AND branch_id = $2`,
      [p.id, T.ids.b1],
    )
    expect(stat[0].v).toBe('200.0000')
    await check()

    const c = await cmd('POST', `${KK}/${id}/cancel`, { reason: 'Đếm nhầm' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await onHand(p.id)).toBe('10')
    const mv = await movements(id)
    expect(mv.map((m) => [m.qty_change, m.reverses_movement_id !== null])).toEqual([
      ['-2.0000', false],
      ['2.0000', true],
    ])
    expect(mv[1].txn_time.getTime()).toBeGreaterThanOrEqual(mv[0].txn_time.getTime())
    const card2 = (await T.api('GET', `/api/v1/inventory/stock-card?productId=${p.id}&reversals=only`, H()))
      .body.items
    expect(card2.map((m: any) => [m.docCode, m.qtyChange])).toEqual([[d.code, '2']])
    expect((await T.api('GET', `${KK}/${id}`, H())).body).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Đếm nhầm',
    })
    await check()
  })

  it('nghiệm thu 2: 2 phiếu tạm (khu A = 5, khu B = 3) → gộp → phiếu mới 8; phiếu cũ đã gộp; tồn lúc đếm = lần sớm nhất', async () => {
    const p = await product('Kẹo dẻo')
    await receive(p.id, '10', '50')
    const a = await draft([{ productId: p.id, actualQty: '5' }], { note: 'Khu A' })
    const b = await draft([{ productId: p.id, actualQty: '3' }], { note: 'Khu B' })
    const key = randomUUID()
    const m = await cmd('POST', `${KK}/merge`, { ids: [a, b] }, {}, key)
    expect(m.status, JSON.stringify(m.body)).toBe(201)
    expect(m.body.status).toBe('DRAFT')
    const again = await cmd('POST', `${KK}/merge`, { ids: [a, b] }, {}, key)
    expect(again.body.docId).toBe(m.body.docId)
    const x = (await T.api('GET', `${KK}/${m.body.docId}`, H())).body
    expect(x.lines.map((l: any) => [l.actualQty, l.snapshotQty, l.hasInterleavedDocs])).toEqual([
      ['8', '10', false],
    ])
    expect(x.mergedFrom.length).toBe(2)
    for (const old of [a, b]) {
      const o = (await T.api('GET', `${KK}/${old}`, H())).body
      expect(o.status).toBe('CANCELLED')
      expect(o.cancelReason).toBe(`Đã gộp vào ${x.code}`)
    }
    // Phiếu đã gộp không gộp lại được.
    const bad = await cmd('POST', `${KK}/merge`, { ids: [a, m.body.docId] })
    expect(bad.body.code).toBe('DOC_STATUS_INVALID')
    const r = await complete(m.body.docId)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(await onHand(p.id)).toBe('8')
    await check()
  })

  it('gộp: có chứng từ giữa 2 lần đếm → dòng gộp tô nổi; 2 kho khác nhau → chặn', async () => {
    const p = await product('Kẹo gừng')
    await receive(p.id, '10', '50')
    const a = await draft([{ productId: p.id, actualQty: '4' }])
    await sell(p.id, '1')
    const b = await draft([{ productId: p.id, actualQty: '5' }])
    const m = await cmd('POST', `${KK}/merge`, { ids: [a, b] })
    const x = (await T.api('GET', `${KK}/${m.body.docId}`, H())).body
    expect(x.lines[0]).toMatchObject({ actualQty: '9', snapshotQty: '10', hasInterleavedDocs: true })
    await cmd('POST', `${KK}/${m.body.docId}/cancel`, { reason: 'Đếm lại' })

    const w2 = await T.api('POST', '/api/v1/platform/warehouses', {
      ...H(),
      body: { code: 'kgop', name: 'Kho gộp' },
    })
    const c = await draft([{ productId: p.id, actualQty: '1' }])
    const d = (await cmd('POST', KK, { action: 'draft', warehouseId: w2.body.id, lines: [] })).body.docId
    const bad = await cmd('POST', `${KK}/merge`, { ids: [c, d] })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    await check()
  })

  it('nghiệm thu 3 (QĐ-05): hàng ngoài phiếu giữ nguyên tồn; "kiểm toàn bộ kho" → hàng chưa đếm về 0 (báo trước số hàng)', async () => {
    const w = (
      await T.api('POST', '/api/v1/platform/warehouses', {
        ...H(),
        body: { code: 'kkall', name: 'Kho kiểm hết' },
      })
    ).body.id
    const [x, y, z] = [await product('Hàng X'), await product('Hàng Y'), await product('Hàng Z')]
    for (const p of [x, y, z]) await receive(p.id, '6', '10', w)
    const one = (
      await cmd('POST', KK, {
        action: 'draft',
        warehouseId: w,
        lines: [
          { productId: x.id, actualQty: '6' },
          { productId: y.id, actualQty: '5' },
        ],
      })
    ).body.docId
    expect((await complete(one)).status).toBe(200)
    expect([await onHand(x.id, w), await onHand(y.id, w), await onHand(z.id, w)]).toEqual(['6', '5', '6'])

    const two = (
      await cmd('POST', KK, { action: 'draft', warehouseId: w, lines: [{ productId: x.id, actualQty: '6' }] })
    ).body.docId
    const pre = (await T.api('GET', `${KK}/${two}/interleaved`, H())).body
    expect(pre).toMatchObject({ blankCount: 0, countAllZeroCount: 2 })
    const r = await complete(two, { countAll: true })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect([await onHand(x.id, w), await onHand(y.id, w), await onHand(z.id, w)]).toEqual(['6', '0', '0'])
    const done = (await T.api('GET', `${KK}/${two}`, H())).body
    expect(done.countAll).toBe(true)
    expect(done.lines.map((l: any) => [l.productCode, l.actualQty, l.diffQty]).sort()).toEqual(
      [
        [x.code, '6', '0'],
        [y.code, '0', '-5'],
        [z.code, '0', '-6'],
      ].sort(),
    )
    await check()
  })

  it('nghiệm thu 4 — bán xen ngang: tồn 10, đếm 8 (tồn lúc đếm 10), bán 2 → tồn 8; hoàn thành → −2 → tồn 6, dòng tô nổi kèm hóa đơn', async () => {
    const p = await product('Sữa hộp')
    await receive(p.id, '10', '100')
    const id = await draft([{ productId: p.id, actualQty: '8' }])
    const inv = await sell(p.id, '2')
    expect(await onHand(p.id)).toBe('8')
    const pre = (await T.api('GET', `${KK}/${id}/interleaved`, H())).body
    expect(pre.lines.length).toBe(1)
    expect(pre.lines[0]).toMatchObject({ snapshotQty: '10', currentQty: '8', actualQty: '8' })
    expect(pre.lines[0].docs.map((d: any) => [d.docType, d.docCode, d.qtyChange])).toEqual([
      ['HD', inv.code, '-2'],
    ])
    const r = await complete(id)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(await onHand(p.id)).toBe('6')
    const line = (await T.api('GET', `${KK}/${id}`, H())).body.lines[0]
    expect(line).toMatchObject({
      snapshotQty: '10',
      currentQty: '8',
      diffQty: '-2',
      hasInterleavedDocs: true,
    })
    await check()
  })

  it('bán xen ngang + "đếm lại" lúc hoàn thành → tồn lúc đếm lấy tồn hiện tại (kiểu KiotViet cho dòng đó)', async () => {
    const p = await product('Sữa chua')
    await receive(p.id, '10', '100')
    const id = await draft([{ productId: p.id, actualQty: '8' }])
    await sell(p.id, '2')
    const lineId = (await T.api('GET', `${KK}/${id}`, H())).body.lines[0].id
    expect((await complete(id, { recountLineIds: [lineId] })).status).toBe(200)
    expect(await onHand(p.id)).toBe('8')
    await check()
  })

  it('nghiệm thu 5: kiểm thừa +3 (5 → 8), bán 7 (còn 1) → hủy phiếu kiểm bị chặn (cần trừ 3, tồn còn 1)', async () => {
    const p = await product('Mì gói')
    await receive(p.id, '5', '100')
    const id = await draft([{ productId: p.id, actualQty: '8' }])
    expect((await complete(id)).status).toBe(200)
    expect(await onHand(p.id)).toBe('8')
    // Thừa nhập theo giá vốn hiện tại → giá vốn không đổi.
    expect(await cost(p.id)).toEqual({ cost: '100', value: '800' })
    await sell(p.id, '7')
    const c = await cmd('POST', `${KK}/${id}/cancel`, { reason: 'Thử hủy' })
    expect(c.body.code).toBe('STOCK_INSUFFICIENT')
    expect(await onHand(p.id)).toBe('1')
    await check()
  })

  it('đếm nhiều lần: ghi đè lấy lại tồn lúc đếm; cộng thêm giữ tồn lúc đếm lần đầu; khớp = số phần mềm; xóa số đếm', async () => {
    const p = await product('Nước ngọt')
    await receive(p.id, '20', '10')
    const id = await draft([{ productId: p.id }])
    let x = await count(id, [{ productId: p.id, actualQty: '7' }])
    expect(x.lines[0]).toMatchObject({ actualQty: '7', snapshotQty: '20' })
    await sell(p.id, '1')
    x = await count(id, [{ productId: p.id, actualQty: '5', mode: 'ADD' }])
    expect(x.lines[0]).toMatchObject({ actualQty: '12', snapshotQty: '20', currentQty: '19' })
    x = await count(id, [{ productId: p.id, actualQty: '18', mode: 'OVERWRITE' }])
    expect(x.lines[0]).toMatchObject({ actualQty: '18', snapshotQty: '19', diffQty: '-1' })
    x = await count(id, [{ productId: p.id, mode: 'MATCH' }])
    expect(x.lines[0]).toMatchObject({ actualQty: '19', snapshotQty: '19', diffQty: '0' })
    x = await count(id, [{ productId: p.id, actualQty: null }])
    expect(x.lines[0].actualQty).toBeNull()
    expect(x.draftRev).toBeGreaterThanOrEqual(4)
    // Đơn vị quy đổi: đếm 1 thùng (12) → dòng hàng cơ bản.
    const u = await product('Bia lon', {
      units: [{ unitName: 'Thùng', conversionValue: '12', basePrice: '11000' }],
    })
    x = await count(id, [{ productId: u.units[0].id, actualQty: '1' }])
    expect(x.lines.find((l: any) => l.productId === u.id)).toMatchObject({
      actualQty: '12',
      snapshotQty: '0',
    })
    await cmd('POST', `${KK}/${id}/cancel`, { reason: 'Thử' })
    const no = await T.api('PUT', `${KK}/${id}/lines`, {
      ...H(),
      body: [{ productId: p.id, actualQty: '1' }],
    })
    expect(no.body.code).toBe('DOC_STATUS_INVALID')
    await check()
  })

  it('dòng trống khi hoàn thành: hỏi trước → "coi là 0" hoặc "bỏ khỏi phiếu"; gửi lại cùng khóa → kết quả cũ', async () => {
    const [a, b] = [await product('Trống A'), await product('Trống B')]
    await receive(a.id, '4', '10')
    await receive(b.id, '4', '10')
    const id = await draft([{ productId: a.id, actualQty: '4' }, { productId: b.id }])
    const ask = await complete(id)
    expect(ask.body.code).toBe('VALIDATION_FAILED')
    expect(ask.body.details).toMatchObject({ blankCount: 1 })
    const key = randomUUID()
    const r = await complete(id, { blankLines: 'DROP' }, key)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const again = await complete(id, { blankLines: 'DROP' }, key)
    expect(again.body).toEqual(r.body)
    expect((await T.api('GET', `${KK}/${id}`, H())).body.lines.length).toBe(1)
    expect(await onHand(b.id)).toBe('4')

    const id2 = await draft([{ productId: b.id }])
    expect((await complete(id2, { blankLines: 'ZERO' })).status).toBe(200)
    expect(await onHand(b.id)).toBe('0')
    await check()
  })

  it('kiểm kho đầu kỳ: hàng mới 20 cái giá vốn nhập tay 15.000 → tồn 20, giá vốn 15.000; phiếu thường không nhập giá vốn được', async () => {
    const p = await product('Hàng đầu kỳ')
    const r = await cmd('POST', KK, {
      action: 'complete',
      warehouseId: wh,
      isOpening: true,
      lines: [{ productId: p.id, actualQty: '20', openingUnitCost: '15000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await onHand(p.id)).toBe('20')
    expect(await cost(p.id)).toEqual({ cost: '15000', value: '300000' })
    const x = (await T.api('GET', `${KK}/${r.body.docId}`, H())).body
    expect(x).toMatchObject({ isOpening: true, totalDiffValue: '300000' })
    const bad = await cmd('POST', KK, {
      action: 'draft',
      warehouseId: wh,
      lines: [{ productId: p.id, actualQty: '1', openingUnitCost: '1' }],
    })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    await check()
  })

  it('cân bằng làm âm kho (thiếu nhiều hơn tồn hiện tại do bán xen ngang) → STOCK_INSUFFICIENT, gợi ý đếm lại', async () => {
    const p = await product('Hàng âm')
    await receive(p.id, '5', '10')
    const id = await draft([{ productId: p.id, actualQty: '0' }])
    await sell(p.id, '3')
    const r = await complete(id)
    expect(r.body.code).toBe('STOCK_INSUFFICIENT')
    expect(await onHand(p.id)).toBe('2')
    const lineId = (await T.api('GET', `${KK}/${id}`, H())).body.lines[0].id
    expect((await complete(id, { recountLineIds: [lineId] })).status).toBe(200)
    expect(await onHand(p.id)).toBe('0')
    await check()
  })

  it('thêm cả nhóm hàng vào phiếu, bỏ 1 dòng, sao chép phiếu, danh sách lọc', async () => {
    const cat = (
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm kiểm riêng' } })
    ).body.id
    const [a, b] = [
      await product('Nhóm 1', { categoryId: cat }),
      await product('Nhóm 2', { categoryId: cat }),
    ]
    const id = await draft([])
    let x = (await T.api('POST', `${KK}/${id}/add-category`, { ...H(), body: { categoryId: cat } })).body
    expect(x.lines.map((l: any) => l.productId).sort()).toEqual([a.id, b.id].sort())
    x = (await T.api('DELETE', `${KK}/${id}/lines/${a.id}`, H())).body
    expect(x.lines.map((l: any) => l.productId)).toEqual([b.id])
    const cp = await cmd('POST', `${KK}/${id}/copy`, {})
    expect(cp.status, JSON.stringify(cp.body)).toBe(201)
    const y = (await T.api('GET', `${KK}/${cp.body.docId}`, H())).body
    expect(y.lines.map((l: any) => [l.productId, l.actualQty])).toEqual([[b.id, null]])
    const list = (await T.api('GET', `${KK}?status=DRAFT&q=${encodeURIComponent(b.code)}`, H())).body.items
    expect(list.map((r: any) => r.id).sort()).toEqual([id, cp.body.docId].sort())
    await check()
  })
})

describe('S14 — xuất hủy, xuất dùng nội bộ (03 B4b, B4c)', () => {
  it('xuất hủy 3 (giá vốn 100) → tồn 7, giá trị 300, chi phí xuất hủy; chứng từ liên quan; vượt tồn → chặn', async () => {
    const p = await product('Bánh hết hạn')
    const pn = await receive(p.id, '10', '100')
    const expired = reasons.find((r) => r.systemCode === 'EXPIRED')
    const r = await cmd('POST', XH, {
      action: 'complete',
      warehouseId: wh,
      categoryId: expired.id,
      relatedDocCode: pn.code,
      note: 'Hết hạn 30/11',
      lines: [{ productId: p.id, qty: '3' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^XH/)
    expect(await onHand(p.id)).toBe('7')
    expect(await cost(p.id)).toEqual({ cost: '100', value: '700' })
    const x = (await T.api('GET', `${XH}/${r.body.docId}`, H())).body
    expect(x).toMatchObject({
      status: 'COMPLETED',
      categoryName: expired.name,
      totalValue: '300',
      relatedDoc: { type: 'PN', id: pn.docId, code: pn.code },
    })
    expect(x.lines[0]).toMatchObject({ qty: '3', unitCost: '100', value: '300' })
    const stat = await q(`SELECT disposal_value::text AS v FROM daily_product_stats WHERE product_id = $1`, [
      p.id,
    ])
    expect(stat[0].v).toBe('300.0000')
    const over = await cmd('POST', XH, {
      action: 'complete',
      warehouseId: wh,
      categoryId: expired.id,
      lines: [{ productId: p.id, qty: '8' }],
    })
    expect(over.body.code).toBe('STOCK_INSUFFICIENT')
    const badRel = await cmd('POST', XH, {
      action: 'complete',
      warehouseId: wh,
      categoryId: expired.id,
      relatedDocCode: 'CH999999',
      lines: [{ productId: p.id, qty: '1' }],
    })
    expect(badRel.body.code).toBe('VALIDATION_FAILED')
    const list = (await T.api('GET', `${XH}?q=${encodeURIComponent(p.code)}`, H())).body.items
    expect(list.map((i: any) => [i.code, i.totalQty, i.totalValue])).toEqual([[r.body.code, '3', '300']])
    await check()
  })

  it('nghiệm thu B5-8: xuất hủy ngày trước, hủy phiếu hôm nay → chi phí ngày gốc giữ nguyên, ngày hủy ghi số âm', async () => {
    const p = await product('Hàng vỡ')
    const op = await cmd('POST', KK, {
      action: 'complete',
      warehouseId: wh,
      isOpening: true,
      lines: [{ productId: p.id, actualQty: '10', openingUnitCost: '100' }],
    })
    const broken = reasons.find((r) => r.systemCode === 'BROKEN')
    const r = await cmd('POST', XH, {
      action: 'complete',
      warehouseId: wh,
      categoryId: broken.id,
      lines: [{ productId: p.id, qty: '2' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    // Đẩy 2 chứng từ của hàng này về hôm qua (như lập hôm qua).
    const docs = [op.body.docId, r.body.docId]
    await q(`UPDATE stock_movements SET txn_time = txn_time - interval '1 day' WHERE product_id = $1`, [p.id])
    await q(
      `UPDATE posted_documents SET txn_time = txn_time - interval '1 day' WHERE doc_id = ANY($1::uuid[])`,
      [docs],
    )
    await q(
      `UPDATE posted_doc_metrics SET business_date = business_date - 1 WHERE doc_id = ANY($1::uuid[])`,
      [docs],
    )
    await q(`UPDATE daily_product_stats SET business_date = business_date - 1 WHERE product_id = $1`, [p.id])
    await q(`UPDATE disposals SET txn_time = txn_time - interval '1 day' WHERE id = $1`, [r.body.docId])
    await q(`UPDATE stocktakes SET txn_time = txn_time - interval '1 day' WHERE id = $1`, [op.body.docId])
    await check()
    const c = await cmd('POST', `${XH}/${r.body.docId}/cancel`, { reason: 'Không vỡ' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await onHand(p.id)).toBe('10')
    expect(await cost(p.id)).toEqual({ cost: '100', value: '1000' })
    const stats = await q(
      `SELECT business_date::text AS d, disposal_value::text AS v FROM daily_product_stats WHERE product_id = $1
       ORDER BY business_date`,
      [p.id],
    )
    expect(stats.map((s) => s.v)).toEqual(['200.0000', '-200.0000'])
    expect(stats[0].d < stats[1].d).toBe(true)
    expect((await T.api('GET', `${XH}/${r.body.docId}`, H())).body.status).toBe('CANCELLED')
    await check()
  })

  it('phiếu tạm xuất hủy: lưu tạm (không trừ tồn) → sửa → hoàn thành giữ mã; sao chép; sửa thông tin chung', async () => {
    const p = await product('Hàng tạm hủy')
    await receive(p.id, '10', '100')
    const lost = reasons.find((r) => r.systemCode === 'LOST')
    const d = await cmd('POST', XH, {
      action: 'draft',
      warehouseId: wh,
      categoryId: lost.id,
      lines: [{ productId: p.id, qty: '1' }],
    })
    expect(d.status, JSON.stringify(d.body)).toBe(201)
    expect(d.body.status).toBe('DRAFT')
    expect(await onHand(p.id)).toBe('10')
    const u = await T.api('PUT', `${XH}/${d.body.docId}`, {
      ...H(),
      body: { warehouseId: wh, categoryId: lost.id, lines: [{ productId: p.id, qty: '4' }] },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    const c = await cmd('POST', `${XH}/${d.body.docId}/complete`, {})
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(c.body.code).toBe(d.body.code)
    expect(await onHand(p.id)).toBe('6')
    const info = await T.api('PATCH', `${XH}/${d.body.docId}/info`, { ...H(), body: { note: 'Mất trộm' } })
    expect(info.body.note).toBe('Mất trộm')
    const cp = await cmd('POST', `${XH}/${d.body.docId}/copy`, {})
    expect(cp.body.status).toBe('DRAFT')
    expect(cp.body.code).not.toBe(d.body.code)
    expect(await onHand(p.id)).toBe('6')
    await check()
  })

  it('xuất dùng nội bộ (loại xuất, người nhận) → giá trị = giá vốn hiện tại; hủy → hoàn tồn; danh mục loại xuất', async () => {
    const p = await product('Giấy in')
    await receive(p.id, '10', '100')
    await receive(p.id, '10', '200') // giá vốn 150
    const t = await T.api('POST', '/api/v1/inventory/internal-issue-types', {
      ...H(),
      body: { name: 'Sự kiện' },
    })
    expect(t.status, JSON.stringify(t.body)).toBe(201)
    const dup = await T.api('POST', '/api/v1/inventory/internal-issue-types', {
      ...H(),
      body: { name: 'sự kiện' },
    })
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
    const r = await cmd('POST', XD, {
      action: 'complete',
      warehouseId: wh,
      categoryId: t.body.id,
      receiverUserId: T.ids.manager,
      lines: [{ productId: p.id, qty: '3' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^XD/)
    expect(await onHand(p.id)).toBe('17')
    const x = (await T.api('GET', `${XD}/${r.body.docId}`, H())).body
    expect(x).toMatchObject({ categoryName: 'Sự kiện', totalValue: '450', receiverUserId: T.ids.manager })
    const stat = await q(
      `SELECT internal_issue_value::text AS v FROM daily_product_stats WHERE product_id = $1`,
      [p.id],
    )
    expect(stat[0].v).toBe('450.0000')
    const office = types.find((y) => y.name === 'Văn phòng phẩm')
    const info = await T.api('PATCH', `${XD}/${r.body.docId}/info`, {
      ...H(),
      body: { categoryId: office.id },
    })
    expect(info.body.categoryName).toBe('Văn phòng phẩm')
    const c = await cmd('POST', `${XD}/${r.body.docId}/cancel`, { reason: 'Không dùng' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await onHand(p.id)).toBe('20')
    expect(await cost(p.id)).toEqual({ cost: '150', value: '3000' })
    await check()
  })
})

describe('S14 — tồn kho, thẻ kho (03 B3)', () => {
  it('tồn theo chi nhánh / kho, khả dụng, toàn chuỗi; chi tiết theo chi nhánh → kho; giá vốn theo quyền', async () => {
    const p = await product('Hàng tồn', { minQty: '5', maxQty: '50' })
    await receive(p.id, '3', '1000')
    const page = (await T.api('GET', `/api/v1/inventory/stock?q=${encodeURIComponent(p.code)}`, H())).body
      .items
    expect(page[0]).toMatchObject({
      productId: p.id,
      onHand: '3',
      reserved: '0',
      available: '3',
      chainOnHand: '3',
      belowMin: true,
      cost: '1000',
      value: '3000',
    })
    const below = (
      await T.api('GET', `/api/v1/inventory/stock?stock=below_min&q=${encodeURIComponent(p.code)}`, H())
    ).body.items
    expect(below.length).toBe(1)
    const bd = (await T.api('GET', `/api/v1/inventory/stock/${p.id}`, H())).body
    expect(bd).toMatchObject({ productId: p.id, chainOnHand: '3', minQty: '5', maxQty: '50' })
    expect(bd.branches[0]).toMatchObject({ branchId: T.ids.b1, onHand: '3', avgCost: '1000' })
    expect(bd.branches[0].warehouses[0]).toMatchObject({ warehouseId: wh, onHand: '3', available: '3' })
    // Thu ngân không có quyền xem giá vốn → không có cột giá vốn.
    const cashier = await T.token('thungan')
    const cs = await T.api(
      'GET',
      `/api/v1/inventory/stock?q=${encodeURIComponent(p.code)}`,
      H({ token: cashier }),
    )
    expect(cs.status, JSON.stringify(cs.body)).toBe(200)
    expect(cs.body.items[0].cost).toBeUndefined()
    const card = (await T.api('GET', `/api/v1/inventory/stock-card?productId=${p.id}`, H())).body.items
    expect(card[0]).toMatchObject({
      docType: 'PN',
      qtyChange: '3',
      onHandAfter: '3',
      partnerName: 'NCC kho thử',
    })
  })
})
