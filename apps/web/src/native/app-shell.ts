/**
 * Khung app điện thoại (CR-052). Trong app, giao diện nằm sẵn trong máy: trang quản lý ở gốc `/`, màn hình bán hàng ở
 * `/pos/index.html`. Máy chủ nội bộ của app trả `index.html` gốc cho mọi đường dẫn không có đuôi tệp → trang quản lý
 * chuyển tiếp `/pos…` sang màn hình bán hàng, và mở lại đúng phần (quản lý / bán hàng) dùng lần trước.
 */
import { isNativeApp, serverBase, setServerBase } from '@kiot/api-client'

/** Phần dùng lần trước: 'pos' | 'web' (máy bán ghi 'pos' khi mở). */
export const LAST_APP_KEY = 'kiot.app.last'
/** Số hóa đơn offline chưa gửi — máy bán ghi (apps/pos/src/native-store.ts). */
export const UNSENT_KEY = 'kiot.pos.unsent'
/** Bản sao hàng đợi hóa đơn offline trong bộ nhớ riêng của app (Preferences) — máy bán ghi. */
export const QUEUE_BACKUP_KEY = 'kiot.pos.queueBackup'
export const POS_ENTRY = '/pos/index.html'

const ls = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) localStorage.removeItem(k)
      else localStorage.setItem(k, v)
    } catch {
      /* bỏ qua */
    }
  },
}

/**
 * Gọi trước khi dựng trang quản lý. Trả true nếu đã chuyển sang trang khác (không dựng nữa).
 * - `/pos`, `/pos/#vao=…` (nút "Bán hàng") → màn hình bán hàng, giữ phần sau dấu #.
 * - `/?quan-ly=1` (nút "Trang quản lý" trên máy bán) → ở lại trang quản lý, nhớ lựa chọn.
 * - mở app (`/`) mà lần trước đang bán hàng → vào thẳng màn hình bán hàng.
 */
export function nativeRedirect(
  loc: Pick<Location, 'pathname' | 'search' | 'hash'> = window.location,
  go: (url: string) => void = (url) => window.location.replace(url),
): boolean {
  if (!isNativeApp()) return false
  const { pathname, search, hash } = loc
  if (pathname === '/pos' || pathname.startsWith('/pos/')) {
    go(POS_ENTRY + hash)
    return true
  }
  const q = new URLSearchParams(search)
  if (q.has('quan-ly')) {
    ls.set(LAST_APP_KEY, 'web')
    q.delete('quan-ly')
    const rest = q.toString()
    window.history.replaceState(null, '', pathname + (rest ? `?${rest}` : '') + hash)
    return false
  }
  if (pathname === '/' && !q.has('doi-dia-chi') && serverBase() && ls.get(LAST_APP_KEY) === 'pos') {
    go(POS_ENTRY)
    return true
  }
  return false
}

interface PrefsPlugin {
  remove(o: { key: string }): Promise<void>
}
const prefs = (): PrefsPlugin | undefined =>
  (globalThis as { Capacitor?: { Plugins?: { Preferences?: PrefsPlugin } } }).Capacitor?.Plugins?.Preferences

/**
 * Lưu địa chỉ cửa hàng. Đổi sang máy chủ KHÁC: chặn khi máy bán còn hóa đơn offline chưa gửi (gửi nhầm cửa hàng);
 * được đổi thì đăng xuất cả 2 phần và xóa dữ liệu đệm của máy bán (danh mục của cửa hàng cũ).
 * Trả câu lỗi, hoặc null khi đã lưu.
 */
export async function changeServer(url: string): Promise<string | null> {
  const old = serverBase()
  if (old && old !== url) {
    const unsent = Number.parseInt(ls.get(UNSENT_KEY) ?? '0', 10)
    if (unsent > 0)
      return `Máy bán còn ${unsent} hóa đơn offline chưa gửi về ${old}. Mở Bán hàng, chờ gửi xong rồi mới đổi địa chỉ.`
    for (const app of ['kiot.web', 'kiot.pos'])
      for (const k of ['access', 'refresh', 'branch', 'device']) ls.set(`${app}.${k}`, null)
    ls.set('kiot.pos.deviceCode', null)
    ls.set(LAST_APP_KEY, null)
    await prefs()
      ?.remove({ key: QUEUE_BACKUP_KEY })
      .catch(() => {})
    await new Promise<void>((done) => {
      const r = indexedDB.deleteDatabase('kiot-pos')
      r.onsuccess = r.onerror = r.onblocked = () => done()
    })
  }
  setServerBase(url)
  return null
}
