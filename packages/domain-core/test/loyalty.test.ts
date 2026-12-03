import { describe, expect, it } from 'vitest'
import { earnPoints, pointsToMoney } from '../src'

describe('Gói 3 — tích điểm', () => {
  it('100.000đ = 1 điểm, làm tròn xuống; chia điểm theo tiền dòng; hàng không tích điểm bỏ qua', () => {
    const r = earnPoints(
      [
        { grossAmount: '250000', rewardable: true },
        { grossAmount: '60000', rewardable: true },
        { grossAmount: '500000', rewardable: false },
      ],
      { earnAmount: '100000', payable: '810000', nonEarningPaid: '0' },
    )
    expect(r.total.toString()).toBe('3')
    expect(r.lines.map(String)).toEqual(['2', '1', '0'])
  })
  it('phần trả bằng điểm / voucher không tích', () => {
    const r = earnPoints([{ grossAmount: '400000', rewardable: true }], {
      earnAmount: '100000',
      payable: '400000',
      nonEarningPaid: '150000',
    })
    expect(r.total.toString()).toBe('2')
  })
  it('tắt (earnAmount 0) / hóa đơn 0đ → 0 điểm', () => {
    expect(
      earnPoints([{ grossAmount: '0', rewardable: true }], {
        earnAmount: '1000',
        payable: '0',
        nonEarningPaid: '0',
      }).total.toString(),
    ).toBe('0')
    expect(pointsToMoney('15', '1000').toString()).toBe('15000')
  })
})
