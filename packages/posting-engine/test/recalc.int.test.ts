/**
 * S18 — bộ tính lại giá vốn: chứng từ chen vào quá khứ (hóa đơn offline muộn) → chạy lại mọi dòng sau đó.
 * Kiểm bằng bất biến 9 (chạy lại từ đầu khớp từng số lẻ), 9b (bước dẫn xuất + chỉ số giá vốn), 7 (tổng hợp ngày).
 */
import { randomUUID } from 'node:crypto'
import fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DomainError } from '@kiot/contracts'
import { assertInvariants } from '@kiot/test-kit'
import { CostRecalcWorker, MemoryAudit, PostingEngine, testCodes } from '../src'
import { line, scalar, setupWorld, type World } from './fixtures'
import { testIn, testOut, testPay } from './test-handlers'

let w: World
/** Bộ ghi sổ thứ 2: ngưỡng tính ngay = 3 dòng → buộc đi đường chạy nền. */
let bg: PostingEngine
beforeAll(async () => {
  w = await setupWorld()
  bg = new PostingEngine({
    pool: w.t.pool,
    providers: { codes: testCodes, audit: new MemoryAudit() },
    recalcInlineLimit: 3,
  })
  bg.register(testIn).register(testOut).register(testPay)
}, 180_000)
afterAll(async () => w?.t.drop())

const HOUR = 3600_000
const ago = (h: number) => new Date(Date.now() - h * HOUR)
const inDoc = (p: string, qty: number, price: number, wh = w.k1) => ({
  branchId: w.b1,
  warehouseId: wh,
  lines: [{ lineId: line(), productId: p, qty: String(qty), value: String(qty * price) }],
})
const outDoc = (p: string, qty: number, wh = w.k1) => ({
  branchId: w.b1,
  warehouseId: wh,
  customerId: null,
  lines: [{ lineId: line(), productId: p, qty: String(qty), amount: String(qty * 1000) }],
  payments: [{ fundId: w.cash1, amount: String(qty * 1000) }],
})
const queued = () => scalar(w, `SELECT count(*) FROM cost_recalc_queue`)

describe('tính ngay (≤ ngưỡng)', () => {
  it('ví dụ tay: nhập 10×100, bán 4, nhập 10×160 → hóa đơn offline chen giữa → giá vốn sau đó đổi', async () => {
    const p = w.products[0]!
    await w.engine.post(testIn, inDoc(p, 10, 100), w.meta({ source: 'offline', txnTime: ago(10) }))
    const s1 = await w.engine.post(testOut, outDoc(p, 4), w.meta({ source: 'offline', txnTime: ago(8) }))
    await w.engine.post(testIn, inDoc(p, 10, 160), w.meta({ source: 'offline', txnTime: ago(6) }))
    const s2 = await w.engine.post(testOut, outDoc(p, 8), w.meta())
    // Trước: 6×100 + 10×160 = 2.200 / 16 → 137,5 → bán 8 = 1.100.
    expect(await scalar(w, `SELECT -value_change FROM stock_movements WHERE doc_id = $1`, [s2.docId])).toBe(
      '1100.0000',
    )
    // Hóa đơn offline đến muộn: bán 6 lúc −7h (giữa s1 và lần nhập 2) → hết hàng giá 100; lần nhập 2 → giá 160.
    const late = await w.engine.post(testOut, outDoc(p, 6), w.meta({ source: 'offline', txnTime: ago(7) }))
    expect(await scalar(w, `SELECT -value_change FROM stock_movements WHERE doc_id = $1`, [late.docId])).toBe(
      '600.0000',
    )
    expect(await scalar(w, `SELECT -value_change FROM stock_movements WHERE doc_id = $1`, [s2.docId])).toBe(
      '1280.0000',
    )
    // Chỉ số giá vốn của hóa đơn s2 theo ngày cũng được sửa; không có yêu cầu chạy nền.
    expect(
      await scalar(
        w,
        `SELECT SUM(amount) FROM posted_doc_metrics WHERE doc_id = $1 AND metric = 'cogs' AND target = 'PRODUCT'`,
        [s2.docId],
      ),
    ).toBe('1280.0000')
    expect(await queued()).toBe('0')
    expect(s1.docId).toBeTruthy()
    await assertInvariants(w.t.pool)
  })

  it('hủy hóa đơn lúc kho âm (giá nhập đã đổi) rồi tính lại → giá vốn phần hủy vẫn = − giá vốn gốc; chênh vào điều chỉnh', async () => {
    const p = w.products[18]!
    await w.engine.post(testIn, inDoc(p, 2, 1000), w.meta())
    const big = await w.engine.post(testOut, outDoc(p, 5), w.meta({ source: 'offline', txnTime: new Date() }))
    await w.engine.post(testOut, outDoc(p, 1), w.meta({ source: 'offline', txnTime: new Date() }))
    await w.engine.post(testIn, inDoc(p, 1, 9000), w.meta()) // kho vẫn âm 3, giá nhập mới 9.000
    await w.engine.cancel('TEST_OUT', big.docId, {
      clientUuid: randomUUID(),
      actorId: w.admin,
      reason: 'kho âm',
      cancelLinkedVouchers: true,
    })
    const cogs = () =>
      scalar(
        w,
        `SELECT SUM(amount) FROM posted_doc_metrics WHERE doc_id = $1 AND metric = 'cogs' AND target = 'PRODUCT'`,
        [big.docId],
      )
    expect(await cogs()).toBe('0.0000')
    // Phiếu nhập offline chen vào đầu → chạy lại cả chuỗi; phần hủy vẫn đảo đúng giá vốn gốc.
    await w.engine.post(testIn, inDoc(p, 1, 1000), w.meta({ source: 'offline', txnTime: ago(1) }))
    expect(await cogs()).toBe('0.0000')
    await assertInvariants(w.t.pool)
  })

  type Op =
    | { t: 'IN'; p: number; wh: number; qty: number; price: number; back: number }
    | { t: 'OUT'; p: number; wh: number; qty: number; back: number }
    | { t: 'CANCEL'; pick: number }

  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({
      t: fc.constant('IN' as const),
      p: fc.integer({ min: 0, max: 1 }),
      wh: fc.integer({ min: 0, max: 1 }),
      qty: fc.integer({ min: 1, max: 9 }),
      price: fc.integer({ min: 1, max: 99_999 }),
      back: fc.integer({ min: 0, max: 96 }),
    }),
    fc.record({
      t: fc.constant('OUT' as const),
      p: fc.integer({ min: 0, max: 1 }),
      wh: fc.integer({ min: 0, max: 1 }),
      qty: fc.integer({ min: 1, max: 7 }),
      back: fc.integer({ min: 0, max: 96 }),
    }),
    fc.record({ t: fc.constant('CANCEL' as const), pick: fc.nat() }),
  )

  it('ngẫu nhiên: chứng từ chen vào quá khứ (giờ ngẫu nhiên, 2 kho) → khớp chạy lại từ đầu', async () => {
    let run = 0
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 4, maxLength: 14 }), async (ops) => {
        run++
        const ps = [w.products[2 + ((run * 2) % 12)]!, w.products[3 + ((run * 2) % 12)]!]
        const whs = [w.k1, w.k2]
        const posted: { type: string; id: string }[] = []
        for (const op of ops) {
          // back = 0 → ghi bình thường (giờ hiện tại); > 0 → hóa đơn/phiếu offline đến muộn.
          const meta = (back: number) =>
            back ? w.meta({ source: 'offline', txnTime: ago(back + Math.random()) }) : w.meta()
          try {
            if (op.t === 'IN') {
              const r = await w.engine.post(
                testIn,
                inDoc(ps[op.p]!, op.qty, op.price, whs[op.wh]),
                meta(op.back),
              )
              posted.push({ type: 'TEST_IN', id: r.docId })
            } else if (op.t === 'OUT') {
              const r = await w.engine.post(testOut, outDoc(ps[op.p]!, op.qty, whs[op.wh]), meta(op.back))
              posted.push({ type: 'TEST_OUT', id: r.docId })
            } else if (posted.length) {
              const d = posted[op.pick % posted.length]!
              await w.engine.cancel(d.type, d.id, {
                clientUuid: randomUUID(),
                actorId: w.admin,
                reason: 'ngẫu nhiên',
                cancelLinkedVouchers: true,
              })
            }
          } catch (e) {
            if (!(e instanceof DomainError) || !['STOCK_INSUFFICIENT', 'DOC_STATUS_INVALID'].includes(e.code))
              throw e
          }
        }
        expect(await queued()).toBe('0')
        await assertInvariants(w.t.pool)
      }),
      { numRuns: 20 },
    )
  }, 240_000)
})

describe('chạy nền (> ngưỡng)', () => {
  /** 8 dòng sổ bình thường → chứng từ chen trước tất cả phải chạy lại > 3 dòng. */
  async function history(p: string) {
    await w.engine.post(testIn, inDoc(p, 20, 1000), w.meta({ source: 'offline', txnTime: ago(30) }))
    for (let i = 0; i < 4; i++) {
      await w.engine.post(testIn, inDoc(p, 5, 1000 + i * 300), w.meta())
      await w.engine.post(testOut, outDoc(p, 3), w.meta())
    }
  }

  it('xếp hàng đợi, cờ "đang tính lại"; worker chạy nhiều lượt → khớp; bất biến bỏ qua cặp đang chờ', async () => {
    const p = w.products[16]!
    await history(p)
    await bg.post(testIn, inDoc(p, 4, 9000), w.meta({ source: 'offline', txnTime: ago(29) }))
    expect(
      await scalar(w, `SELECT count(*) FROM cost_recalc_queue WHERE product_id = $1 AND claimed_at IS NULL`, [
        p,
      ]),
    ).toBe('1')
    expect(
      await scalar(w, `SELECT is_recalculating FROM branch_costs WHERE product_id = $1 AND branch_id = $2`, [
        p,
        w.b1,
      ]),
    ).toBe('true')
    // Trong lúc chờ: vẫn bán được; bất biến 9 / 9b bỏ qua cặp đang chờ (không báo sai).
    await w.engine.post(testOut, outDoc(p, 1), w.meta())
    await assertInvariants(w.t.pool)

    let batches = 0
    const worker = new CostRecalcWorker({ pool: w.t.pool, batch: 3, onBatch: async () => void batches++ })
    expect(await worker.drain()).toBe(1)
    expect(batches).toBeGreaterThanOrEqual(2)
    expect(await queued()).toBe('0')
    expect(
      await scalar(w, `SELECT is_recalculating FROM branch_costs WHERE product_id = $1 AND branch_id = $2`, [
        p,
        w.b1,
      ]),
    ).toBe('false')
    await assertInvariants(w.t.pool)
  })

  it('chứng từ khác chen vào sớm hơn trong lúc worker đang chạy → yêu cầu mới không bị mất', async () => {
    const p = w.products[17]!
    await history(p)
    await bg.post(testOut, outDoc(p, 2), w.meta({ source: 'offline', txnTime: ago(20) }))
    let injected = false
    const worker = new CostRecalcWorker({
      pool: w.t.pool,
      batch: 2,
      onBatch: async () => {
        if (injected) return
        injected = true
        // Giữa 2 lượt: hóa đơn offline khác, sớm hơn mốc worker đang chạy.
        await bg.post(testOut, outDoc(p, 1), w.meta({ source: 'offline', txnTime: ago(25) }))
        expect(await scalar(w, `SELECT count(*) FROM cost_recalc_queue WHERE product_id = $1`, [p])).toBe('2')
      },
    })
    expect(await worker.drain()).toBe(2)
    expect(injected).toBe(true)
    expect(await queued()).toBe('0')
    await assertInvariants(w.t.pool)
  })

  it('S20: worker đang chạy dở 1 cặp, hóa đơn offline NHỎ (đủ điều kiện tính ngay) chen vào trước con trỏ worker → vẫn khớp', async () => {
    // Thử tải S20 tìm ra: hóa đơn chen vào giữa 2 lượt của worker được tính ngay, rồi worker chạy tiếp bằng con trỏ cũ
    // (chưa có dòng mới) → ghi đè sai các dòng sau + branch_costs, hàng đợi trống → lệch vĩnh viễn (bất biến 3, 7, 9).
    const p = w.products[18]!
    await history(p)
    await bg.post(testOut, outDoc(p, 2), w.meta({ source: 'offline', txnTime: ago(20) }))
    let injected = false
    const worker = new CostRecalcWorker({
      pool: w.t.pool,
      batch: 2,
      onBatch: async () => {
        if (injected) return
        injected = true
        // Bộ ghi sổ thường (ngưỡng 500) — sau lượt đầu, con trỏ worker đã qua mốc −19h.
        await w.engine.post(testOut, outDoc(p, 1), w.meta({ source: 'offline', txnTime: ago(19) }))
      },
    })
    await worker.drain()
    expect(injected).toBe(true)
    await worker.drain()
    expect(await queued()).toBe('0')
    await assertInvariants(w.t.pool)
  })

  it('2 worker cùng lúc: mỗi yêu cầu xử lý đúng 1 lần, kết quả khớp', async () => {
    const ps = [w.products[14]!, w.products[15]!]
    for (const p of ps) {
      await history(p)
      await bg.post(testOut, outDoc(p, 2), w.meta({ source: 'offline', txnTime: ago(28) }))
    }
    const a = new CostRecalcWorker({ pool: w.t.pool, batch: 2 })
    const b = new CostRecalcWorker({ pool: w.t.pool, batch: 2 })
    const [na, nb] = await Promise.all([a.drain(), b.drain()])
    expect(na + nb).toBe(2)
    expect(await queued()).toBe('0')
    await assertInvariants(w.t.pool)
  })
})
