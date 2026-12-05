// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { isNativeApp, normalizeServer, serverBase, setServerBase } from '../src/server'

const g = globalThis as { Capacitor?: unknown }
afterEach(() => {
  delete g.Capacitor
  localStorage.clear()
})

describe('Địa chỉ cửa hàng cho app điện thoại (CR-052)', () => {
  it('chuẩn hóa địa chỉ gõ tay', () => {
    expect(normalizeServer('quanly.cuahang.vn')).toBe('https://quanly.cuahang.vn')
    expect(normalizeServer('  https://quanly.cuahang.vn/dang-nhap?x=1 ')).toBe('https://quanly.cuahang.vn')
    expect(normalizeServer('http://may-chu.local:8080/')).toBe('http://may-chu.local:8080')
    expect(normalizeServer('')).toBeNull()
    expect(normalizeServer('ftp://a.b')).toBeNull()
    expect(normalizeServer('https://')).toBeNull()
  })

  it('trình duyệt: luôn gọi API cùng địa chỉ, kể cả khi localStorage có địa chỉ', () => {
    setServerBase('https://a.vn')
    expect(isNativeApp()).toBe(false)
    expect(serverBase()).toBe('')
  })

  it('trong app: dùng địa chỉ đã lưu', () => {
    g.Capacitor = { isNativePlatform: () => true }
    expect(serverBase()).toBe('')
    setServerBase('https://a.vn')
    expect(serverBase()).toBe('https://a.vn')
    setServerBase(null)
    expect(serverBase()).toBe('')
  })
})
