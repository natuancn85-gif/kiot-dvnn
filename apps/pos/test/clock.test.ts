/** S19 — dấu giờ hóa đơn offline (12 §6.3): độ lệch đo gần nhất + thời gian đơn điệu trong cùng lần tải trang. */
import { describe, expect, it } from 'vitest'
import { clockStamp, lastClock, recordClock } from '../src/clock'

describe('clockStamp', () => {
  it('có độ lệch + mốc đo + thời gian đơn điệu từ lúc đo', () => {
    // Máy chủ 10:00:00 (header Date), máy gửi 09:59:59.000, nhận 09:59:59.200 → lệch ≈ +1,4 giây.
    recordClock(
      'Tue, 01 Dec 2026 03:00:00 GMT',
      Date.UTC(2026, 11, 1, 2, 59, 59, 0),
      Date.UTC(2026, 11, 1, 2, 59, 59, 200),
      1000,
    )
    expect(lastClock()?.offsetMs).toBe(1400)
    const s = clockStamp(Date.UTC(2026, 11, 1, 3, 30), 1000 + 30 * 60_000)
    expect(s).toEqual({
      deviceSoldAt: '2026-12-01T03:30:00.000Z',
      clockOffsetMs: 1400,
      clockSampledAt: '2026-12-01T02:59:59.200Z',
      monotonicElapsedMs: 30 * 60_000,
    })
  })
})
