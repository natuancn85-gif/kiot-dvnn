/** Mọi ví dụ số trong tài liệu 12 + tiêu chí nghiệm thu liên quan (04, 05, 10) thành test. */
import { describe, expect, it } from 'vitest'
import {
  allocate,
  applyStockStep,
  computeDocument,
  computeLine,
  computeRefund,
  emptyStockState,
  lineAmountOf,
  money,
  qty,
  reversalStep,
  splitTax,
  sum,
  str,
  unitCost,
  value4,
  type StockState,
} from '../src'

const st = (q: string, v: string, c: string): StockState => ({
  qty: qty(q),
  value: value4(v),
  lastCost: unitCost(c),
})
const s = (x: { toString(): string }) => x.toString()

describe('làm tròn thành tiền dòng (12 §1.2)', () => {
  it('hàng cân 0,335 kg × 10.005đ = 3.351,675 → 3.352đ', () => {
    expect(s(lineAmountOf('0.335', '10005'))).toBe('3352')
  })
  it('giảm giá % làm tròn trên line_amount', () => {
    const l = computeLine({ qty: '0.335', unitPrice: '10005', lineDiscountRatio: '10' })
    expect([s(l.lineAmount), s(l.lineDiscount), s(l.netAmount)]).toEqual(['3352', '335', '3017'])
  })
  it('nửa lên: 0,5 → 1; 2,4999 → 2', () => {
    expect(s(money('0.5'))).toBe('1')
    expect(s(money('2.4999'))).toBe('2')
  })
  it('không nhận số thực kiểu number', () => {
    expect(() => money(0.1)).toThrow()
    expect(s(money(100))).toBe('100')
  })
})

describe('phân bổ dồn phần dư vào dòng cuối > 0 (12 §1.3)', () => {
  it('100đ chia 3 dòng bằng nhau → 33 + 33 + 34', () => {
    expect(allocate('100', ['1', '1', '1']).map(s)).toEqual(['33', '33', '34'])
  })
  it('dòng cuối trọng số 0 (hàng tặng) không nhận phần dư', () => {
    expect(allocate('100', ['1', '1', '0']).map(s)).toEqual(['50', '50', '0'])
    expect(allocate('101', ['1', '2', '0']).map(s)).toEqual(['34', '67', '0'])
  })
  it('tất cả trọng số 0 → chia đều', () => {
    expect(allocate('10', ['0', '0', '0']).map(s)).toEqual(['3', '3', '4'])
  })
})

describe('tách thuế trên dòng (12 §1.3, 10 tiêu chí 8)', () => {
  it('giá đã gồm thuế 8%: 108.000 → 100.000 + 8.000', () => {
    const t = splitTax('108000', '8', 'INCLUSIVE')
    expect([s(t.preTax), s(t.vat), s(t.gross)]).toEqual(['100000', '8000', '108000'])
  })
  it('giá chưa gồm thuế 10%: 100.000 → thuế 10.000, khách trả 110.000', () => {
    const t = splitTax('100000', '10', 'EXCLUSIVE')
    expect([s(t.preTax), s(t.vat), s(t.gross)]).toEqual(['100000', '10000', '110000'])
  })
  it('tắt VAT / hộ kinh doanh: thuế 0', () => {
    const t = splitTax('99999', '8', 'NONE')
    expect([s(t.preTax), s(t.vat), s(t.gross)]).toEqual(['99999', '0', '99999'])
  })
  it('gồm thuế không lệch đồng nào: 1.001 với 8%', () => {
    const t = splitTax('1001', '8', 'INCLUSIVE')
    expect(t.preTax.plus(t.vat).eq(1001)).toBe(true)
  })
})

describe('tiền hoàn khi trả hàng (12 §1.3; 04 C3)', () => {
  it('dòng 3 cái, gross 100.000 → trả 1 + 1 + 1 = 33.333 + 33.333 + 33.334', () => {
    const orig = computeLine({ qty: '3', unitPrice: '33333.3333' })
    const line = {
      ...orig,
      grossAmount: money(100000),
      preTaxAmount: money(100000),
      vatAmount: money(0),
      netUnitPrice: unitCost('33333.333333'),
    }
    const r1 = computeRefund(line, { qty: 0, gross: 0, preTax: 0, vat: 0 }, 1, false)
    const r2 = computeRefund(line, { qty: 1, gross: r1.gross, preTax: r1.preTax, vat: r1.vat }, 1, false)
    const r3 = computeRefund(
      line,
      { qty: 2, gross: r1.gross.plus(r2.gross), preTax: r1.preTax.plus(r2.preTax), vat: 0 },
      1,
      true,
    )
    expect([r1, r2, r3].map((r) => s(r.gross))).toEqual(['33333', '33333', '33334'])
  })
  it('hóa đơn 1.000.000 giảm 10%, trả hàng 400.000 → hoàn 360.000', () => {
    const doc = computeDocument(
      [
        { qty: '1', unitPrice: '600000' },
        { qty: '1', unitPrice: '400000' },
      ],
      { docDiscountRatio: '10' },
    )
    expect(s(doc.grossTotal)).toBe('900000')
    const l2 = doc.lines[1]!
    const r = computeRefund(l2, { qty: 0, gross: 0, preTax: 0, vat: 0 }, 1, true)
    expect(s(r.gross)).toBe('360000')
  })
  it('thuế phần hoàn theo tỷ lệ dòng gốc: vat = gross − preTax', () => {
    const l = computeLine({ qty: '3', unitPrice: '36000', vatRate: '8' }, 'INCLUSIVE') // 108.000 → 100.000 + 8.000
    const r = computeRefund(l, { qty: 0, gross: 0, preTax: 0, vat: 0 }, 1, false)
    expect([s(r.gross), s(r.preTax), s(r.vat)]).toEqual(['36000', '33333', '2667'])
  })
})

describe('applyStockStep — bảng 12 §1.4', () => {
  it('nhập hàng: tồn 10 giá vốn 100; nhập 10 giá 130 + phí 100 → giá nhập 140, giá vốn 120 (05 tiêu chí 1)', () => {
    const r = applyStockStep(st('10', '1000', '100'), { kind: 'IN_PRICED', qty: '10', value: '1400' })
    expect([s(r.unitCost), s(r.valueChange), s(r.next.lastCost), s(r.next.value)]).toEqual([
      '140',
      '1400',
      '120',
      '2400',
    ])
  })
  it('mua 10 tặng 1: tồn +11, giá trị +1.000 (05 tiêu chí 2)', () => {
    const a = applyStockStep(emptyStockState(), { kind: 'IN_PRICED', qty: '10', value: '1000' })
    const b = applyStockStep(a.next, { kind: 'IN_PRICED', qty: '1', value: '0' })
    expect([s(b.next.qty), s(b.next.value)]).toEqual(['11', '1000'])
  })
  it('xuất vét hết: SL 0 ⇒ giá trị 0', () => {
    const r = applyStockStep(st('3', '1000', '333.333333'), { kind: 'OUT', qty: '3' })
    expect([s(r.valueChange), s(r.next.value), s(r.next.qty)]).toEqual(['-1000', '0', '0'])
  })
  it('xuất xuống âm (hóa đơn offline): phần âm mang last_cost', () => {
    const r = applyStockStep(st('1', '100000', '100000'), { kind: 'OUT', qty: '3' })
    expect([s(r.next.qty), s(r.next.value), s(r.unitCost)]).toEqual(['-2', '-200000', '100000'])
  })
  it('nhập bù hàng đang âm: tồn −2 (−200.000), nhập 5 giá 120.000 → tồn 3, giá trị 360.000, cost_adjustment +40.000', () => {
    const r = applyStockStep(st('-2', '-200000', '100000'), { kind: 'IN_PRICED', qty: '5', value: '600000' })
    expect([
      s(r.next.qty),
      s(r.next.value),
      s(r.next.lastCost),
      s(r.costAdjustment),
      s(r.valueChange),
    ]).toEqual(['3', '360000', '120000', '40000', '560000'])
  })
  it('trả NCC khi SL tồn < SL trả (chạy lại sổ): tồn 5 (500.000), trả 8 giá 90.000 → value_change −800.000, cost_adjustment +80.000', () => {
    const r = applyStockStep(st('5', '500000', '100000'), {
      kind: 'SUPPLIER_RETURN',
      qty: '8',
      value: '720000',
    })
    expect([
      s(r.valueChange),
      s(r.next.qty),
      s(r.next.value),
      s(r.next.lastCost),
      s(r.costAdjustment),
    ]).toEqual(['-800000', '-3', '-300000', '100000', '80000'])
  })
  it('trả NCC 4 trong 10 (1.000.000) giá 90.000 → còn 640.000, giá vốn 106.666,666667 (05 C4b tiêu chí 1)', () => {
    const r = applyStockStep(st('10', '1000000', '100000'), {
      kind: 'SUPPLIER_RETURN',
      qty: '4',
      value: '360000',
    })
    expect([s(r.next.value), s(r.next.lastCost), s(r.costAdjustment)]).toEqual([
      '640000',
      '106666.666667',
      '0',
    ])
  })
  it('trả NCC hết tồn giá cao hơn: tồn 4 (400.000) trả 4 giá 120.000 → giá trị 0, giữ giá vốn, cost_adjustment −80.000', () => {
    const r = applyStockStep(st('4', '400000', '100000'), {
      kind: 'SUPPLIER_RETURN',
      qty: '4',
      value: '480000',
    })
    expect([s(r.next.value), s(r.next.lastCost), s(r.costAdjustment)]).toEqual(['0', '100000', '-80000'])
  })
  it('trả NCC giá trị lớn hơn toàn bộ giá trị tồn (qty > q): cost_adjustment âm', () => {
    const r = applyStockStep(st('10', '100000', '10000'), {
      kind: 'SUPPLIER_RETURN',
      qty: '2',
      value: '150000',
    })
    expect([s(r.valueChange), s(r.costAdjustment), s(r.next.value)]).toEqual(['-100000', '-50000', '0'])
  })
  it('kiểm thừa / trả nhanh: nhập theo giá vốn hiện tại, giá vốn không đổi', () => {
    const r = applyStockStep(st('10', '1200', '120'), { kind: 'IN_AT_CURRENT', qty: '2' })
    expect([s(r.valueChange), s(r.next.lastCost)]).toEqual(['240', '120'])
  })
  it('đảo dòng xuất (hủy hóa đơn) → nhập có giá theo giá trị gốc, giá vốn như cũ', () => {
    const start = st('10', '1000', '100')
    const out = applyStockStep(start, { kind: 'OUT', qty: '4' })
    const rev = applyStockStep(
      out.next,
      reversalStep({ kind: 'OUT', qty: '4', valueChange: out.valueChange }),
    )
    expect([s(rev.next.qty), s(rev.next.value), s(rev.next.lastCost)]).toEqual(['10', '1000', '100'])
  })
  it('đảo dòng nhập (hủy phiếu nhập) → SUPPLIER_RETURN theo giá trị gốc', () => {
    expect(reversalStep({ kind: 'IN_PRICED', qty: '10', valueChange: '1400' })).toMatchObject({
      kind: 'SUPPLIER_RETURN',
    })
    expect(str(reversalStep({ kind: 'IN_PRICED', qty: '10', valueChange: '1400' }).value)).toBe('1400')
  })
  it('đầu vào lạ không ném lỗi', () => {
    expect(() => applyStockStep(st('0', '0', '0'), { kind: 'OUT', qty: '0' })).not.toThrow()
    expect(() => applyStockStep(st('0', '0', '0'), { kind: 'IN_PRICED', qty: 'abc' })).not.toThrow()
    expect(() => applyStockStep(st('0', '0', '0'), { kind: 'XYZ' as never, qty: '1' })).not.toThrow()
  })
})

describe('ca biên do test sinh ngẫu nhiên tìm ra', () => {
  it('phân bổ 2đ theo 3-3-3-1: không có phần âm, tổng vẫn 2', () => {
    const p = allocate('2', ['3', '3', '3', '1'])
    expect(p.every((x) => x.gte(0))).toBe(true)
    expect(sum(p).eq(2)).toBe(true)
  })
})
