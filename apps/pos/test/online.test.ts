import { describe, expect, it } from 'vitest'
import { durationText, netLabel, netSinceText, nextSince, serverClockWarning } from '../src/online'
import { ensurePersistentStorage, resetPersistCache } from '../src/storage'

describe('Trạng thái kết nối máy bán (TM1)', () => {
  it('mốc mất kết nối giữ nguyên khi vẫn mất, xóa khi có lại', () => {
    expect(nextSince(null, false, 100)).toBe(100)
    expect(nextSince(100, false, 500)).toBe(100)
    expect(nextSince(100, true, 500)).toBeNull()
  })

  it('chữ thời gian', () => {
    expect(durationText(30_000)).toBe('vừa xong')
    expect(durationText(25 * 60_000)).toBe('25 phút')
    expect(durationText(120 * 60_000)).toBe('2 giờ')
    expect(durationText(125 * 60_000)).toBe('2 giờ 5 phút')
    expect(durationText(52 * 3600_000)).toBe('2 ngày 4 giờ')
    expect(durationText(48 * 3600_000)).toBe('2 ngày')
  })

  it('phân biệt mất mạng / không tới được máy chủ + thời gian mất kết nối', () => {
    const now = 10 * 60_000
    expect(netLabel({ online: true, reason: null })).toBe('Có mạng')
    expect(netLabel({ online: false, reason: 'NO_NETWORK' })).toBe('Mất mạng')
    expect(netLabel({ online: false, reason: 'SERVER_DOWN' })).toBe('Không tới được máy chủ')
    expect(netSinceText({ online: false, since: 0 }, now)).toBe('10 phút')
    expect(netSinceText({ online: false, since: null }, now)).toBeNull()
    expect(netSinceText({ online: true, since: null }, now)).toBeNull()
  })

  it('cảnh báo giờ máy chủ chỉ khi máy chủ báo sai giờ', () => {
    expect(serverClockWarning(null)).toBeNull()
    expect(serverClockWarning({ ok: true, offsetMs: 1000 })).toBeNull()
    expect(serverClockWarning({ ok: null, offsetMs: null })).toBeNull()
    expect(serverClockWarning({ ok: false, offsetMs: 3 * 3600_000 })).toMatch(/chậm 3 giờ/)
    expect(serverClockWarning({ ok: false, offsetMs: -10 * 60_000 })).toMatch(/nhanh 10 phút/)
  })
})

describe('Giữ dữ liệu máy bán bền (TM1)', () => {
  const nav = (persisted: boolean, grant: boolean) =>
    ({
      storage: { persisted: async () => persisted, persist: async () => grant },
    }) as unknown as Navigator
  it('đã bền → true; xin được → true; bị từ chối → false; không hỗ trợ → null', async () => {
    resetPersistCache()
    expect(await ensurePersistentStorage(nav(true, false))).toBe(true)
    resetPersistCache()
    expect(await ensurePersistentStorage(nav(false, true))).toBe(true)
    resetPersistCache()
    expect(await ensurePersistentStorage(nav(false, false))).toBe(false)
    resetPersistCache()
    expect(await ensurePersistentStorage({} as Navigator)).toBeNull()
    resetPersistCache()
  })
})
