/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H14 (CR-032, KV-070): thiết lập "Cho phép giao dịch khi hết tồn kho" — tắt (mặc định, QĐ-03): online chặn vượt tồn;
 * bật: bán / hủy phiếu nhập / đổi thời gian vẫn làm được khi tồn không đủ (tồn âm, có cảnh báo), tự bù khi nhập.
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
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, key = randomUUID()) =>
  T.api(method, path, { ...H(), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const allow = async (value: boolean) =>
  ok(
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'allow_negative_stock', value }],
    }),
    200,
  )

let pSeq = 0
const product = async () =>
  ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: { name: `Hàng H14 ${++pSeq}`, categoryId: catId, unitName: 'Cái', basePrice: '10000' },
    }),
  ).id as string
const receive = async (productId: string, qty: string) =>
  ok(
    await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId, qty, unitPrice: '6000' }],
    }),
  )
const sell = (productId: string, qty: string) =>
  cmd('POST', '/api/v1/sales/invoices', {
    lines: [{ productId, qty, unitPrice: '10000' }],
    payments: [{ method: 'CASH', amount: String(BigInt(qty) * 10000n) }],
  })
const onHand = async (productId: string) =>
  (
    await StockQuery.branchCost(T.t.pool, { branchId: T.ids.b1, productIds: [productId] })
  )[0]?.onHand.toString() ?? '0'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H14' } })).id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC H14' } })).id
}, 180_000)
afterAll(async () => T?.close())

describe('H14 — cho phép giao dịch khi hết tồn kho', () => {
  it('mặc định tắt: bán vượt tồn bị chặn; bật: bán được, tồn âm + cảnh báo; nhập lại bù tồn', async () => {
    const s = await T.api('GET', '/api/v1/platform/settings?scope=SYSTEM', H())
    expect(s.body.items.find((x: any) => x.key === 'allow_negative_stock')?.value).toBe(false)
    const p = await product()
    await receive(p, '2')
    const r1 = await sell(p, '3')
    expect(r1.status).toBe(422)
    expect(r1.body.code).toBe('STOCK_INSUFFICIENT')
    expect(await onHand(p)).toBe('2')

    await allow(true)
    try {
      const r2 = ok(await sell(p, '3'))
      expect(r2.warnings.map((w: any) => w.code)).toContain('NEGATIVE_STOCK')
      expect(await onHand(p)).toBe('-1')
      await receive(p, '5')
      expect(await onHand(p)).toBe('4')
      await check()
    } finally {
      await allow(false)
    }
  })

  it('hủy phiếu nhập khi hàng đã bán: tắt → chặn, bật → hủy được (tồn âm)', async () => {
    const p = await product()
    const pn = await receive(p, '3')
    ok(await sell(p, '2'))
    const c1 = await cmd('POST', `/api/v1/purchasing/purchase-receipts/${pn.docId}/cancel`, { reason: 'Thử' })
    expect(c1.body.code, JSON.stringify(c1.body)).toBe('STOCK_INSUFFICIENT')
    await allow(true)
    try {
      ok(
        await cmd('POST', `/api/v1/purchasing/purchase-receipts/${pn.docId}/cancel`, { reason: 'Thử' }),
        200,
      )
      expect(await onHand(p)).toBe('-2')
      await check()
    } finally {
      await allow(false)
    }
  })

  it('đổi thời gian làm âm tồn: tắt → chặn (câu lỗi ghi tên hàng), bật → cho đổi', async () => {
    const p = await product()
    const pn = await receive(p, '5')
    const inv = ok(await sell(p, '3'))
    const pnAt = (await q(`SELECT txn_time FROM posted_documents WHERE doc_id = $1`, [pn.docId]))[0]
      .txn_time as Date
    const body = { docType: 'HD', docId: inv.docId, newTime: new Date(pnAt.getTime() - 60_000).toISOString() }
    const r1 = await cmd('POST', '/api/v1/platform/txn-time/change', body)
    expect(r1.status).toBe(422)
    expect(r1.body.code).toBe('TIME_CHANGE_NEGATIVE_STOCK')
    expect(r1.body.message).toContain(`Hàng H14 ${pSeq}`)
    await allow(true)
    try {
      ok(await cmd('POST', '/api/v1/platform/txn-time/change', body), 200)
      expect(await onHand(p)).toBe('2')
      await check()
    } finally {
      await allow(false)
    }
  })
})

describe('H14 — nợ từ ngày (CR-033, KV-048)', () => {
  it('phiếu điều chỉnh nợ mang ngày nợ gốc: ngày phiếu giữ nguyên, số ngày nợ tính từ ngày gốc', async () => {
    const c = ok(
      await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách nợ cũ H14' } }),
    ).id as string
    const r = ok(
      await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
        partnerType: 'CUSTOMER',
        partnerId: c,
        newDebt: '500000',
        debtSince: '2023-01-15',
      }),
    )
    const doc = (await q(`SELECT txn_time, debt_since::text FROM debt_adjustments WHERE id = $1`, [r.docId]))[0]
    expect(doc.debt_since).toBe('2023-01-15')
    expect(Date.now() - (doc.txn_time as Date).getTime()).toBeLessThan(3600_000) // ngày phiếu = hôm nay
    const d = ok(await T.api('GET', `/api/v1/partners/customers/${c}`, H()), 200)
    expect(d.oldestOpenDebtAt.slice(0, 10)).toBe('2023-01-14') // 00:00 giờ VN = 17:00 UTC hôm trước
    // Ngày tương lai bị chặn.
    const bad = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'CUSTOMER',
      partnerId: c,
      newDebt: '600000',
      debtSince: '2999-01-01',
    })
    expect(bad.status).toBe(400)
    await check()
  })
})
