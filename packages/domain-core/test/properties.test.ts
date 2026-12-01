/** Test sinh ngẫu nhiên (fast-check), mỗi thuộc tính ≥ 1.000 lần (12 §8). */
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  allocate,
  applyStockStep,
  computeDocument,
  computeLine,
  computeRefund,
  emptyStockState,
  money,
  replaySteps,
  reversalStep,
  splitTax,
  sum,
  toD,
  type StockStep,
} from '../src'

const RUNS = { numRuns: 1000 }
const intStr = (lo: number, hi: number) => fc.integer({ min: lo, max: hi }).map(String)
/** Số lượng tới 4 số lẻ (hàng cân), dạng chuỗi. */
const qtyStr = fc.integer({ min: 1, max: 5_000_000 }).map((n) => toD(n).div(10_000).toString())
const priceStr = fc.integer({ min: 0, max: 50_000_000 }).map((n) => toD(n).div(100).toString())
const modeArb = fc.constantFrom('INCLUSIVE', 'EXCLUSIVE', 'NONE' as const)
const rateArb = fc.constantFrom('0', '5', '8', '10')

describe('phân bổ & thuế', () => {
  it('Σ allocate = tổng; mọi phần ≥ 0', () => {
    fc.assert(
      fc.property(
        intStr(0, 100_000_000),
        fc.array(intStr(0, 10_000_000), { minLength: 1, maxLength: 30 }),
        (total, ws) => {
          const parts = allocate(total, ws)
          expect(sum(parts).eq(total)).toBe(true)
          expect(parts.every((p) => p.gte(0))).toBe(true)
        },
      ),
      RUNS,
    )
  })
  it('pre_tax + vat = gross; gồm thuế thì gross = net', () => {
    fc.assert(
      fc.property(intStr(0, 1_000_000_000), rateArb, modeArb, (net, rate, mode) => {
        const t = splitTax(net, rate, mode)
        expect(t.preTax.plus(t.vat).eq(t.gross)).toBe(true)
        if (mode !== 'EXCLUSIVE') expect(t.gross.eq(net)).toBe(true)
      }),
      RUNS,
    )
  })
  it('chứng từ: Σ giảm giá phân bổ = giảm giá chứng từ; mỗi dòng line_amount = round(giá × SL)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ qty: qtyStr, unitPrice: priceStr, vatRate: rateArb }), {
          minLength: 1,
          maxLength: 15,
        }),
        fc.integer({ min: 0, max: 100 }).map(String),
        modeArb,
        (lines, ratio, mode) => {
          const d = computeDocument(lines, { docDiscountRatio: ratio, taxMode: mode })
          expect(sum(d.lines.map((l) => l.allocatedDocDiscount)).eq(d.docDiscount)).toBe(true)
          for (const [i, l] of d.lines.entries()) {
            expect(l.lineAmount.eq(money(toD(lines[i]!.qty).times(lines[i]!.unitPrice)))).toBe(true)
            expect(l.preTaxAmount.plus(l.vatAmount).eq(l.grossAmount)).toBe(true)
          }
        },
      ),
      RUNS,
    )
  })
})

describe('trả hàng nhiều lần', () => {
  it('cộng các lần trả (lần cuối dồn số dư) = gross, pre_tax, vat gốc', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 50 }),
        priceStr,
        rateArb,
        modeArb,
        fc.array(fc.integer({ min: 1, max: 10 }), { minLength: 1, maxLength: 10 }),
        (n, price, rate, mode, chunks) => {
          const line = computeLine({ qty: String(n), unitPrice: price, vatRate: rate }, mode)
          let left = n
          const acc = { qty: toD(0), gross: toD(0), preTax: toD(0), vat: toD(0) }
          for (const c of chunks) {
            if (left <= 0) break
            const take = Math.min(c, left)
            left -= take
            const r = computeRefund(line, acc, take, left === 0)
            expect(r.preTax.plus(r.vat).eq(r.gross)).toBe(true)
            acc.qty = acc.qty.plus(take)
            acc.gross = acc.gross.plus(r.gross)
            acc.preTax = acc.preTax.plus(r.preTax)
            acc.vat = acc.vat.plus(r.vat)
          }
          if (left > 0) {
            const r = computeRefund(line, acc, left, true)
            acc.gross = acc.gross.plus(r.gross)
            acc.preTax = acc.preTax.plus(r.preTax)
            acc.vat = acc.vat.plus(r.vat)
          }
          expect(acc.gross.eq(line.grossAmount)).toBe(true)
          expect(acc.preTax.eq(line.preTaxAmount)).toBe(true)
          expect(acc.vat.eq(line.vatAmount)).toBe(true)
        },
      ),
      RUNS,
    )
  })
})

const stepArb: fc.Arbitrary<StockStep> = fc.oneof(
  fc.record({ kind: fc.constant('OUT' as const), qty: qtyStr }),
  fc.record({ kind: fc.constant('IN_PRICED' as const), qty: qtyStr, value: intStr(0, 500_000_000) }),
  fc.record({ kind: fc.constant('IN_AT_CURRENT' as const), qty: qtyStr }),
  fc.record({ kind: fc.constant('SUPPLIER_RETURN' as const), qty: qtyStr, value: intStr(0, 500_000_000) }),
)

describe('chuỗi bước kho ngẫu nhiên (applyStockStep)', () => {
  it('không ném lỗi; SL = 0 ⇒ giá trị = 0; Σ value_change = giá trị cuối; chạy lại ra cùng kết quả', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { minLength: 1, maxLength: 40 }), (steps) => {
        const a = replaySteps(emptyStockState(), steps)
        const b = replaySteps(emptyStockState(), steps)
        let q = toD(0)
        let v = toD(0)
        for (const [i, r] of a.entries()) {
          q = q.plus(r.next.qty.minus(i === 0 ? 0 : a[i - 1]!.next.qty))
          v = v.plus(r.valueChange)
          if (r.next.qty.isZero()) expect(r.next.value.isZero()).toBe(true)
          expect(r.next.value.eq(v)).toBe(true)
          expect(r.valueChange.eq(b[i]!.valueChange)).toBe(true)
          expect(r.next.lastCost.eq(b[i]!.next.lastCost)).toBe(true)
          expect(r.costAdjustment.eq(b[i]!.costAdjustment)).toBe(true)
        }
      }),
      RUNS,
    )
  })
  it('đảo (reversalStep) ngay sau 1 bước đưa SL về như cũ', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 20 }), stepArb, (prefix, step) => {
        const before = replaySteps(emptyStockState(), prefix).at(-1)?.next ?? emptyStockState()
        const r = applyStockStep(before, step)
        const rev = applyStockStep(
          r.next,
          reversalStep({ kind: step.kind, qty: step.qty, valueChange: r.valueChange }),
        )
        expect(rev.next.qty.eq(before.qty)).toBe(true)
      }),
      RUNS,
    )
  })
  it('bước nhập có giá: value_change + cost_adjustment = v (giá trị nhập không mất đồng nào)', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 20 }), qtyStr, intStr(0, 500_000_000), (prefix, q, v) => {
        const before = replaySteps(emptyStockState(), prefix).at(-1)?.next ?? emptyStockState()
        const r = applyStockStep(before, { kind: 'IN_PRICED', qty: q, value: v })
        if (!r.next.qty.isZero())
          expect(r.valueChange.plus(r.costAdjustment).minus(v).abs().lte('0.0001')).toBe(true)
      }),
      RUNS,
    )
  })
})
