/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S20 — test bổ sung cho tiêu chí còn thiếu trong bảng đối chiếu (docs/kiem-tra/S20-bang-doi-chieu.md):
 *  - S18 "trả NCC khi chạy lại sổ": trả NCC lúc đủ tồn, sau đó hóa đơn offline chen vào TRƯỚC phiếu trả → chạy lại sổ thấy
 *    tồn 5 trả 8 → phần âm mang giá vốn cuối, chênh vào cost_adjustment (12 §1.4; dựng theo công thức applyStockStep vì bản gốc
 *    tài liệu 12 chưa có trong repo).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { randomUUID } from 'node:crypto'
import { bootApp, invoiceAt, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let wh: string
let sup: string
let catId: string
let cashFund: string
const A = (): Call => ({ token: admin, branch: T.ids.b1 })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const cmd = (method: string, path: string, body: unknown) =>
  T.api(method, path, { ...A(), body, headers: { 'idempotency-key': randomUUID() } })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(
    await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm S20 bổ sung' } }),
  ).id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = ok(
    await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC S20 bổ sung' } }),
  ).id
  cashFund = (await q(`SELECT id FROM cash_funds WHERE branch_id = $1 AND type = 'CASH'`, [T.ids.b1]))[0].id
}, 180_000)
afterAll(async () => T?.close())

describe('S20 bổ sung — S18: trả NCC khi chạy lại sổ', () => {
  it('nhập 10 × 10.000 → trả NCC 8 hàng tặng (giá trả 0) → hóa đơn offline bán 5 chen vào trước phiếu trả → tồn 5 trả 8: giá trị −80.000, cost_adjustment +80.000', async () => {
    const p = ok(
      await T.api('POST', '/api/v1/catalog/products', {
        ...A(),
        body: {
          name: 'Bánh tặng S20',
          categoryId: catId,
          unitName: 'Cái',
          basePrice: '15000',
          barcode: '552099990001',
        },
      }),
    ).id
    const pn = ok(
      await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: wh,
        supplierId: sup,
        lines: [{ productId: p, qty: '10', unitPrice: '10000' }],
      }),
    )
    await new Promise((r) => setTimeout(r, 50))
    const tr = ok(
      await cmd('POST', '/api/v1/purchasing/purchase-returns', {
        supplierId: sup,
        warehouseId: wh,
        lines: [{ productId: p, qty: '8', returnPrice: '0' }],
      }),
    )
    const mv = (docId: string) =>
      q(
        `SELECT qty_change::text AS q, value_change::text AS v, cost_adjustment::text AS adj, txn_time
           FROM stock_movements WHERE doc_id = $1 AND product_id = $2 ORDER BY seq`,
        [docId, p],
      )
    // Lúc trả: tồn 10 > 8, giá trả 0 → không trừ giá trị, không chênh.
    expect(await mv(tr.docId)).toMatchObject([{ q: '-8.0000', v: '0.0000', adj: '0.0000' }])
    const t1 = (await mv(pn.docId))[0].txn_time as Date
    const t2 = (await mv(tr.docId))[0].txn_time as Date
    expect(t2.getTime() - t1.getTime()).toBeGreaterThan(2)

    // Hóa đơn offline bán 5 với giờ bán nằm giữa phiếu nhập và phiếu trả → bộ tính lại chạy lại phiếu trả.
    await invoiceAt(T, {
      branchId: T.ids.b1,
      warehouseId: wh,
      productId: p,
      qty: '5',
      price: '15000',
      cashFund,
      at: new Date((t1.getTime() + t2.getTime()) / 2),
    })
    // Chạy lại: tồn 5 (giá trị 50.000) trả 8 → value_change = −50.000 − 3 × 10.000 = −80.000;
    // cost_adjustment = −value_change − giá trị trả (0) = +80.000.
    expect(await mv(tr.docId)).toMatchObject([{ q: '-8.0000', v: '-80000.0000', adj: '80000.0000' }])
    const bal = (await StockQuery.onHand(T.t.pool, { warehouseId: wh, productIds: [p] }))[0]!
    expect(bal.onHand.toString()).toBe('-3')
    const c = (await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [p] }))[0]!
    expect(c.value.toString()).toBe('-30000')
    await assertInvariants(T.t.pool)
  })
})
