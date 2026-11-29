/**
 * Test sinh ngẫu nhiên (S04): chuỗi TEST_IN / TEST_OUT / hủy / sửa ngẫu nhiên → bất biến 1, 3 (và 4, 5, 7, 9) luôn xanh.
 */
import { randomUUID } from 'node:crypto'
import fc from 'fast-check'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { DomainError } from '@kiot/contracts'
import { assertInvariants } from '@kiot/test-kit'
import { line, setupWorld, type World } from './fixtures'
import { testIn, testOut } from './test-handlers'

let w: World
beforeAll(async () => {
  w = await setupWorld()
}, 180_000)
afterAll(async () => w?.t.drop())

type Op =
  | { t: 'IN'; p: number; wh: number; qty: number; price: number; offline: boolean }
  | { t: 'OUT'; p: number; wh: number; qty: number; cust: boolean; offline: boolean }
  | { t: 'CANCEL'; pick: number }
  | { t: 'REPLACE'; pick: number; qty: number }

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    t: fc.constant('IN' as const),
    p: fc.integer({ min: 0, max: 2 }),
    wh: fc.integer({ min: 0, max: 1 }),
    qty: fc.integer({ min: 1, max: 9 }),
    price: fc.integer({ min: 1, max: 99_999 }),
    offline: fc.boolean(),
  }),
  fc.record({
    t: fc.constant('OUT' as const),
    p: fc.integer({ min: 0, max: 2 }),
    wh: fc.integer({ min: 0, max: 1 }),
    qty: fc.integer({ min: 1, max: 7 }),
    cust: fc.boolean(),
    offline: fc.boolean(),
  }),
  fc.record({ t: fc.constant('CANCEL' as const), pick: fc.nat() }),
  fc.record({ t: fc.constant('REPLACE' as const), pick: fc.nat(), qty: fc.integer({ min: 1, max: 5 }) }),
)

const ALLOWED = new Set(['STOCK_INSUFFICIENT', 'DOC_STATUS_INVALID', 'SUPPLIER_RETURN_EXCEEDS_STOCK'])

it('chuỗi chứng từ ngẫu nhiên giữ bất biến', async () => {
  let run = 0
  await fc.assert(
    fc.asyncProperty(fc.array(opArb, { minLength: 3, maxLength: 12 }), async (ops) => {
      run++
      // Mỗi lượt dùng 3 hàng riêng → các lượt không ảnh hưởng nhau (bất biến vẫn kiểm toàn CSDL).
      const ps = w.products.slice(((run - 1) * 3) % 18, (((run - 1) * 3) % 18) + 3)
      const whs = [w.k1, w.k2]
      const posted: { type: 'TEST_IN' | 'TEST_OUT'; id: string; p: string; wh: string }[] = []
      for (const op of ops) {
        try {
          if (op.t === 'IN') {
            const p = ps[op.p]!
            const r = await w.engine.post(
              testIn,
              {
                branchId: w.b1,
                warehouseId: whs[op.wh]!,
                lines: [
                  { lineId: line(), productId: p, qty: String(op.qty), value: String(op.qty * op.price) },
                ],
              },
              op.offline ? w.meta({ source: 'offline' }) : w.meta(),
            )
            posted.push({ type: 'TEST_IN', id: r.docId, p, wh: whs[op.wh]! })
          } else if (op.t === 'OUT') {
            const p = ps[op.p]!
            const r = await w.engine.post(
              testOut,
              {
                branchId: w.b1,
                warehouseId: whs[op.wh]!,
                customerId: op.cust ? w.customer1 : null,
                lines: [{ lineId: line(), productId: p, qty: String(op.qty), amount: String(op.qty * 1000) }],
                payments: op.cust ? [] : [{ fundId: w.cash1, amount: String(op.qty * 1000) }],
              },
              op.offline ? w.meta({ source: 'offline' }) : w.meta(),
            )
            posted.push({ type: 'TEST_OUT', id: r.docId, p, wh: whs[op.wh]! })
          } else if (posted.length) {
            const d = posted[op.pick % posted.length]!
            if (op.t === 'CANCEL')
              await w.engine.cancel(d.type, d.id, {
                clientUuid: randomUUID(),
                actorId: w.admin,
                reason: 'ngẫu nhiên',
                cancelLinkedVouchers: true,
              })
            else if (d.type === 'TEST_OUT') {
              const r = await w.engine.replace(
                testOut,
                d.id,
                {
                  branchId: w.b1,
                  warehouseId: d.wh,
                  customerId: w.customer1,
                  lines: [{ lineId: line(), productId: d.p, qty: String(op.qty), amount: '1000' }],
                  payments: [],
                },
                w.meta(),
              )
              posted.push({ ...d, id: r.docId })
            } else
              await w.engine.replace(
                testIn,
                d.id,
                {
                  branchId: w.b1,
                  warehouseId: d.wh,
                  lines: [
                    { lineId: line(), productId: d.p, qty: String(op.qty), value: String(op.qty * 777) },
                  ],
                },
                w.meta(),
              )
          }
        } catch (e) {
          if (!(e instanceof DomainError) || !ALLOWED.has(e.code)) throw e
        }
      }
      await assertInvariants(w.t.pool)
      expect(true).toBe(true)
    }),
    { numRuns: 25 },
  )
}, 240_000)
