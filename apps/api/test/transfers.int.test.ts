/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S15 — chuyển hàng & báo lệch (03 B5, QĐ-04, 12 §5.3, QĐ-11 = B): gửi trừ kho chuyển theo giá vốn bên chuyển, nhận cộng kho nhận
 * đúng SL trên phiếu, giá trị rời bên chuyển = giá trị vào bên nhận (4 số lẻ), giá vốn bình quân bên nhận; cùng chi nhánh giá vốn
 * không đổi; báo lệch (ghi chú bắt buộc, chặn nhận, thông báo), hủy khi đang chuyển (đảo tại lúc hủy, báo lệch tự đóng), lập phiếu
 * đúng → báo lệch ghi mã phiếu mới; đã nhận không hủy; xuất hủy phần mất với chứng từ liên quan. Bất biến sau mỗi kịch bản.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let w11: string
let w12: string
let w21: string
let sup: string
let catId: string
const H = (branch: string, extra: Partial<Call> = {}): Call => ({ token: admin, branch, ...extra })
const A = () => H(T.ids.b1)
const B = () => H(T.ids.b2)
const cmd = (method: string, path: string, body: unknown, c: Call, key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const TR = '/api/v1/inventory/transfers'

let pSeq = 0
const product = async (name: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...A(),
    body: {
      name,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: '1000',
      barcode: `9944${String(++pSeq).padStart(8, '0')}`,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const receive = async (c: Call, warehouseId: string, productId: string, qty: string, unitPrice: string) => {
  const r = await cmd(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId,
      supplierId: c.branch === T.ids.b1 ? sup : null,
      lines: [{ productId, qty, unitPrice }],
    },
    c,
  )
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}
const onHand = async (productId: string, warehouseId: string) =>
  (await StockQuery.onHand(T.t.pool, { warehouseId, productIds: [productId] }))[0]?.onHand.toString() ?? '0'
const cost = async (branchId: string, productId: string) =>
  (await StockQuery.branchCost(T.t.pool, { branchId, productIds: [productId] }))[0]?.avgCost.toString() ?? '0'
const send = async (
  productId: string,
  qty: string,
  toWarehouseId = w21,
  extra: Record<string, unknown> = {},
) => {
  const r = await cmd(
    'POST',
    TR,
    { action: 'send', fromWarehouseId: w11, toWarehouseId, lines: [{ productId, qty }], ...extra },
    A(),
  )
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const recv = (id: string, c: Call = B(), key = randomUUID()) => cmd('POST', `${TR}/${id}/receive`, {}, c, key)
const movements = (docId: string) =>
  q(
    `SELECT doc_type, warehouse_id, qty_change::text, value_change::text, reverses_movement_id FROM stock_movements
     WHERE doc_id = $1 ORDER BY seq`,
    [docId],
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm chuyển thử' } }))
    .body.id
  const wh = await q(`SELECT id, branch_id, is_default FROM warehouses ORDER BY code`)
  w11 = wh.find((w) => w.branch_id === T.ids.b1 && w.is_default).id
  w12 = wh.find((w) => w.branch_id === T.ids.b1 && !w.is_default).id
  w21 = wh.find((w) => w.branch_id === T.ids.b2).id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC chuyển thử' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

describe('S15 — chuyển hàng (03 B5)', () => {
  it('nghiệm thu 1+2: A tồn 10 (giá vốn 100) chuyển 4 → A 6, B chưa đổi; B nhận đúng 4, giá vốn 100; giá trị rời = giá trị vào', async () => {
    const p = await product('Nước suối')
    await receive(A(), w11, p.id, '10', '100')
    const t = await send(p.id, '4')
    expect(t.code).toMatch(/^CH/)
    expect([await onHand(p.id, w11), await onHand(p.id, w21)]).toEqual(['6', '0'])
    const d = (await T.api('GET', `${TR}/${t.docId}`, B())).body
    expect(d).toMatchObject({ status: 'IN_TRANSIT', direction: 'in', totalQty: '4', totalValue: '400' })
    expect(d.lines[0]).toMatchObject({ qty: '4', transferPrice: '100', value: '400' })
    const key = randomUUID()
    const r = await recv(t.docId, B(), key)
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body).toMatchObject({ docId: t.docId, code: t.code })
    expect((await recv(t.docId, B(), key)).body).toEqual(r.body) // gửi lại cùng khóa → kết quả cũ
    expect([await onHand(p.id, w11), await onHand(p.id, w21)]).toEqual(['6', '4'])
    expect(await cost(T.ids.b2, p.id)).toBe('100')
    const mv = await movements(t.docId)
    expect(mv.map((m) => [m.doc_type, m.qty_change, m.value_change])).toEqual([
      ['CH', '-4.0000', '-400.0000'],
      ['CHN', '4.0000', '400.0000'],
    ])
    const done = (await T.api('GET', `${TR}/${t.docId}`, A())).body
    expect(done).toMatchObject({ status: 'RECEIVED', direction: 'out' })
    expect(done.receivedAt >= done.sentAt).toBe(true)
    // Đã nhận → không hủy; nhận lại → chặn.
    expect((await cmd('POST', `${TR}/${t.docId}/cancel`, { reason: 'Thử' }, A())).body.code).toBe(
      'DOC_STATUS_INVALID',
    )
    expect((await recv(t.docId)).body.code).toBe('DOC_STATUS_INVALID')
    await check()
  })

  it('giá vốn lẻ: giá trị rời bên chuyển = giá trị vào bên nhận đến 4 số lẻ; bình quân bên nhận đúng', async () => {
    const p = await product('Dầu ăn')
    await receive(A(), w11, p.id, '3', '100')
    await receive(A(), w11, p.id, '4', '101') // giá vốn A = 704 / 7
    await receive(B(), w21, p.id, '5', '130') // B: 5 × 130 = 650
    const t = await send(p.id, '2')
    await recv(t.docId)
    const mv = await movements(t.docId)
    expect(mv[0]!.value_change).toBe(`-${mv[1]!.value_change}`)
    const out = (await T.api('GET', `${TR}/${t.docId}`, A())).body
    expect(out.totalValue).toBe(mv[1]!.value_change.replace(/0+$/, '').replace(/\.$/, ''))
    const [bc] = await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b2, productIds: [p.id] })
    expect(bc!.onHand.toString()).toBe('7')
    expect(bc!.value.toString()).toBe((650 + Number(mv[1]!.value_change)).toFixed(4).replace(/\.?0+$/, ''))
    await check()
  })

  it('nghiệm thu 6: chuyển giữa kho 1 và kho 2 cùng chi nhánh → giá vốn chi nhánh không đổi', async () => {
    const p = await product('Đường cát')
    await receive(A(), w11, p.id, '3', '100')
    await receive(A(), w11, p.id, '4', '101')
    const before = await cost(T.ids.b1, p.id)
    const t = await send(p.id, '5', w12)
    const r = await recv(t.docId, A())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect([await onHand(p.id, w11), await onHand(p.id, w12)]).toEqual(['2', '5'])
    expect(await cost(T.ids.b1, p.id)).toBe(before)
    await check()
  })

  it('nghiệm thu 3: báo lệch không ghi chú → chặn; có ghi chú → vẫn Đang chuyển + thông báo; nhận → chặn; hủy → A về 10; phiếu mới 3 → B nhận 3; báo lệch ghi mã phiếu mới', async () => {
    const p = await product('Bánh mì')
    await receive(A(), w11, p.id, '10', '100')
    const t = await send(p.id, '4')
    const empty = await T.api('POST', `${TR}/${t.docId}/discrepancies`, { ...B(), body: { note: '  ' } })
    expect(empty.body.code).toBe('VALIDATION_FAILED')
    const fromA = await T.api('POST', `${TR}/${t.docId}/discrepancies`, { ...A(), body: { note: 'Thiếu 1' } })
    expect(fromA.body.code).toBe('BRANCH_SCOPE_DENIED')
    const rep = await T.api('POST', `${TR}/${t.docId}/discrepancies`, {
      ...B(),
      body: { note: 'Thiếu 1 cái', images: ['https://anh.vd/1.jpg'] },
    })
    expect(rep.status, JSON.stringify(rep.body)).toBe(200)
    expect(rep.body).toMatchObject({ status: 'IN_TRANSIT', hasDiscrepancy: true })
    expect(rep.body.discrepancies[0]).toMatchObject({
      status: 'OPEN',
      note: 'Thiếu 1 cái',
      images: ['https://anh.vd/1.jpg'],
    })
    const notes = await q(
      `SELECT DISTINCT branch_id FROM notifications WHERE template = 'transfer.discrepancy_reported' AND data->>'transferId' = $1`,
      [t.docId],
    )
    expect(notes.map((n) => n.branch_id).sort()).toEqual([T.ids.b1, T.ids.b2].sort())
    expect((await recv(t.docId)).body.code).toBe('TRANSFER_HAS_DISCREPANCY')
    expect((await T.api('GET', `${TR}/pending`, A())).body).toMatchObject({ discrepancy: 1 })

    const c = await cmd('POST', `${TR}/${t.docId}/cancel`, { reason: 'Gửi nhầm số' }, A())
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await onHand(p.id, w11)).toBe('10')
    const mv = await movements(t.docId)
    expect(mv.map((m) => [m.qty_change, m.reverses_movement_id !== null])).toEqual([
      ['-4.0000', false],
      ['4.0000', true],
    ])
    const old = (await T.api('GET', `${TR}/${t.docId}`, B())).body
    expect(old).toMatchObject({ status: 'CANCELLED', hasDiscrepancy: false })
    expect(old.discrepancies[0].status).toBe('RESOLVED')
    expect(old.discrepancies[0].resolutionNote).toContain('Hủy phiếu chuyển')

    const t2 = await send(p.id, '3', w21, { relatedDocCode: t.code })
    expect((await recv(t2.docId)).status).toBe(200)
    expect([await onHand(p.id, w11), await onHand(p.id, w21)]).toEqual(['7', '3'])
    const after = (await T.api('GET', `${TR}/${t.docId}`, A())).body
    expect(after.discrepancies[0].relatedDoc).toMatchObject({ type: 'CH', code: t2.code })
    expect(after.discrepancies[0].resolutionNote).toContain(t2.code)
    const n2 = await q(
      `SELECT 1 FROM notifications WHERE template = 'transfer.sent' AND data->>'transferId' = $1`,
      [t2.docId],
    )
    expect(n2.length).toBeGreaterThan(0)
    await check()
  })

  it('bên nhận kiểm lại thấy đúng → gỡ báo lệch rồi nhận; nhận ở chi nhánh khác → chặn', async () => {
    const p = await product('Sữa đặc')
    await receive(A(), w11, p.id, '5', '100')
    const t = await send(p.id, '2')
    expect((await recv(t.docId, A())).body.code).toBe('BRANCH_SCOPE_DENIED')
    const rep = (
      await T.api('POST', `${TR}/${t.docId}/discrepancies`, { ...B(), body: { note: 'Hình như thiếu' } })
    ).body
    const did = rep.discrepancies[0].id
    const res = await T.api('POST', `${TR}/${t.docId}/discrepancies/${did}/resolve`, {
      ...B(),
      body: { resolutionNote: 'Đếm lại đủ 2' },
    })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.hasDiscrepancy).toBe(false)
    expect((await recv(t.docId)).status).toBe(200)
    expect(await onHand(p.id, w21)).toBe('2')
    await check()
  })

  it('mất hàng khi chuyển: nhận đủ rồi xuất hủy phần mất ở bên nhận (lý do "Thiếu khi chuyển hàng", chứng từ liên quan = phiếu chuyển)', async () => {
    const p = await product('Trứng gà')
    await receive(A(), w11, p.id, '10', '100')
    const t = await send(p.id, '5')
    await recv(t.docId)
    const reason = (await T.api('GET', '/api/v1/inventory/disposal-reasons', B())).body.items.find(
      (r: any) => r.systemCode === 'TRANSFER_SHORTAGE',
    )
    const x = await cmd(
      'POST',
      '/api/v1/inventory/disposals',
      {
        action: 'complete',
        warehouseId: w21,
        categoryId: reason.id,
        relatedDocCode: t.code,
        lines: [{ productId: p.id, qty: '1' }],
      },
      B(),
    )
    expect(x.status, JSON.stringify(x.body)).toBe(201)
    const d = (await T.api('GET', `/api/v1/inventory/disposals/${x.body.docId}`, B())).body
    expect(d.relatedDoc).toMatchObject({ type: 'CH', id: t.docId, code: t.code })
    expect(await onHand(p.id, w21)).toBe('4')
    await check()
  })

  it('gửi quá tồn → STOCK_INSUFFICIENT; phiếu tạm → sửa → gửi giữ mã; danh sách chiều đi / đến; thẻ kho bên nhận', async () => {
    const p = await product('Muối')
    await receive(A(), w11, p.id, '3', '100')
    const over = await cmd(
      'POST',
      TR,
      { action: 'send', fromWarehouseId: w11, toWarehouseId: w21, lines: [{ productId: p.id, qty: '4' }] },
      A(),
    )
    expect(over.body.code).toBe('STOCK_INSUFFICIENT')
    const dr = await cmd(
      'POST',
      TR,
      { action: 'draft', fromWarehouseId: w11, toWarehouseId: w21, lines: [{ productId: p.id, qty: '1' }] },
      A(),
    )
    expect(dr.body.status).toBe('DRAFT')
    expect(await onHand(p.id, w11)).toBe('3')
    // Bên nhận không thấy phiếu tạm.
    expect((await T.api('GET', `${TR}/${dr.body.docId}`, B())).body.code).toBe('BRANCH_SCOPE_DENIED')
    const up = await T.api('PUT', `${TR}/${dr.body.docId}`, {
      ...A(),
      body: { fromWarehouseId: w11, toWarehouseId: w21, lines: [{ productId: p.id, qty: '2' }] },
    })
    expect(up.status, JSON.stringify(up.body)).toBe(200)
    const s = await cmd('POST', `${TR}/${dr.body.docId}/complete`, {}, A())
    expect(s.status, JSON.stringify(s.body)).toBe(200)
    expect(s.body).toMatchObject({ code: dr.body.code })
    expect(await onHand(p.id, w11)).toBe('1')
    const outList = (await T.api('GET', `${TR}?direction=out&q=${encodeURIComponent(p.code)}`, A())).body
      .items
    expect(outList.map((x: any) => [x.code, x.status, x.direction])).toEqual([
      [dr.body.code, 'IN_TRANSIT', 'out'],
    ])
    const inList = (await T.api('GET', `${TR}?direction=in&q=${encodeURIComponent(p.code)}`, B())).body.items
    expect(inList.map((x: any) => [x.code, x.direction])).toEqual([[dr.body.code, 'in']])
    await recv(dr.body.docId)
    const card = (await T.api('GET', `/api/v1/inventory/stock-card?productId=${p.id}`, B())).body.items
    expect(card.map((m: any) => [m.docType, m.docCode, m.qtyChange])).toEqual([['CHN', dr.body.code, '2']])
    await check()
  })
})
