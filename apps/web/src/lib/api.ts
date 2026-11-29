import { ApiClient, browserStore } from '@kiot/api-client'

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
  store: browserStore('kiot.web'),
  onAuthLost: () => lost.forEach((f) => f()),
})
