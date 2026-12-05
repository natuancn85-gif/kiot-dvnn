import { describe, expect, it, vi } from 'vitest'
import {
  daysLeft,
  DomainExpiryService,
  lookupExpiry,
  normalizeDomain,
  rdapExpiry,
} from '../src/health/domain-expiry'

const rdap = (date: string) => ({
  events: [
    { eventAction: 'registration', eventDate: '2020-01-01T00:00:00Z' },
    { eventAction: 'expiration', eventDate: date },
  ],
})
const okFetch = (body: unknown) => vi.fn(async () => ({ ok: true, status: 200, json: async () => body }))

describe('TM3 — nhắc gia hạn tên miền', () => {
  it('chuẩn hóa tên miền', () => {
    expect(normalizeDomain(' https://CuaHang.vn/ ')).toBe('cuahang.vn')
    expect(normalizeDomain('abc.com.vn')).toBe('abc.com.vn')
    expect(normalizeDomain('')).toBeNull()
    expect(normalizeDomain('localhost')).toBeNull()
    expect(normalizeDomain('a b.com')).toBeNull()
  })

  it('đọc ngày hết hạn từ RDAP', () => {
    expect(rdapExpiry(rdap('2027-01-04T10:00:00Z'))?.toISOString()).toBe('2027-01-04T10:00:00.000Z')
    expect(rdapExpiry({ events: [] })).toBeNull()
    expect(rdapExpiry(null)).toBeNull()
  })

  it('số ngày còn lại', () => {
    const now = new Date('2026-12-05T00:00:00Z')
    expect(daysLeft(new Date('2027-01-04T12:00:00Z'), now)).toBe(30)
    expect(daysLeft(new Date('2026-12-04T12:00:00Z'), now)).toBe(-1)
  })

  it('RDAP lỗi / không trả hạn → null (không báo nhầm)', async () => {
    expect(
      await lookupExpiry(
        'x.vn',
        vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
      ),
    ).toBeNull()
    expect(
      await lookupExpiry(
        'x.vn',
        vi.fn(async () => Promise.reject(new Error('mất mạng'))),
      ),
    ).toBeNull()
  })

  it('còn ≤ 30 ngày → thông báo Chủ cửa hàng, mỗi ngày 1 mã sự kiện; còn xa → không', async () => {
    const pool = { query: vi.fn(async () => ({ rowCount: 1, rows: [{ id: 'chu' }] })) }
    const notifications = { send: vi.fn(async () => 1) }
    const s = new DomainExpiryService(pool as never, notifications as never)
    const now = new Date('2026-12-05T03:00:00Z')

    expect(await s.check('cuahang.vn', now, okFetch(rdap('2027-03-01T00:00:00Z')))).toBe(0)
    expect(notifications.send).not.toHaveBeenCalled()
    expect(s.last?.daysLeft).toBe(85)

    expect(await s.check('cuahang.vn', now, okFetch(rdap('2026-12-20T00:00:00Z')))).toBe(1)
    expect(notifications.send).toHaveBeenCalledWith(
      pool,
      {
        template: 'system.domain_expiring',
        data: { domain: 'cuahang.vn', expiresAt: '2026-12-20T00:00:00.000Z', daysLeft: 14 },
        userIds: ['chu'],
      },
      'domain-expiry:cuahang.vn:2026-12-05',
    )
  })
})
