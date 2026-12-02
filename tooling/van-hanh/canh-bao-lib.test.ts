import { describe, expect, it } from 'vitest'
import { decide, diffBuckets, parseCaddyMetrics, quantile, vnHour } from './canh-bao-lib'

const METRICS = `
# HELP caddy_http_request_duration_seconds Histogram
caddy_http_request_duration_seconds_bucket{code="200",handler="subroute",method="POST",server="srv0",le="0.05"} 80
caddy_http_request_duration_seconds_bucket{code="200",handler="subroute",method="POST",server="srv0",le="0.5"} 95
caddy_http_request_duration_seconds_bucket{code="200",handler="subroute",method="POST",server="srv0",le="2"} 98
caddy_http_request_duration_seconds_bucket{code="200",handler="subroute",method="POST",server="srv0",le="+Inf"} 98
caddy_http_request_duration_seconds_count{code="200",handler="subroute",method="POST",server="srv0"} 98
caddy_http_request_duration_seconds_bucket{code="502",handler="subroute",method="GET",server="srv0",le="0.05"} 0
caddy_http_request_duration_seconds_bucket{code="502",handler="subroute",method="GET",server="srv0",le="0.5"} 0
caddy_http_request_duration_seconds_bucket{code="502",handler="subroute",method="GET",server="srv0",le="2"} 2
caddy_http_request_duration_seconds_bucket{code="502",handler="subroute",method="GET",server="srv0",le="+Inf"} 2
caddy_http_request_duration_seconds_count{code="502",handler="subroute",method="GET",server="srv0"} 2
caddy_http_request_duration_seconds_bucket{code="200",handler="headers",method="GET",server="srv0",le="+Inf"} 500
caddy_http_request_duration_seconds_count{code="200",handler="headers",method="GET",server="srv0"} 500
caddy_http_request_duration_seconds_count{code="200",handler="metrics",method="GET",server="srv2"} 7
`

describe('cảnh báo — số liệu Caddy', () => {
  it('cộng theo le, mỗi yêu cầu tính 1 lần (dòng handler=subroute), bỏ cổng số liệu; đếm 5xx', () => {
    const m = parseCaddyMetrics(METRICS)
    expect(m.total).toBe(100)
    expect(m.errors5xx).toBe(2)
    expect(m.buckets).toEqual([
      { le: 0.05, count: 80 },
      { le: 0.5, count: 95 },
      { le: 2, count: 100 },
      { le: Number.POSITIVE_INFINITY, count: 100 },
    ])
  })
  it('p95 nội suy trong khoảng; không có yêu cầu → null', () => {
    const { buckets } = parseCaddyMetrics(METRICS)
    expect(quantile(buckets, 0.95)).toBeCloseTo(0.5, 5)
    expect(quantile(buckets, 0.5)).toBeCloseTo(0.03125, 5)
    expect(quantile([{ le: Number.POSITIVE_INFINITY, count: 0 }], 0.95)).toBeNull()
  })
  it('hiệu 2 lần đọc; Caddy khởi động lại (số giảm) → lấy bản mới', () => {
    const a = [
      { le: 1, count: 10 },
      { le: Number.POSITIVE_INFINITY, count: 12 },
    ]
    const b = [
      { le: 1, count: 15 },
      { le: Number.POSITIVE_INFINITY, count: 20 },
    ]
    expect(diffBuckets(a, b)).toEqual([
      { le: 1, count: 5 },
      { le: Number.POSITIVE_INFINITY, count: 8 },
    ])
    expect(diffBuckets(b, a)).toEqual(a)
  })
})

describe('cảnh báo — khi nào gửi', () => {
  it('xấu → gửi; vẫn xấu → im tới khi nhắc lại; hết → "đã ổn"; ổn mãi → im', () => {
    const t0 = 1_000_000
    const a = decide(undefined, true, 'API chậm', t0)
    expect(a.send).toBe('⚠️ API chậm')
    const b = decide(a.state, true, 'API chậm', t0 + 5 * 60_000)
    expect(b.send).toBeNull()
    const c = decide(b.state, true, 'API chậm', t0 + 61 * 60_000)
    expect(c.send).toBe('⚠️ (vẫn còn, 61 phút) API chậm')
    const d = decide(c.state, false, 'API chậm', t0 + 70 * 60_000)
    expect(d.send).toBe('✅ Đã ổn lại: API chậm')
    expect(decide(d.state, false, 'API chậm', t0 + 80 * 60_000).send).toBeNull()
    expect(decide(undefined, false, 'x', t0).send).toBeNull()
  })
  it('giờ VN', () => {
    expect(vnHour(new Date('2026-12-02T17:30:00Z'))).toBe(0)
    expect(vnHour(new Date('2026-12-02T00:00:00Z'))).toBe(7)
  })
})
