/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-065 — Đặt hàng nhập (DHN): phiếu đặt không ghi sổ; phiếu nhập tạo từ phiếu đặt → số đã nhập, tình trạng nhập; hủy phiếu
 * nhập → số đã nhập giảm; không hủy phiếu đặt khi còn phiếu nhập; phân quyền; chi nhánh khác; gửi lại cùng khóa.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let A: any
let B: any
let sup: string
let wh: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const PO = '/api/v1/purchasing/purchase-orders'
const PN = '/api/v1/purchasing/purchase-receipts'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm DHN' } })).body
  const mk = async (name: string) => {
    const r = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name, basePrice: '20000', unitName: 'Bao', categoryId: cat.id },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    return r.body
  }
  A = await mk('Phân đạm DHN')
  B = await mk('Phân lân DHN')
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC DHN' } })).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('CR-065 — đặt hàng nhập', () => {
  it('tạo phiếu đặt: mã DHN, thành tiền dòng làm tròn trước, không ghi sổ; gửi lại cùng khóa → 1 phiếu', async () => {
    const key = randomUUID()
    const body = {
      action: 'draft',
      supplierId: sup,
      expectedDate: '2026-12-31',
      note: ' đặt đợt 1 ',
      lines: [
        { productId: A.id, qty: '10', unitPrice: '12000' },
        { productId: B.id, qty: '1.5', unitPrice: '3333.33' },
      ],
    }
    const r = await cmd('POST', PO, body, {}, key)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^DHN/)
    expect(r.body).toMatchObject({
      status: 'DRAFT',
      expectedDate: '2026-12-31',
      note: 'đặt đợt 1',
      totalGoods: '125000', // 120.000 + làm tròn(1,5 × 3.333,33 = 4.999,995) = 5.000
      orderedQty: '11.5',
      receivedQty: '0',
      receiveState: 'NONE',
    })
    expect(r.body.lines[1]).toMatchObject({ lineAmount: '5000', unitName: 'Bao' })
    const again = await cmd('POST', PO, body, {}, key)
    expect(again.body.id).toBe(r.body.id)
    expect(
      (await q(`SELECT count(*)::int AS n FROM purchase_orders WHERE client_uuid = $1`, [key]))[0].n,
    ).toBe(1)
    // Không ghi sổ: tồn và nợ NCC không đổi.
    expect(
      (await q(`SELECT count(*)::int AS n FROM stock_movements WHERE product_id = $1`, [A.id]))[0].n,
    ).toBe(0)
    await assertInvariants(T.t.pool)

    const list = (await T.api('GET', `${PO}?q=dam dhn`, H())).body
    expect(list.items.map((x: any) => x.id)).toContain(r.body.id)
    expect(list.total).toBeGreaterThanOrEqual(1)
    expect((await T.api('GET', `${PO}?status=CANCELLED`, H())).body.items).toHaveLength(0)
  })

  it('sửa, xác nhận; nhập một phần rồi nhập đủ theo phiếu đặt; hủy phiếu nhập → số đã nhập giảm; kết thúc', async () => {
    const o = (
      await cmd('POST', PO, {
        action: 'draft',
        supplierId: sup,
        lines: [{ productId: A.id, qty: '5', unitPrice: '12000' }],
      })
    ).body
    const up = await T.api('PUT', `${PO}/${o.id}`, {
      ...H(),
      body: {
        supplierId: sup,
        lines: [
          { productId: A.id, qty: '10', unitPrice: '12000' },
          { productId: B.id, qty: '4', unitPrice: '5000' },
        ],
      },
    })
    expect(up.status, JSON.stringify(up.body)).toBe(200)
    expect(up.body.totalGoods).toBe('140000')

    // Nhập 6 bao A theo phiếu đặt (phiếu tạm tự thành "Đã xác nhận NCC").
    const receive = (lines: unknown[], key = randomUUID()) =>
      cmd(
        'POST',
        PN,
        { action: 'complete', warehouseId: wh, supplierId: sup, purchaseOrderId: o.id, lines },
        {},
        key,
      )
    const k1 = randomUUID()
    const pn1 = await receive([{ productId: A.id, qty: '6', unitPrice: '12000' }], k1)
    expect(pn1.status, JSON.stringify(pn1.body)).toBe(201)
    // Gửi lại cùng khóa: không tạo phiếu nhập thứ hai, không cộng trùng.
    await receive([{ productId: A.id, qty: '6', unitPrice: '12000' }], k1)
    let d = (await T.api('GET', `${PO}/${o.id}`, H())).body
    expect(d).toMatchObject({ status: 'CONFIRMED', receivedQty: '6', receiveState: 'PARTIAL' })
    expect(d.lines[0].receivedQty).toBe('6')
    expect(d.receipts).toHaveLength(1)
    expect((await T.api('GET', `${PN}/${pn1.body.docId}`, H())).body.purchaseOrder).toMatchObject({
      id: o.id,
      code: o.code,
    })

    // Còn phiếu nhập → không hủy được phiếu đặt.
    const noCancel = await T.api('POST', `${PO}/${o.id}/cancel`, { ...H(), body: { reason: 'thử' } })
    expect(noCancel.body.code).toBe('DOC_STATUS_INVALID')

    // Nhập nốt: A về 5 (vượt 1 so với số đặt — không chặn), B về đủ 4.
    const pn2 = await receive([
      { productId: A.id, qty: '5', unitPrice: '12000' },
      { productId: B.id, qty: '4', unitPrice: '5000' },
    ])
    expect(pn2.status, JSON.stringify(pn2.body)).toBe(201)
    d = (await T.api('GET', `${PO}/${o.id}`, H())).body
    expect(d).toMatchObject({ receivedQty: '14', receiveState: 'FULL' }) // A tính tối đa 10 + B 4
    expect(d.lines[0].receivedQty).toBe('11')
    expect((await T.api('GET', `${PO}?q=${o.code}`, H())).body.items[0]).toMatchObject({
      orderedQty: '14',
      receivedQty: '14',
      receiveState: 'FULL',
    })

    // Hủy phiếu nhập thứ hai → số đã nhập giảm về 6.
    const c = await cmd('POST', `${PN}/${pn2.body.docId}/cancel`, { reason: 'nhập nhầm' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    d = (await T.api('GET', `${PO}/${o.id}`, H())).body
    expect(d).toMatchObject({ receivedQty: '6', receiveState: 'PARTIAL' })
    await assertInvariants(T.t.pool)

    // Kết thúc: không nhập thêm theo phiếu đặt này nữa, không sửa được.
    const done = await T.api('POST', `${PO}/${o.id}/complete`, H())
    expect(done.body.status).toBe('COMPLETED')
    const late = await receive([{ productId: B.id, qty: '1', unitPrice: '5000' }])
    expect(late.body.code).toBe('DOC_STATUS_INVALID')
    const edit = await T.api('PUT', `${PO}/${o.id}`, {
      ...H(),
      body: { lines: [{ productId: A.id, qty: '1', unitPrice: '1' }] },
    })
    expect(edit.body.code).toBe('DOC_STATUS_INVALID')
  })

  it('hủy phiếu đặt chưa nhập; kiểm tra dữ liệu; phân quyền; chi nhánh khác', async () => {
    const o = (
      await cmd('POST', PO, { action: 'confirm', lines: [{ productId: A.id, qty: '2', unitPrice: '10000' }] })
    ).body
    expect(o.status).toBe('CONFIRMED')
    const c = await T.api('POST', `${PO}/${o.id}/cancel`, { ...H(), body: { reason: 'NCC hết hàng' } })
    expect(c.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'NCC hết hàng' })
    const pn = await cmd('POST', PN, {
      action: 'draft',
      warehouseId: wh,
      purchaseOrderId: o.id,
      lines: [{ productId: A.id, qty: '1', unitPrice: '10000' }],
    })
    expect(pn.body.code).toBe('DOC_STATUS_INVALID')

    const bad = await cmd('POST', PO, {
      action: 'draft',
      lines: [{ productId: A.id, qty: '0', unitPrice: '1' }],
    })
    expect(bad.status).toBe(400)
    const none = await cmd('POST', PO, { action: 'draft', lines: [] })
    expect(none.status).toBe(400)

    // Thu ngân không có quyền nhập hàng → không xem / tạo được phiếu đặt hàng nhập.
    const cashier = await T.token('thungan')
    expect((await T.api('GET', PO, { token: cashier, branch: T.ids.b1 })).status).toBe(403)
    expect(
      (
        await T.api('POST', PO, {
          token: cashier,
          branch: T.ids.b1,
          body: { action: 'draft', lines: [{ productId: A.id, qty: '1' }] },
          headers: { 'idempotency-key': randomUUID() },
        })
      ).status,
    ).toBe(403)

    // Chi nhánh khác: danh sách không thấy, sửa bị chặn.
    expect((await T.api('GET', PO, H({ branch: T.ids.b2 }))).body.items).toHaveLength(0)
    const other = await T.api('POST', `${PO}/${o.id}/confirm`, H({ branch: T.ids.b2 }))
    expect(other.body.code).toBe('BRANCH_SCOPE_DENIED')
  })
})
