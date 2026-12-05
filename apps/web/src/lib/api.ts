import { ApiClient, browserStore, serverBase } from '@kiot/api-client'

type Listener = () => void
const lost = new Set<Listener>()
/** Đăng ký nghe "mất phiên" (token hết hạn không làm mới được / bị đăng xuất do đổi quyền). */
export const onAuthLost = (fn: Listener) => {
  lost.add(fn)
  return () => {
    lost.delete(fn)
  }
}

export const api = new ApiClient({
  // App điện thoại: API ở máy chủ cửa hàng (CR-052); trình duyệt: cùng địa chỉ.
  baseUrl: serverBase(),
  store: browserStore('kiot.web'),
  onAuthLost: () => lost.forEach((f) => f()),
})
