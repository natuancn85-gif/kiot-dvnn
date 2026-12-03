/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Vòng 5 (đối chiếu KiotViet — gói G5 / G7): sửa người bán / kênh bán / ghi chú ngay trên hóa đơn (không ghi sổ lại),
 * bộ lọc hóa đơn mới (kênh bán, người tạo, có trả hàng), cột mã trả hàng, dòng tổng + tổng số dòng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { D } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let A: any
let channel: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const INV = '/api/v1/sales/invoices'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm V5' } })).body
  A = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: 'Bánh V5', basePrice: '10000', unitName: 'Gói', categoryId: cat.id },
    })
  ).body
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC V5' } })).body
    .id
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [{ productId: A.id, qty: '20', unitPrice: '6000' }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  channel = (await T.api('POST', '/api/v1/sales/sale-channels', { ...H(), body: { name: 'Facebook V5' } }))
    .body.id
}, 180_000)
afterAll(async () => T?.close())

const sell = async (qty: string, extra: Record<string, unknown> = {}) => {
  const r = await cmd('POST', INV, {
    lines: [{ productId: A.id, qty }],
    payments: [{ method: 'CASH', amount: String(Number.parseInt(qty, 10) * 10000) }],
    ...extra,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body as { docId: string; code: string }
}

describe('Vòng 5 — hóa đơn giống KiotViet', () => {
  it('sửa người bán / kênh bán / ghi chú: không đổi tiền, sổ; chặn hóa đơn đã hủy, người bán khác chi nhánh', async () => {
    const inv = await sell('2')
    const before = (
      await q(`SELECT total::text, paid::text, txn_time FROM invoices WHERE id = $1`, [inv.docId])
    )[0]
    const r = await T.api('PUT', `${INV}/${inv.docId}/info`, {
      ...H(),
      body: { soldBy: T.ids.manager, saleChannelId: channel, note: '  Giao chiều  ' },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body).toMatchObject({
      soldBy: T.ids.manager,
      soldByName: 'Quản lý CN1',
      saleChannelId: channel,
      saleChannelName: 'Facebook V5',
      note: 'Giao chiều',
      code: inv.code,
      status: 'COMPLETED',
    })
    const after = (
      await q(`SELECT total::text, paid::text, txn_time FROM invoices WHERE id = $1`, [inv.docId])
    )[0]
    expect(after).toEqual(before)
    const log = await q(`SELECT 1 FROM audit_logs WHERE entity_id = $1 AND action = 'UPDATE'`, [inv.docId])
    expect(log.length).toBe(1)
    // Bỏ kênh bán, xóa ghi chú.
    const r2 = await T.api('PUT', `${INV}/${inv.docId}/info`, {
      ...H(),
      body: { saleChannelId: null, note: null },
    })
    expect(r2.body).toMatchObject({ saleChannelId: null, note: null, soldBy: T.ids.manager })
    // Thu ngân không có quyền sửa hóa đơn.
    const deny = await T.api('PUT', `${INV}/${inv.docId}/info`, {
      token: cashier,
      branch: T.ids.b1,
      body: { note: 'x' },
    })
    expect(deny.status).toBe(403)
    // Người bán không thuộc chi nhánh / không tồn tại.
    const bad = await T.api('PUT', `${INV}/${inv.docId}/info`, { ...H(), body: { soldBy: randomUUID() } })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    // Đã hủy → không sửa.
    expect((await cmd('POST', `${INV}/${inv.docId}/cancel`, { reason: 'thử' })).status).toBe(200)
    const gone = await T.api('PUT', `${INV}/${inv.docId}/info`, { ...H(), body: { note: 'x' } })
    expect(gone.body.code).toBe('DOC_STATUS_INVALID')
    await assertInvariants(T.t.pool)
  })

  it('lọc theo kênh bán / người tạo / có trả hàng; cột mã trả hàng; dòng tổng + tổng số', async () => {
    const a = await sell('1', { saleChannelId: channel })
    const b = await sell('3')
    const d = (await T.api('GET', `${INV}/${b.docId}`, H())).body
    const ret = await cmd('POST', '/api/v1/sales/returns', {
      invoiceId: b.docId,
      lines: [{ invoiceLineId: d.lines[0].id, qty: '1' }],
      refunds: [{ method: 'CASH', amount: '10000' }],
    })
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    await assertInvariants(T.t.pool)

    const byCh = (await T.api('GET', `${INV}?saleChannelId=${channel}&status=COMPLETED`, H())).body
    expect(byCh.items.map((x: any) => x.id)).toEqual([a.docId])
    expect(byCh.total).toBe(1)
    expect(byCh.sums).toMatchObject({ totalGoods: '10000', total: '10000', paid: '10000' })

    const withRet = (await T.api('GET', `${INV}?returned=yes`, H())).body
    expect(withRet.items.map((x: any) => x.id)).toContain(b.docId)
    expect(withRet.items.every((x: any) => x.returnCodes)).toBe(true)
    const row = withRet.items.find((x: any) => x.id === b.docId)
    expect(row.returnCodes).toBe(ret.body.code)
    const noRet = (await T.api('GET', `${INV}?returned=no`, H())).body
    expect(noRet.items.some((x: any) => x.id === b.docId)).toBe(false)

    const mine = (await T.api('GET', `${INV}?createdBy=${T.ids.admin}`, H())).body
    expect(mine.items.length).toBeGreaterThanOrEqual(2)
    const none = (await T.api('GET', `${INV}?createdBy=${T.ids.cashier}`, H())).body
    expect(none.items).toEqual([])
    expect(none.total).toBe(0)

    // Tổng chỉ cộng hóa đơn hoàn thành, tổng số đếm mọi dòng theo bộ lọc; trang sau không trả lại tổng.
    const all = (await T.api('GET', `${INV}?status=COMPLETED,CANCELLED&limit=1`, H())).body
    const n = (await q(`SELECT count(*)::int AS n FROM invoices WHERE branch_id = $1`, [T.ids.b1]))[0].n
    expect(all.total).toBe(n)
    const paid = (
      await q(
        `SELECT COALESCE(sum(paid), 0)::text AS v FROM invoices WHERE branch_id = $1 AND status = 'COMPLETED'`,
        [T.ids.b1],
      )
    )[0].v
    expect(new D(all.sums.paid).eq(paid)).toBe(true)
    const next = (
      await T.api(
        'GET',
        `${INV}?status=COMPLETED,CANCELLED&limit=1&cursor=${encodeURIComponent(all.nextCursor)}`,
        H(),
      )
    ).body
    expect(next.items.length).toBe(1)
    expect(next.total).toBeUndefined()

    // Chi tiết: kênh bán, phiếu trả.
    const det = (await T.api('GET', `${INV}/${b.docId}`, H())).body
    expect(det.returns).toEqual([{ id: ret.body.docId, code: ret.body.code, status: 'COMPLETED' }])
    expect(det.orderId).toBeNull()
  })
})
