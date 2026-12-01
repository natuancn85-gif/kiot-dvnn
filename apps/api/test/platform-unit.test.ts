import { describe, expect, it } from 'vitest'
import { isWithinAccessWindows, vnClock } from '../src/modules/platform/auth/access-window'
import { signJwt, verifyJwt } from '../src/modules/platform/auth/jwt'
import { open, seal } from '../src/modules/platform/auth/secrets'
import { base32Decode, base32Encode, totpAt, verifyTotp } from '../src/modules/platform/auth/totp'
import { daysBetween, formatDeviceCode, formatDocCode } from '../src/modules/platform/engine/providers'
import { decodeCursor, encodeCursor, pageLimit } from '../src/modules/platform/common/pagination'
import { toErrorBody } from '../src/modules/platform/common/error.filter'
import { DomainError, SETTING_DEFS, validateSettingValue } from '@kiot/contracts'

describe('JWT', () => {
  it('ký / kiểm / hết hạn / sai khóa', () => {
    const t = signJwt({ sub: 'u', sid: 's', iat: 100, exp: 200 }, 'k')
    expect(verifyJwt(t, 'k', 150)?.sub).toBe('u')
    expect(verifyJwt(t, 'k', 200)).toBeNull()
    expect(verifyJwt(t, 'khac', 150)).toBeNull()
    expect(verifyJwt(t.replace(/\.[^.]+$/, '.x'), 'k', 150)).toBeNull()
    expect(verifyJwt('a.b', 'k', 150)).toBeNull()
  })
})

describe('TOTP RFC 6238', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'))
  it('vector chuẩn (T=59 → 287082, T=1111111109 → 081804)', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(base32Decode(secret).toString()).toBe('12345678901234567890')
    expect(totpAt(secret, 1)).toBe('287082')
    expect(totpAt(secret, 37037036)).toBe('081804')
  })
  it('chấp nhận lệch ±1 bước, không hơn', () => {
    const now = 1_700_000_000_000
    const step = Math.trunc(now / 30_000)
    expect(verifyTotp(secret, totpAt(secret, step - 1), now)).toBe(true)
    expect(verifyTotp(secret, totpAt(secret, step + 1), now)).toBe(true)
    expect(verifyTotp(secret, totpAt(secret, step + 2), now)).toBe(false)
    expect(verifyTotp(secret, '12345', now)).toBe(false)
  })
  it('mã hóa bí mật 2 chiều', () => {
    const s = seal('ABC')
    expect(s).not.toContain('ABC')
    expect(open(s)).toBe('ABC')
  })
})

describe('Khung giờ truy cập', () => {
  // 2026-11-30 là Thứ Hai. 02:00Z = 09:00 giờ VN.
  const mon9 = new Date('2026-11-30T02:00:00Z')
  it('giờ Việt Nam + thứ', () => {
    expect(vnClock(mon9)).toEqual({ weekday: 1, time: '09:00:00' })
    expect(vnClock(new Date('2026-11-29T17:30:00Z'))).toEqual({ weekday: 1, time: '00:30:00' })
  })
  it('không có khung = toàn thời gian; trong / ngoài khung; khung qua nửa đêm', () => {
    expect(isWithinAccessWindows([], mon9)).toBe(true)
    expect(isWithinAccessWindows([{ weekday: 1, start: '08:00', end: '17:00' }], mon9)).toBe(true)
    expect(isWithinAccessWindows([{ weekday: 2, start: '08:00', end: '17:00' }], mon9)).toBe(false)
    expect(isWithinAccessWindows([{ weekday: 1, start: '09:00:01', end: '17:00' }], mon9)).toBe(false)
    // CN 22:00 → T2 02:00; lúc T2 00:30 được, T2 09:00 không.
    const night = [{ weekday: 7, start: '22:00', end: '02:00' }]
    expect(isWithinAccessWindows(night, new Date('2026-11-29T17:30:00Z'))).toBe(true)
    expect(isWithinAccessWindows(night, mon9)).toBe(false)
  })
})

describe('Mã chứng từ', () => {
  const now = new Date('2026-11-29T10:00:00Z')
  it('tuần tự / thời gian / ngẫu nhiên', () => {
    expect(formatDocCode('HD', 123n, 'SEQUENTIAL', now)).toBe('HD000123')
    expect(formatDocCode('PN', 7n, 'TIME', now)).toBe('PN261129000007')
    const r = formatDocCode('HD', 33n, 'RANDOM', now)
    expect(r).toMatch(/^HD[2-9A-HJ-NP-Z]{6}33$/) // 33 = 1·32 + 1 → "33" (bảng chữ: 2=0, 3=1)
    expect(formatDeviceCode(1n)).toBe('M001')
    expect(formatDeviceCode(12345n)).toBe('M12345')
  })
  it('ngẫu nhiên: phần đuôi duy nhất nên không trùng dù phần ngẫu nhiên trùng', () => {
    const set = new Set(
      Array.from({ length: 2000 }, (_, i) => formatDocCode('HD', BigInt(i + 1), 'RANDOM', now)),
    )
    expect(set.size).toBe(2000)
  })
  it('đếm ngày theo ngày kinh doanh', () => {
    expect(daysBetween('2026-11-21', '2026-11-29')).toBe(8)
    expect(daysBetween('2026-11-29', '2026-11-29')).toBe(0)
  })
})

describe('Tiện ích', () => {
  it('phân trang', () => {
    expect(pageLimit(undefined)).toBe(50)
    expect(pageLimit('500')).toBe(100)
    expect(() => pageLimit('0')).toThrow(DomainError)
    expect(decodeCursor(encodeCursor({ id: 'x' }))).toEqual({ id: 'x' })
    expect(() => decodeCursor('%%%')).toThrow(DomainError)
  })
  it('lỗi → ErrorBody', () => {
    expect(toErrorBody(new DomainError('STOCK_INSUFFICIENT', 'Hết hàng'))).toEqual({
      status: 422,
      body: { code: 'STOCK_INSUFFICIENT', message: 'Hết hàng', details: undefined },
    })
    expect(toErrorBody(Object.assign(new Error('dup'), { code: '23505', constraint: 'x' })).body.code).toBe(
      'DUPLICATE_VALUE',
    )
    expect(toErrorBody(new Error('boom')).status).toBe(500)
  })
  it('kiểm giá trị thiết lập theo kiểu', () => {
    expect(validateSettingValue('vat_enabled', true)).toBeUndefined()
    expect(validateSettingValue('vat_enabled', 'true')).toBeDefined()
    expect(validateSettingValue('return_days', 1.5)).toBeDefined()
    expect(validateSettingValue('cash_rounding', 'HUNDRED')).toBeUndefined()
    expect(Object.keys(SETTING_DEFS)).toContain('period_lock_monthly')
  })
})
