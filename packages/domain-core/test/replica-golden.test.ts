/**
 * Golden test của bộ Replica (replica/cards/*.md): khóa đúng các ví dụ bằng số ghi trong thẻ tính năng.
 * Đổi con số ở đây = đổi quy tắc tính tiền → sửa thẻ trước, code sau.
 */
import { describe, expect, it } from 'vitest'
import { computeInvoice } from '../src'

const s = (v: { toString(): string }) => v.toString()

describe('replica golden — bán hàng', () => {
  it('T005: 3×12.500 + 1×7.300 − 5% hóa đơn = 42.560; khách đưa 50.000 thừa 7.440', () => {
    const q = computeInvoice({
      lines: [
        { qty: '3', unitPrice: '12500' },
        { qty: '1', unitPrice: '7300' },
      ],
      discountRatio: '5',
      taxMode: 'NONE',
    })
    expect(s(q.payable)).toBe('42560')
    expect(s(q.payable.minus(50000).negated())).toBe('7440')
  })

  it('T003: làm tròn thành tiền dòng trước rồi mới trừ giảm giá dòng; hàng cân 0,5 × 7.300', () => {
    const q = computeInvoice({
      lines: [
        { qty: '3', unitPrice: '12500', lineDiscountRatio: '5' },
        { qty: '0.5', unitPrice: '7300' },
      ],
      taxMode: 'NONE',
    })
    expect(s(q.lines[0]!.lineAmount)).toBe('37500')
    expect(s(q.lines[0]!.lineDiscount)).toBe('1875')
    expect(s(q.lines[0]!.lineAmount.minus(q.lines[0]!.lineDiscount))).toBe('35625')
    expect(s(q.lines[1]!.lineAmount)).toBe('3650')
  })

  it('T008: giảm 10.000 trên 3 dòng 33.333 / 33.333 / 33.334 → phân bổ 3.333 / 3.333 / 3.334', () => {
    const q = computeInvoice({
      lines: [
        { qty: '1', unitPrice: '33333' },
        { qty: '1', unitPrice: '33333' },
        { qty: '1', unitPrice: '33334' },
      ],
      discount: '10000',
      taxMode: 'NONE',
    })
    const alloc = q.lines.map((l) => s(l.allocatedDocDiscount))
    expect(alloc).toEqual(['3333', '3333', '3334'])
    expect(s(q.payable)).toBe('90000')
  })

  it('T009: bảng giá Sỉ 11.000 thay 12.500 → 3 × 11.000 = 33.000; biên SL 0 → 0 đ', () => {
    expect(s(computeInvoice({ lines: [{ qty: '3', unitPrice: '11000' }], taxMode: 'NONE' }).payable)).toBe(
      '33000',
    )
    expect(s(computeInvoice({ lines: [{ qty: '0', unitPrice: '11000' }], taxMode: 'NONE' }).payable)).toBe(
      '0',
    )
  })
})
