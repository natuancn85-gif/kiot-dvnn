import { describe, expect, it } from 'vitest'
import { CLOCK_MAX_SKEW_MS, checkClock, clockCheckEnabled, measureOffset } from '../src/health/clock-check'

const at = (iso: string) => ({ headers: { get: (n: string) => (n === 'date' ? iso : null) } })

describe('Kiểm giờ máy chủ (TM1)', () => {
  it('đo lệch theo điểm giữa lúc gửi / nhận, cộng nửa giây do header Date cắt phần lẻ', async () => {
    let t = Date.parse('2026-12-05T08:00:00.000Z')
    const now = () => (t += 100) // gửi 08:00:00.100, nhận 08:00:00.200
    const off = await measureOffset('x', async () => at('Sat, 05 Dec 2026 08:10:00 GMT'), now)
    expect(off).toBe(10 * 60_000 + 500 - 150)
  })

  it('lệch nhỏ → ok; lệch lớn → không ok', async () => {
    const base = Date.parse('2026-12-05T08:00:00.000Z')
    const ok = await checkClock(
      ['a'],
      async () => at('Sat, 05 Dec 2026 08:00:30 GMT'),
      () => base,
    )
    expect(ok).toMatchObject({ ok: true, source: 'a' })
    const bad = await checkClock(
      ['a'],
      async () => at('Sat, 05 Dec 2026 09:00:00 GMT'),
      () => base,
    )
    expect(bad.ok).toBe(false)
    expect(Math.abs(bad.offsetMs!)).toBeGreaterThan(CLOCK_MAX_SKEW_MS)
  })

  it('nguồn đầu lỗi → thử nguồn sau; tất cả lỗi → chưa biết (null)', async () => {
    const base = Date.parse('2026-12-05T08:00:00.000Z')
    const f = async (u: string) => {
      if (u === 'hong') throw new Error('mất mạng')
      return at('Sat, 05 Dec 2026 08:00:00 GMT')
    }
    expect((await checkClock(['hong', 'tot'], f, () => base)).source).toBe('tot')
    expect(await checkClock(['hong'], f, () => base)).toEqual({
      ok: null,
      offsetMs: null,
      checkedAt: null,
      source: null,
    })
    const noDate = await checkClock(
      ['a'],
      async () => ({ headers: { get: () => null } }),
      () => base,
    )
    expect(noDate.ok).toBeNull()
  })

  it('bật mặc định khi chạy thật, tắt / bật ép bằng CLOCK_CHECK', () => {
    expect(clockCheckEnabled({ NODE_ENV: 'production' })).toBe(true)
    expect(clockCheckEnabled({ NODE_ENV: 'test' })).toBe(false)
    expect(clockCheckEnabled({ NODE_ENV: 'production', CLOCK_CHECK: '0' })).toBe(false)
    expect(clockCheckEnabled({ NODE_ENV: 'test', CLOCK_CHECK: '1' })).toBe(true)
  })
})
