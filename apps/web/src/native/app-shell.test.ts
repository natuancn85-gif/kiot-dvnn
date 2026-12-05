// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serverBase, setServerBase } from '@kiot/api-client'
import { LAST_APP_KEY, UNSENT_KEY, changeServer, nativeRedirect } from './app-shell'

const g = globalThis as { Capacitor?: unknown }
let replaced: string[] = []

beforeEach(() => {
  g.Capacitor = { isNativePlatform: () => true }
  replaced = []
})
afterEach(() => {
  delete g.Capacitor
  localStorage.clear()
  vi.restoreAllMocks()
})

const loc = (pathname: string, search = '', hash = '') => ({ pathname, search, hash })
const go = (u: string) => void replaced.push(u)

describe('Khung app điện thoại (CR-052)', () => {
  it('trình duyệt thường: không chuyển trang', () => {
    delete g.Capacitor
    expect(nativeRedirect(loc('/pos/', '', '#vao=x'), go)).toBe(false)
    expect(replaced).toEqual([])
  })

  it('nút "Bán hàng" (/pos/#vao=…) → màn hình bán hàng trong app, giữ vé', () => {
    expect(nativeRedirect(loc('/pos/', '', '#vao=abc&cn=1'), go)).toBe(true)
    expect(replaced).toEqual(['/pos/index.html#vao=abc&cn=1'])
  })

  it('mở app: lần trước bán hàng → vào thẳng bán hàng; "Trang quản lý" → ở lại và nhớ', () => {
    setServerBase('https://a.vn')
    localStorage.setItem(LAST_APP_KEY, 'pos')
    expect(nativeRedirect(loc('/'), go)).toBe(true)
    expect(replaced).toEqual(['/pos/index.html'])
    expect(nativeRedirect(loc('/', '?quan-ly=1'), go)).toBe(false)
    expect(localStorage.getItem(LAST_APP_KEY)).toBe('web')
  })

  it('chưa có địa chỉ cửa hàng → không vào bán hàng (phải nhập địa chỉ trước)', () => {
    localStorage.setItem(LAST_APP_KEY, 'pos')
    expect(nativeRedirect(loc('/'), go)).toBe(false)
  })

  it('đổi sang cửa hàng khác bị chặn khi còn hóa đơn offline chưa gửi', async () => {
    setServerBase('https://a.vn')
    localStorage.setItem(UNSENT_KEY, '2')
    expect(await changeServer('https://b.vn')).toMatch(/2 hóa đơn offline/)
    expect(serverBase()).toBe('https://a.vn')
  })

  it('đổi sang cửa hàng khác: đăng xuất cả 2 phần, lưu địa chỉ mới', async () => {
    setServerBase('https://a.vn')
    localStorage.setItem('kiot.web.access', 't')
    localStorage.setItem('kiot.pos.refresh', 'r')
    localStorage.setItem('kiot.pos.installId', 'giu-lai')
    const del = vi.fn((_name: string) => {
      const r = {} as IDBOpenDBRequest
      queueMicrotask(() => r.onsuccess?.(new Event('success')))
      return r
    })
    vi.stubGlobal('indexedDB', { deleteDatabase: del })
    expect(await changeServer('https://b.vn')).toBeNull()
    expect(serverBase()).toBe('https://b.vn')
    expect(localStorage.getItem('kiot.web.access')).toBeNull()
    expect(localStorage.getItem('kiot.pos.refresh')).toBeNull()
    expect(localStorage.getItem('kiot.pos.installId')).toBe('giu-lai')
    expect(del).toHaveBeenCalledWith('kiot-pos')
    vi.unstubAllGlobals()
  })
})
