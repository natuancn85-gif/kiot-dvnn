import { describe, expect, it } from 'vitest'
import { computeInvoice, roundCash } from '../src'

describe('computeInvoice / roundCash (S11)', () => {
  it('làm tròn tiền mặt trăm / nghìn: ≥ nửa làm tròn lên', () => {
    expect(roundCash('12400', 'THOUSAND').toString()).toBe('12000')
    expect(roundCash('12500', 'THOUSAND').toString()).toBe('13000')
    expect(roundCash('12449', 'HUNDRED').toString()).toBe('12400')
    expect(roundCash('12450', 'HUNDRED').toString()).toBe('12500')
    expect(roundCash('12345', 'NONE').toString()).toBe('12345')
  })

  it('hàng cân + giảm % + giảm hóa đơn + thu khác + giá đã gồm thuế: Σ dòng khớp tổng', () => {
    const q = computeInvoice({
      lines: [
        { qty: '0.335', unitPrice: '10005', lineDiscountRatio: '10', vatRate: '8' },
        { qty: '3', unitPrice: '10000', vatRate: '10' },
      ],
      discount: '1000',
      surcharges: ['5000'],
      taxMode: 'INCLUSIVE',
      cashRounding: 'THOUSAND',
    })
    expect(q.lines[0]!.lineAmount.toString()).toBe('3352')
    expect(q.lines[0]!.lineDiscount.toString()).toBe('335')
    const gross = q.lines.reduce(
      (t, l) => t.plus(l.grossAmount),
      q.lines[0]!.grossAmount.minus(q.lines[0]!.grossAmount),
    )
    expect(gross.toString()).toBe(q.grossTotal.toString())
    expect(q.grossTotal.toString()).toBe('32017')
    expect(q.total.toString()).toBe('37017')
    expect(q.payable.toString()).toBe('37000')
    expect(q.cashRoundingDiff.toString()).toBe('-17')
    for (const l of q.lines)
      expect(l.preTaxAmount.plus(l.vatAmount).toString()).toBe(l.grossAmount.toString())
  })

  it('giá chưa gồm thuế: thuế cộng thêm; tắt VAT: thuế 0', () => {
    const e = computeInvoice({
      lines: [{ qty: '3', unitPrice: '10000', vatRate: '10' }],
      taxMode: 'EXCLUSIVE',
    })
    expect([e.preTaxTotal.toString(), e.vatTotal.toString(), e.payable.toString()]).toEqual([
      '30000',
      '3000',
      '33000',
    ])
    const n = computeInvoice({ lines: [{ qty: '3', unitPrice: '10000', vatRate: '10' }], taxMode: 'NONE' })
    expect([n.vatTotal.toString(), n.payable.toString()]).toEqual(['0', '30000'])
  })
})
