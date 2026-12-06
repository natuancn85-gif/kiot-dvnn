import { ApiClient, browserStore, serverBase } from '@kiot/api-client'
import { timedFetch } from './clock'

/** Client API của máy bán: mỗi lần gọi đo lệch đồng hồ (12 §6.3). */
export const api = new ApiClient({
  // App điện thoại: API ở máy chủ cửa hàng (CR-052); trình duyệt: cùng địa chỉ.
  baseUrl: serverBase(),
  store: browserStore('kiot.pos'),
  fetch: timedFetch,
})
const DEVICE_CODE = 'kiot.pos.deviceCode'
export const savedDeviceCode = () => {
  try {
    return localStorage.getItem(DEVICE_CODE) ?? ''
  } catch {
    return ''
  }
}
export const saveDeviceCode = (c: string) => {
  try {
    localStorage.setItem(DEVICE_CODE, c)
  } catch {
    /* bỏ qua */
  }
}

/**
 * Mã cài đặt của máy bán (KV01): do máy tự sinh 1 lần, lưu trên trình duyệt. Máy chủ dùng mã này tự đăng ký máy bán
 * (mã M… tự đánh số) — người dùng không phải khai báo mã máy.
 */
const INSTALL_ID = 'kiot.pos.installId'
export const installId = (): string => {
  try {
    let v = localStorage.getItem(INSTALL_ID)
    if (!v) {
      v = crypto.randomUUID()
      localStorage.setItem(INSTALL_ID, v)
    }
    return v
  } catch {
    return crypto.randomUUID()
  }
}
/** Tên máy khi tự đăng ký lần đầu (hiện ở Thiết lập → Máy bán). */
export const deviceName = (): string => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const os = /iPhone|iPad/.test(ua)
    ? 'iPad/iPhone'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac/.test(ua)
        ? 'Mac'
        : /Windows/.test(ua)
          ? 'Windows'
          : 'Máy'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return `Máy bán ${os}${br ? ' ' + br : ''}`
}
