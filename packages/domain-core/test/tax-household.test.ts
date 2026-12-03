import { describe, expect, it } from 'vitest'
import { computeHkdQuarter, hkdProfitRate } from '../src'

const M = (tr: number) => `${tr}000000` // triệu đồng → chuỗi

describe('Thuế hộ kinh doanh 2026 (CR-037)', () => {
  it('lũy kế ≤ 500 triệu: không thuế, chỉ thông báo doanh thu', () => {
    const r = computeHkdQuarter({
      quarter: 2,
      method: 'RATE',
      revenue: { 1: { GOODS: M(200) }, 2: { GOODS: M(300) } },
    })
    expect(r).toMatchObject({ belowThreshold: true, vat: '0', pit: '0', cumulativeRevenue: M(500) })
  })

  it('quý vượt ngưỡng: GTGT trên cả doanh thu quý, TNCN trừ phần 500 triệu còn lại', () => {
    // Q1 300tr, Q2 400tr → lũy kế 700tr; còn được trừ 200tr ở Q2.
    const r = computeHkdQuarter({
      quarter: 2,
      method: 'RATE',
      revenue: { 1: { GOODS: M(300) }, 2: { GOODS: M(400) } },
    })
    expect(r.belowThreshold).toBe(false)
    expect(r.vat).toBe('4000000') // 400tr × 1%
    expect(r.lines[0]).toMatchObject({ pitDeduction: M(200), pit: '1000000' }) // (400 − 200)tr × 0,5%
    // Q3: đã dùng hết phần trừ.
    const r3 = computeHkdQuarter({
      quarter: 3,
      method: 'RATE',
      revenue: { 1: { GOODS: M(300) }, 2: { GOODS: M(400) }, 3: { GOODS: M(100) } },
    })
    expect(r3).toMatchObject({ vat: '1000000', pit: '500000' })
  })

  it('nhiều ngành: phần được trừ phân bổ theo doanh thu, Σ = phần trừ', () => {
    const r = computeHkdQuarter({
      quarter: 1,
      method: 'RATE',
      revenue: { 1: { GOODS: '600000001', SERVICE: '100000000' } },
    })
    const ded = r.lines.reduce((a, l) => a + BigInt(l.pitDeduction), 0n)
    expect(ded).toBe(500000000n)
    expect(r.lines.map((l) => l.group)).toEqual(['GOODS', 'SERVICE'])
    expect(r.lines[1]!.vat).toBe('5000000')
  })

  it('trên 3 tỷ: buộc tính theo lợi nhuận, thuế suất theo doanh thu năm', () => {
    expect(hkdProfitRate(M(2000))).toBe('15')
    expect(hkdProfitRate(M(4000))).toBe('17')
    expect(hkdProfitRate(M(60000))).toBe('20')
    const r = computeHkdQuarter({
      quarter: 1,
      method: 'RATE',
      revenue: { 1: { GOODS: M(3200) } },
      expenses: M(3000),
    })
    expect(r).toMatchObject({
      effectiveMethod: 'PROFIT',
      taxableIncome: M(200),
      profitRate: '17',
      pit: M(34),
    })
    expect(r.vat).toBe(M(32))
  })

  it('hàng trả nhiều hơn bán trong quý: thuế không âm', () => {
    const r = computeHkdQuarter({
      quarter: 2,
      method: 'RATE',
      revenue: { 1: { GOODS: M(900) }, 2: { GOODS: '-1000000' } },
    })
    expect(r.vat).toBe('0')
    expect(r.pit).toBe('0')
  })
})
