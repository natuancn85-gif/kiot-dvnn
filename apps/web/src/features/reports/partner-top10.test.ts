import { describe, expect, it } from 'vitest'
import { top10 } from './PartnerReportPage'

describe('KV-067: top 10 đối tác', () => {
  it('xếp theo giá trị thuần giảm dần, lấy 10, nhãn bỏ mã', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      key: `k${i}`,
      label: `KH${i} — Khách ${i}`,
      net: String(i * 1000),
    }))
    const t = top10(rows, (r) => r.net)
    expect(t).toHaveLength(10)
    expect(t[0]).toMatchObject({ key: 'k11', label: 'Khách 11', value: '11000' })
    expect(t[9]!.key).toBe('k2')
  })
})
