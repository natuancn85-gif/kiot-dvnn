/** S09 — tính tiền phiếu nhập (thuần): làm tròn, phân bổ giảm giá / chi phí, giá nhập đơn vị cơ bản. */
import { describe, expect, it } from 'vitest'
import { qty, sum } from '@kiot/domain-core'
import { computeReceipt } from '../src/modules/purchasing/calc'

const P = new Map([
  ['a', { conversionValue: qty(1), baseProductId: 'a' }],
  ['b', { conversionValue: qty(1), baseProductId: 'b' }],
  ['c', { conversionValue: qty(1), baseProductId: 'c' }],
  ['thung', { conversionValue: qty(24), baseProductId: 'lon' }],
  ['kg', { conversionValue: qty(1), baseProductId: 'kg' }],
])
const C = new Map([
  ['vc', { kind: 'SUPPLIER' as const, refundable: true }],
  ['xe', { kind: 'OTHER' as const, refundable: false }],
])

describe('computeReceipt (05 C4a)', () => {
  it('nghiệm thu 1: 10 × 130 + vận chuyển 100 (trả NCC) → giá nhập 140, cần trả 1.400', () => {
    const r = computeReceipt(
      {
        lines: [{ productId: 'a', qty: '10', unitPrice: '130' }],
        costs: [{ costTypeId: 'vc', value: '100' }],
        paid: '400',
      },
      P,
      C,
    )
    expect(r.lines[0]!.stockValue.toString()).toBe('1400')
    expect(r.lines[0]!.unitCostIn.toString()).toBe('140')
    expect(r.totalPayable.toString()).toBe('1400')
    expect(r.debt.toString()).toBe('1000')
  })

  it('nghiệm thu 2: mua 10 tặng 1 → tồn +11, giá trị +1.000, dòng giá 0 không nhận phân bổ', () => {
    const r = computeReceipt(
      {
        lines: [
          { productId: 'a', qty: '10', unitPrice: '100' },
          { productId: 'a', qty: '1', unitPrice: '0' },
        ],
        costs: [{ costTypeId: 'vc', value: '50' }],
      },
      P,
      C,
    )
    expect(r.lines.map((l) => l.stockValue.toString())).toEqual(['1050', '0'])
    expect(sum(r.lines.map((l) => l.baseQty)).toString()).toBe('11')
  })

  it('nghiệm thu 6: giảm giá phiếu 100đ chia 3 dòng bằng nhau → 33 + 33 + 34', () => {
    const r = computeReceipt(
      {
        lines: ['a', 'b', 'c'].map((p) => ({ productId: p, qty: '1', unitPrice: '1000' })),
        discount: '100',
      },
      P,
      C,
    )
    expect(r.lines.map((l) => l.allocatedDiscount.toString())).toEqual(['33', '33', '34'])
    expect(r.totalPayable.toString()).toBe('2900')
  })

  it('hàng cân 0,335 kg × 10.005 → thành tiền làm tròn trước 3.352 rồi mới trừ giảm giá 10%', () => {
    const r = computeReceipt(
      { lines: [{ productId: 'kg', qty: '0.335', unitPrice: '10005', lineDiscountRatio: '10' }] },
      P,
      C,
    )
    expect(r.lines[0]!.lineAmount.toString()).toBe('3352')
    expect(r.lines[0]!.lineDiscount.toString()).toBe('335')
    expect(r.lines[0]!.stockValue.toString()).toBe('3017')
    expect(r.totalGoods.toString()).toBe('3017')
  })

  it('chi phí % trên tiền hàng sau giảm giá; chi phí bên khác vào giá vốn nhưng không vào nợ NCC; Σ phân bổ đúng đến đồng', () => {
    const r = computeReceipt(
      {
        lines: [
          { productId: 'a', qty: '3', unitPrice: '3333' },
          { productId: 'b', qty: '7', unitPrice: '1111' },
          { productId: 'c', qty: '1', unitPrice: '0' },
        ],
        discountRatio: '5',
        costs: [
          { costTypeId: 'vc', valueRatio: '3' },
          { costTypeId: 'xe', value: '1001' },
        ],
      },
      P,
      C,
    )
    // 9.999 + 7.777 = 17.776; giảm 5% = 889; sau giảm 16.887; vận chuyển 3% = 507
    expect(r.totalGoods.toString()).toBe('17776')
    expect(r.discount.toString()).toBe('889')
    expect(r.supplierCosts.toString()).toBe('507')
    expect(r.otherCosts.toString()).toBe('1001')
    expect(sum(r.lines.map((l) => l.allocatedDiscount)).toString()).toBe('889')
    expect(sum(r.lines.map((l) => l.allocatedCost)).toString()).toBe('1508')
    expect(r.lines[2]!.allocatedCost.toString()).toBe('0')
    expect(sum(r.lines.map((l) => l.stockValue)).toString()).toBe('18395')
    expect(r.totalPayable.toString()).toBe('17394')
  })

  it('đơn vị quy đổi: 2 thùng × 24 lon giá 240.000/thùng → +48 lon, giá nhập 10.000/lon', () => {
    const r = computeReceipt({ lines: [{ productId: 'thung', qty: '2', unitPrice: '240000' }] }, P, C)
    expect(r.lines[0]!.baseProductId).toBe('lon')
    expect(r.lines[0]!.baseQty.toString()).toBe('48')
    expect(r.lines[0]!.unitCostIn.toString()).toBe('10000')
  })

  it('giảm giá vượt tiền hàng bị chặn về tối đa; SL ≤ 0, giá âm, chi phí lặp → lỗi', () => {
    expect(
      computeReceipt(
        { lines: [{ productId: 'a', qty: '1', unitPrice: '100', lineDiscount: '500' }] },
        P,
        C,
      ).totalGoods.toString(),
    ).toBe('0')
    expect(() => computeReceipt({ lines: [{ productId: 'a', qty: '0', unitPrice: '1' }] }, P, C)).toThrow(
      /số lượng/,
    )
    expect(() => computeReceipt({ lines: [{ productId: 'a', qty: '1', unitPrice: '-1' }] }, P, C)).toThrow(
      /đơn giá/,
    )
    expect(() =>
      computeReceipt(
        {
          lines: [{ productId: 'a', qty: '1', unitPrice: '1' }],
          costs: [
            { costTypeId: 'vc', value: '1' },
            { costTypeId: 'vc', value: '2' },
          ],
        },
        P,
        C,
      ),
    ).toThrow(/lặp/)
    expect(() => computeReceipt({ lines: [] }, P, C)).toThrow(/ít nhất 1 dòng/)
  })
})
