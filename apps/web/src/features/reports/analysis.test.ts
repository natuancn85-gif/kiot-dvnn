import { describe, expect, it } from 'vitest'
import { byWeekday, changeText, pctChange, prevRange } from './analysis'

describe('phân tích kinh doanh — hàm thuần', () => {
  it('kỳ trước cùng số ngày, liền trước', () => {
    expect(prevRange('2026-12-01', '2026-12-10')).toEqual({ from: '2026-11-21', to: '2026-11-30' })
    expect(prevRange('2026-03-01', '2026-03-01')).toEqual({ from: '2026-02-28', to: '2026-02-28' })
  })
  it('% thay đổi: tăng, giảm, kỳ trước bằng 0', () => {
    expect(pctChange('1125000', '1000000')).toBe('12.5')
    expect(pctChange('750000', '1000000')).toBe('-25')
    expect(pctChange('500000', '0')).toBeNull()
    expect(changeText('1125000', '1000000')).toBe('▲ 12,5% so với kỳ trước')
    expect(changeText('750000', '1000000')).toBe('▼ 25% so với kỳ trước')
    expect(changeText('5', '0')).toBe('Kỳ trước chưa có số liệu')
  })
  it('doanh thu trung bình theo thứ: 14 và 21/12/2026 là Thứ 2, 20/12 là Chủ nhật', () => {
    const w = byWeekday([
      { label: '2026-12-14', netRevenue: '100000' },
      { label: '2026-12-21', netRevenue: '300000' },
      { label: '2026-12-20', netRevenue: '90000' },
    ])
    expect(w.map((x) => x.label)).toEqual(['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'])
    expect(w[0]!.value).toBe('200000')
    expect(w[6]!.value).toBe('90000')
    expect(w[2]!.value).toBe('0')
  })
})
