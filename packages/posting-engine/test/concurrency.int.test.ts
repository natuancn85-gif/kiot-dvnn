/**
 * Đồng thời (hợp đồng mục 10 — mục 3): 20 giao dịch song song, cùng 5 hàng, 2 kho cùng chi nhánh
 * → không bán vượt tồn, không treo (không deadlock), tổng tồn đúng, bất biến xanh.
 */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { DomainError } from '@kiot/contracts'
import { D } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { StockQuery } from '../src'
import { line, setupWorld, type World } from './fixtures'
import { testIn, testOut } from './test-handlers'

let w: World
beforeAll(async () => {
  w = await setupWorld()
}, 180_000)
afterAll(async () => w?.t.drop())

/** Trộn ngẫu nhiên có hạt giống để test lặp lại được. */
function rng(seed: number) {
  let s = seed
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
}

it('20 giao dịch song song: không vượt tồn, không deadlock treo, tồn cuối = đầu − Σ đã bán', async () => {
  const ps = w.products.slice(0, 5)
  const whs = [w.k1, w.k2]
  for (const wh of whs)
    await w.engine.post(
      testIn,
      {
        branchId: w.b1,
        warehouseId: wh,
        lines: ps.map((p) => ({ lineId: line(), productId: p, qty: '10', value: '100000' })),
      },
      w.meta(),
    )

  const rand = rng(42)
  const jobs = Array.from({ length: 20 }, (_, i) => {
    const wh = whs[i % 2]!
    // Mỗi hóa đơn lấy 2–5 hàng theo thứ tự ngẫu nhiên (thứ tự dòng khác nhau giữa các giao dịch → dễ deadlock nếu khóa sai).
    const picked = [...ps].sort(() => rand() - 0.5).slice(0, 2 + Math.floor(rand() * 4))
    return {
      wh,
      lines: picked.map((p) => ({ lineId: line(), productId: p, qty: '3', amount: '50000' })),
    }
  })
  const started = Date.now()
  const results = await Promise.allSettled(
    jobs.map((j) =>
      w.engine.post(
        testOut,
        {
          branchId: w.b1,
          warehouseId: j.wh,
          customerId: null,
          lines: j.lines,
          payments: [{ fundId: w.cash1, amount: String(50000 * j.lines.length) }],
        },
        w.meta(),
      ),
    ),
  )
  expect(Date.now() - started).toBeLessThan(30_000)
  const errors = results
    .filter((r) => r.status === 'rejected')
    .map((r) => (r as PromiseRejectedResult).reason)
  for (const e of errors) {
    expect(e).toBeInstanceOf(DomainError)
    expect((e as DomainError).code).toBe('STOCK_INSUFFICIENT')
  }
  expect(errors.length).toBeGreaterThan(0) // 10 cái/kho, mỗi lần 3 → chắc chắn có lệnh bị chặn
  const sold = new Map<string, InstanceType<typeof D>>()
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') return
    for (const l of jobs[i]!.lines) {
      const k = `${jobs[i]!.wh}|${l.productId}`
      sold.set(k, (sold.get(k) ?? new D(0)).plus(l.qty))
    }
  })
  const rows = await StockQuery.onHand(w.t.pool, { productIds: ps, branchId: w.b1 })
  for (const r of rows) {
    expect(r.onHand.gte(0)).toBe(true)
    expect(r.onHand.toString()).toBe(
      new D(10).minus(sold.get(`${r.warehouseId}|${r.productId}`) ?? 0).toString(),
    )
  }
  await assertInvariants(w.t.pool)
}, 60_000)
