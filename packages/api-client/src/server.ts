/**
 * Địa chỉ máy chủ cho app điện thoại (iOS / Android — Capacitor, CR-052).
 * - Trên trình duyệt: giao diện và API cùng địa chỉ (Caddy chuyển /api) → tiền tố rỗng, như cũ.
 * - Trong app: giao diện nằm sẵn trong app (https://localhost hoặc capacitor://localhost), API ở máy chủ cửa hàng
 *   → tiền tố = địa chỉ người dùng nhập lần đầu mở app (lưu localStorage, trang quản lý và máy bán dùng chung).
 */
const KEY = 'kiot.server'

interface CapacitorGlobal {
  isNativePlatform?: () => boolean
  getPlatform?: () => string
}

/** Đang chạy trong app iOS / Android (Capacitor gắn `window.Capacitor` trước khi trang chạy). */
export function isNativeApp(): boolean {
  const c = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor
  return !!c?.isNativePlatform?.()
}

/** Chuẩn hóa địa chỉ người dùng gõ: thêm https://, bỏ "/" cuối và đường dẫn. Sai → null. */
export function normalizeServer(input: string): string | null {
  let s = input.trim()
  if (!s) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (!u.hostname) return null
    return `${u.protocol}//${u.host}`
  } catch {
    return null
  }
}

/** Tiền tố gọi API: '' trên trình duyệt; địa chỉ cửa hàng trong app. */
export function serverBase(): string {
  if (!isNativeApp()) return ''
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function setServerBase(url: string | null): void {
  try {
    if (url) localStorage.setItem(KEY, url)
    else localStorage.removeItem(KEY)
  } catch {
    /* bỏ qua */
  }
}
