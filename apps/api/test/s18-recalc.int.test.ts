/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S18 — đổi thời gian giao dịch (QĐ-02) + tính lại giá vốn: xem trước, đổi, chặn (âm kho, khóa sổ, chuỗi chạm kỳ khóa),
 * lan truyền qua phiếu chuyển sang chi nhánh nhận, hóa đơn offline muộn với chi nhánh nhận đã khóa sổ → gắn cờ,
 * đường chạy nền (> ngưỡng) + cờ "đang tính lại" trên báo cáo, kiểm bất biến chạy tay.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CostRecalcWorker, type PostingEngine, StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, invoiceAt, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let w11: string
let w21: string
let sup: string
let catId: string
let cashFund: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const B = (): Call => ({ token: admin, branch: T.ids.b2 })
const cmd = (method: string, path: string, body: unknown, c: Call = A(), key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const TT = '/api/v1/platform/txn-time'
const TR = '/api/v1/inventory/transfers'
const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
const today = day(new Date())
const yesterdayAt = new Date(Date.now() - 26 * 3600_000)
const yesterday = day(yesterdayAt)

let pSeq = 0
const product = async (price = '50000') =>
  ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name: `Hàng S18 ${++pSeq}`, categoryId: catId, unitName: 'Cái', basePrice: price },
    }),
  ).id as string
const receive = async (productId: string, qty: string, unitPrice: string, c: Call = A(), wh = w11) =>
  ok(
    await cmd(
      'POST',
      '/api/v1/purchasing/purchase-receipts',
      {
        action: 'complete',
        warehouseId: wh,
        supplierId: c.branch === T.ids.b1 ? sup : null,
        lines: [{ productId, qty, unitPrice }],
      },
      c,
    ),
  )
const sell = async (productId: string, qty: string, price = '50000') =>
  ok(
    await cmd('POST', '/api/v1/sales/invoices', {
      lines: [{ productId, qty, unitPrice: price }],
      payments: [{ method: 'CASH', amount: String(BigInt(qty) * BigInt(price)) }],
    }),
  )
const timeOf = async (docId: string) =>
  (await q(`SELECT txn_time FROM posted_documents WHERE doc_id = $1`, [docId]))[0].txn_time as Date
const at = (d: Date, ms: number) => new Date(d.getTime() + ms).toISOString()
const avgCost = async (branchId: string, productId: string) =>
  (await StockQuery.branchCost(T.t.pool, { branchId, productIds: [productId] }))[0]?.avgCost.toString() ?? '0'
const outValue = async (docId: string) =>
  (await q(`SELECT SUM(-value_change)::text AS v FROM stock_movements WHERE doc_id = $1`, [docId]))[0]
    .v as string
const body = (docType: string, docId: string, newTime: string, reason?: string) => ({
  docType,
  docId,
  newTime,
  ...(reason ? { reason } : {}),
})

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm S18' } })).id
  const wh = await q(`SELECT id, branch_id FROM warehouses WHERE is_default ORDER BY code`)
  w11 = wh.find((w) => w.branch_id === T.ids.b1).id
  w21 = wh.find((w) => w.branch_id === T.ids.b2).id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC S18' } })).id
  cashFund = ok(await T.api('GET', '/api/v1/cashbook/funds', A()), 200).items.find(
    (f: any) => f.type === 'CASH',
  ).id
}, 180_000)
afterAll(async () => T?.close())

describe('S18 — đổi thời gian giao dịch', () => {
  it('xem trước → đổi hóa đơn sang hôm qua: số liệu dời ngày, nhật ký có trước/sau, gửi lại cùng khóa → kết quả cũ', async () => {
    const p = await product()
    const pn = await receive(p, '10', '20000')
    ok(await cmd('POST', `${TT}/change`, body('PN', pn.docId, at(yesterdayAt, -3600_000))), 200)
    const inv = await sell(p, '2')
    const newTime = yesterdayAt.toISOString()
    const pv = ok(await T.api('POST', `${TT}/preview`, { ...A(), body: body('HD', inv.docId, newTime) }), 200)
    expect(pv).toMatchObject({ docType: 'HD', docId: inv.docId, background: false, propagatedBranches: [] })
    expect(pv.rows).toBeGreaterThanOrEqual(1)
    // Xem trước không ghi gì.
    expect((await timeOf(inv.docId)).toISOString()).not.toBe(newTime)

    const before = ok(
      await T.api('GET', `/api/v1/reports/end-of-day?date=${yesterday}&view=summary`, A()),
      200,
    ).sales
    const key = randomUUID()
    const r = ok(
      await cmd('POST', `${TT}/change`, body('HD', inv.docId, newTime, 'Bán hôm qua quên nhập'), A(), key),
      200,
    )
    expect(r.newTime).toBe(newTime)
    expect((await timeOf(inv.docId)).toISOString()).toBe(newTime)
    expect(
      (await q(`SELECT txn_time FROM invoices WHERE id = $1`, [inv.docId]))[0].txn_time.toISOString(),
    ).toBe(newTime)
    const after = ok(
      await T.api('GET', `/api/v1/reports/end-of-day?date=${yesterday}&view=summary`, A()),
      200,
    ).sales
    expect(BigInt(after.revenue.split('.')[0]) - BigInt(before.revenue.split('.')[0])).toBe(100000n)
    expect(BigInt(after.invoiceCount) - BigInt(before.invoiceCount)).toBe(1n)
    // Nhật ký: TIME_CHANGE có giờ cũ / mới.
    const log = await q(
      `SELECT before, after FROM audit_logs WHERE action = 'TIME_CHANGE' AND entity_id = $1`,
      [inv.docId],
    )
    expect(log).toHaveLength(1)
    expect(log[0].after.txnTime).toBe(newTime)
    expect(log[0].before.txnTime).toBeTruthy()
    // Gửi lại cùng khóa → kết quả cũ, không ghi thêm nhật ký.
    const again = ok(
      await cmd('POST', `${TT}/change`, body('HD', inv.docId, newTime, 'Bán hôm qua quên nhập'), A(), key),
      200,
    )
    expect(again).toEqual(r)
    expect(
      await q(`SELECT 1 FROM audit_logs WHERE action = 'TIME_CHANGE' AND entity_id = $1`, [inv.docId]),
    ).toHaveLength(1)
    await check()
  })

  it('chặn: làm âm tồn ở thời điểm nào đó, giờ tương lai, kỳ đã khóa, người không phải Chủ cửa hàng', async () => {
    const p = await product()
    const pn = await receive(p, '5', '10000')
    const inv = await sell(p, '3')
    const pnAt = await timeOf(pn.docId)
    // Hóa đơn dời về trước phiếu nhập → lúc đó chưa có hàng.
    const r1 = await cmd('POST', `${TT}/change`, body('HD', inv.docId, at(pnAt, -60_000)))
    expect(r1.status).toBe(422)
    expect(r1.body.code).toBe('TIME_CHANGE_NEGATIVE_STOCK')
    // Phiếu nhập dời ra sau hóa đơn → cũng âm.
    const r2 = await cmd('POST', `${TT}/change`, body('PN', pn.docId, new Date().toISOString()))
    expect(r2.body.code).toBe('TIME_CHANGE_NEGATIVE_STOCK')
    const r3 = await cmd(
      'POST',
      `${TT}/change`,
      body('HD', inv.docId, new Date(Date.now() + 3600_000).toISOString()),
    )
    expect(r3.status).toBe(400)
    await q(`UPDATE branches SET lock_date = $2::date - 2 WHERE id = $1`, [T.ids.b1, today])
    try {
      const r4 = await cmd(
        'POST',
        `${TT}/change`,
        body('PN', pn.docId, new Date(Date.now() - 4 * 86400_000).toISOString()),
      )
      expect(r4.body.code).toBe('PERIOD_LOCKED')
    } finally {
      await q(`UPDATE branches SET lock_date = NULL WHERE id = $1`, [T.ids.b1])
    }
    const r5 = await cmd('POST', `${TT}/change`, body('HD', inv.docId, yesterdayAt.toISOString()), {
      token: manager,
      branch: T.ids.b1,
    })
    expect(r5.status).toBe(403)
    // Chuyển hàng / kiểm kho không đổi giờ được (chủ dự án chốt).
    const r6 = await cmd('POST', `${TT}/change`, body('CH', inv.docId, yesterdayAt.toISOString()))
    expect(r6.status).toBe(400)
    await check()
  })

  it('lan truyền qua chuyển hàng: dời phiếu nhập về trước phiếu chuyển → giá chuyển đổi → giá vốn chi nhánh nhận đổi', async () => {
    const p = await product()
    const pn1 = await receive(p, '10', '10000')
    const t1 = ok(
      await cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: p, qty: '4' }],
      }),
    )
    ok(await cmd('POST', `${TR}/${t1.docId}/receive`, {}, B()), 200)
    expect(await avgCost(T.ids.b2, p)).toBe('10000')
    const pn2 = await receive(p, '10', '40000')
    // CN1 lúc chuyển: 20 cái, 500.000 → bình quân 25.000 → gửi 4 = 100.000 → CN2 bình quân 25.000.
    const newTime = at(await timeOf(pn1.docId), 1)
    const pv = ok(await T.api('POST', `${TT}/preview`, { ...A(), body: body('PN', pn2.docId, newTime) }), 200)
    expect(pv.propagatedBranches).toEqual([T.ids.b2])
    const r = ok(await cmd('POST', `${TT}/change`, body('PN', pn2.docId, newTime)), 200)
    expect(r.background).toBe(false)
    expect(r.changedDocs.map((d: any) => d.docType).sort()).toContain('CH')
    expect(await outValue(t1.docId)).toBe('0.0000') // gửi −100.000, nhận +100.000 cùng doc_id
    expect(
      (
        await q(
          `SELECT value_change::text AS v FROM stock_movements WHERE doc_id = $1 AND doc_type = 'CHN'`,
          [t1.docId],
        )
      )[0].v,
    ).toBe('100000.0000')
    expect(await avgCost(T.ids.b2, p)).toBe('25000')
    expect(await avgCost(T.ids.b1, p)).toBe('25000')
    await check()
  })

  it('chi nhánh nhận đã khóa sổ: đổi giờ bị chặn (RECALC_CHAIN_LOCKED); hóa đơn offline muộn vẫn nhận, phiếu chuyển gắn cờ giá lệch', async () => {
    const p = await product()
    const pn1 = await receive(p, '10', '10000')
    await receive(p, '10', '40000')
    const pn2Id = (
      await q(`SELECT doc_id FROM posted_documents WHERE doc_type = 'PN' ORDER BY txn_time DESC LIMIT 1`)
    )[0].doc_id as string
    // CN1 lúc chuyển: 20 cái, 500.000 → gửi 4 = 100.000 → CN2 bình quân 25.000.
    const t1 = ok(
      await cmd('POST', TR, {
        action: 'send',
        fromWarehouseId: w11,
        toWarehouseId: w21,
        lines: [{ productId: p, qty: '4' }],
      }),
    )
    ok(await cmd('POST', `${TR}/${t1.docId}/receive`, {}, B()), 200)
    expect(await avgCost(T.ids.b2, p)).toBe('25000')
    await q(`UPDATE branches SET lock_date = $2::date WHERE id = $1`, [T.ids.b2, today])
    try {
      const r = await cmd('POST', `${TT}/change`, body('PN', pn2Id, at(await timeOf(pn1.docId), 1)))
      expect(r.status).toBe(422)
      expect(r.body.code).toBe('RECALC_CHAIN_LOCKED')
      // Hóa đơn offline bán hết 10 cái của phiếu nhập 1 (trước phiếu nhập 2) → lúc chuyển chỉ còn hàng giá 40.000 → giá chuyển
      // đổi thành 160.000; CN2 đã khóa sổ → không lan sang, phiếu chuyển gắn cờ "giá chuyển lệch do khóa sổ".
      await invoiceAt(T, {
        branchId: T.ids.b1,
        warehouseId: w11,
        productId: p,
        qty: '10',
        price: '50000',
        cashFund,
        at: new Date((await timeOf(pn1.docId)).getTime() + 1),
      })
      expect(
        (await q(`SELECT price_locked_mismatch FROM transfers WHERE id = $1`, [t1.docId]))[0]
          .price_locked_mismatch,
      ).toBe(true)
      expect(
        (
          await q(
            `SELECT (-value_change)::text AS v FROM stock_movements WHERE doc_id = $1 AND doc_type = 'CH'`,
            [t1.docId],
          )
        )[0].v,
      ).toBe('160000.0000')
      expect(await avgCost(T.ids.b2, p)).toBe('25000')
    } finally {
      await q(`UPDATE branches SET lock_date = NULL WHERE id = $1`, [T.ids.b2])
    }
    await check()
  })
})

describe('S18 — tính lại chạy nền (> ngưỡng)', () => {
  it('đổi giờ cần chạy lại nhiều dòng → xếp hàng đợi, báo cáo "đang tính lại"; worker chạy xong → khớp', async () => {
    const engine = T.app.get<PostingEngine>((await import('../src/modules/platform')).POSTING_ENGINE)
    const limit = engine.recalcInlineLimit
    Object.assign(engine, { recalcInlineLimit: 2 })
    try {
      const p = await product()
      const pn1 = await receive(p, '10', '1000')
      const s1 = await sell(p, '2')
      const pn2 = await receive(p, '10', '3000')
      const s2 = await sell(p, '2')
      const s3 = await sell(p, '2')
      expect(await outValue(s1.docId)).toBe('2000.0000')
      const r = ok(
        await cmd('POST', `${TT}/change`, body('PN', pn2.docId, at(await timeOf(pn1.docId), 1))),
        200,
      )
      expect(r.background).toBe(true)
      const dash = ok(await T.api('GET', '/api/v1/reports/dashboard', A()), 200)
      expect(dash.costRecalculating).toBe(true)
      await check() // cặp đang chờ được bỏ qua ở bất biến 9 / 9b
      expect(await new CostRecalcWorker({ pool: T.t.pool, batch: 2 }).drain()).toBe(1)
      // Sau khi tính lại: 20 cái giá 40.000 → bình quân 2.000 → mỗi hóa đơn 2 cái = 4.000.
      for (const s of [s1, s2, s3]) expect(await outValue(s.docId)).toBe('4000.0000')
      expect(ok(await T.api('GET', '/api/v1/reports/dashboard', A()), 200).costRecalculating).toBe(false)
      await check()
    } finally {
      Object.assign(engine, { recalcInlineLimit: limit })
    }
  })
})

describe('S18 — kiểm bất biến trên dữ liệu thật', () => {
  it('Chủ cửa hàng bấm chạy → lưu kết quả OK; người khác bị chặn', async () => {
    const st = ok(await T.api('POST', '/api/v1/admin/invariants/run', { ...A(), body: {} }), 202)
    expect(st.run.status).toBe('RUNNING')
    let last: any
    for (let i = 0; i < 100; i++) {
      last = ok(await T.api('GET', '/api/v1/admin/invariants/last-run', A()), 200).run
      if (last.status !== 'RUNNING') break
      await new Promise((r) => setTimeout(r, 100))
    }
    expect(last.error).toBeNull()
    expect(last).toMatchObject({
      id: st.run.id,
      trigger: 'MANUAL',
      status: 'OK',
      problemCount: 0,
      replaySample: 200,
    })
    const no = await T.api('GET', '/api/v1/admin/invariants/last-run', { token: manager, branch: T.ids.b1 })
    expect(no.status).toBe(403)
  })
})
