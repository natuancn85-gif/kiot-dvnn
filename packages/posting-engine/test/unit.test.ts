/** Test đơn vị (không CSDL): thứ tự khóa, phân bổ công nợ, dựng dòng sổ kho, handler giả. */
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { money, qty, toD, unitCost, value4 } from '@kiot/domain-core'
import {
  allocateOldestFirst,
  buildStockLines,
  checkStockAvailable,
  lockSequence,
  nextSuffixCode,
  orderLocks,
  stableStringify,
  type LockKeys,
} from '../src'
import { LockedSnapshot } from '../src/snapshot'
import { testOut } from './test-handlers'

const id = fc.constantFrom('a1', 'a2', 'b1', 'b2', 'c3', 'd4', 'e5', 'f6')

describe('thứ tự khóa (12 §3.1)', () => {
  it('mọi LockKeys ngẫu nhiên: tồn kho trước hết, rồi giá vốn, rồi lô, đối tác, quỹ; mỗi nhóm tăng dần, không trùng', () => {
    const keysArb = fc.record({
      stock: fc.array(fc.record({ branchId: id, warehouseId: id, productId: id }), { maxLength: 15 }),
      lots: fc.array(fc.record({ warehouseId: id, productId: id }), { maxLength: 5 }),
      partners: fc.array(fc.record({ type: fc.constantFrom('CUSTOMER' as const, 'SUPPLIER' as const), id }), {
        maxLength: 5,
      }),
      cashLimitFunds: fc.array(fc.record({ fundId: id, branchId: id }), { maxLength: 3 }),
    })
    fc.assert(
      fc.property(keysArb, (raw) => {
        // Kho thuộc đúng 1 chi nhánh (như CSDL).
        const keys: LockKeys = {
          ...raw,
          stock: raw.stock.map((s) => ({ ...s, branchId: 'B' + s.warehouseId[0] })),
        }
        const seq = lockSequence(orderLocks(keys))
        const groups = seq.map(([g]) => g)
        const order = ['stock', 'cost', 'lot', 'serial', 'partner', 'fund']
        // Nhóm không xen kẽ, đúng thứ tự.
        for (let i = 1; i < groups.length; i++)
          expect(order.indexOf(groups[i]!)).toBeGreaterThanOrEqual(order.indexOf(groups[i - 1]!))
        for (const g of order) {
          const ks = seq.filter(([x]) => x === g).map(([, k]) => k)
          expect(ks).toEqual([...ks].sort())
          expect(new Set(ks).size).toBe(ks.length)
        }
        // Giá vốn đúng tập (chi nhánh × hàng) của các khóa tồn.
        const costs = seq.filter(([g]) => g === 'cost').map(([, k]) => k)
        const expected = [...new Set(keys.stock.map((s) => `${s.branchId}|${s.productId}`))].sort()
        expect(costs).toEqual(expected)
      }),
      { numRuns: 1000 },
    )
  })
})

describe('phân bổ công nợ: cũ trước', () => {
  const at = (d: number) => new Date(Date.UTC(2026, 10, d))
  it('ví dụ: thu 120 cho 2 hóa đơn 100 và 50 → trả hết HĐ cũ, 20 cho HĐ sau', () => {
    const r = allocateOldestFirst(
      [
        { docType: 'HD', docId: '2', time: at(5), code: 'HD2', remaining: '50' },
        { docType: 'HD', docId: '1', time: at(1), code: 'HD1', remaining: '100' },
      ],
      [{ docType: 'PT', docId: 'p', time: at(9), code: 'PT1', remaining: '120' }],
    )
    expect(r.map((a) => [a.debitDocId, a.amount.toString()])).toEqual([
      ['1', '100'],
      ['2', '20'],
    ])
  })
  it('thuộc tính: Σ phân bổ = min(Σ nợ, Σ có); không phân bổ vượt từng khoản', () => {
    const item = fc.record({
      d: fc.integer({ min: 1, max: 28 }),
      amt: fc.integer({ min: 1, max: 1_000_000 }),
    })
    fc.assert(
      fc.property(fc.array(item, { maxLength: 8 }), fc.array(item, { maxLength: 8 }), (ds, cs) => {
        const debits = ds.map((x, i) => ({
          docType: 'HD',
          docId: `d${i}`,
          time: at(x.d),
          code: `HD${i}`,
          remaining: x.amt,
        }))
        const credits = cs.map((x, i) => ({
          docType: 'PT',
          docId: `c${i}`,
          time: at(x.d),
          code: `PT${i}`,
          remaining: x.amt,
        }))
        const r = allocateOldestFirst(debits, credits)
        const total = r.reduce((a, x) => a.plus(x.amount), toD(0))
        const sd = debits.reduce((a, x) => a.plus(x.remaining), toD(0))
        const sc = credits.reduce((a, x) => a.plus(x.remaining), toD(0))
        expect(total.eq(sd.lt(sc) ? sd : sc)).toBe(true)
        for (const d of debits) {
          const used = r.filter((x) => x.debitDocId === d.docId).reduce((a, x) => a.plus(x.amount), toD(0))
          expect(used.lte(d.remaining)).toBe(true)
        }
        // Khoản nợ cũ hơn được trả đủ trước khoản mới hơn.
        const sorted = [...debits].sort(
          (a, b) => a.time.getTime() - b.time.getTime() || (a.code < b.code ? -1 : 1),
        )
        let open = false
        for (const d of sorted) {
          const used = r.filter((x) => x.debitDocId === d.docId).reduce((a, x) => a.plus(x.amount), toD(0))
          if (open) expect(used.isZero()).toBe(true)
          if (used.lt(d.remaining)) open = true
        }
      }),
      { numRuns: 1000 },
    )
  })
})

function snapWith(onHand: string, q: string, v: string): LockedSnapshot {
  const s = new LockedSnapshot(new Date('2026-11-29T03:00:00Z'))
  s.stocks.set('W|P', {
    branchId: 'B',
    warehouseId: 'W',
    productId: 'P',
    onHand: qty(onHand),
    reserved: qty(0),
  })
  s.costs.set('B|P', { qty: qty(q), value: value4(v), lastCost: unitCost(q === '0' ? 0 : toD(v).div(q)) })
  return s
}

describe('buildStockLines / checkStockAvailable', () => {
  it('2 dòng cùng hàng áp nối tiếp (bán vét: dòng sau nhận phần giá trị còn lại)', () => {
    const snap = snapWith('3', '3', '100')
    const lines = buildStockLines(snap, [
      { warehouseId: 'W', productId: 'P', kind: 'OUT', qty: '1', docLineId: null },
      { warehouseId: 'W', productId: 'P', kind: 'OUT', qty: '2', docLineId: null },
    ])
    expect(lines.map((l) => l.valueChange.toString())).toEqual(['-33.3333', '-66.6667'])
    expect(lines.map((l) => l.qtyChange.toString())).toEqual(['-1', '-2'])
    // snapshot không bị sửa
    expect(snap.cost('B', 'P').qty.toString()).toBe('3')
  })
  it('online cấm bán vượt tồn; offline luôn nhận (QĐ-03)', () => {
    const snap = snapWith('2', '2', '20')
    const plan = {
      stock: buildStockLines(snap, [
        { warehouseId: 'W', productId: 'P', kind: 'OUT' as const, qty: '3', docLineId: null },
      ]),
    }
    const full = {
      ...plan,
      partner: [],
      allocations: [],
      cash: [],
      points: [],
      metrics: [],
      productStats: [],
      outbox: [],
    }
    expect(checkStockAvailable(full, snap, 'web').map((v) => v.code)).toEqual(['STOCK_INSUFFICIENT'])
    expect(checkStockAvailable(full, snap, 'offline')).toEqual([])
  })
})

describe('handler TEST_OUT: buildLedgerPlan + checkConstraints không cần CSDL', () => {
  const snap = snapWith('10', '10', '1000')
  const ctx = { actorId: 'u', branchId: 'B', source: 'web' as const, now: new Date() }
  it('khách lẻ trả thiếu → WALKIN_DEBT_NOT_ALLOWED; không có dòng công nợ (QĐ-13)', () => {
    const doc = {
      branchId: 'B',
      warehouseId: 'W',
      customerId: null,
      lines: [{ lineId: 'l', productId: 'P', qty: '2', amount: '300' }],
      payments: [{ fundId: 'F', amount: '200' }],
    }
    const plan = testOut.buildLedgerPlan(doc, snap, ctx)
    expect(plan.partner).toEqual([])
    expect(plan.stock[0]!.valueChange.toString()).toBe('-200')
    expect(testOut.checkConstraints(doc, plan, snap, ctx).map((v) => v.code)).toEqual([
      'WALKIN_DEBT_NOT_ALLOWED',
    ])
  })
  it('tổng tiền dùng Money, không number', () => {
    expect(money('1.5').toString()).toBe('2')
  })
})

describe('tiện ích', () => {
  it('mã sửa hóa đơn .01 → .02 (QĐ-08)', () => {
    expect(nextSuffixCode('HD000123')).toBe('HD000123.01')
    expect(nextSuffixCode('HD000123.01')).toBe('HD000123.02')
    expect(nextSuffixCode('HDO-M017-000045.09')).toBe('HDO-M017-000045.10')
  })
  it('stableStringify không phụ thuộc thứ tự khóa', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe(
      stableStringify({ a: { c: [3, { e: 2, f: 1 }], d: 2 }, b: 1 }),
    )
  })
})
