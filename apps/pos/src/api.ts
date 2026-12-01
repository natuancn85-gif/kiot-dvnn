import { ApiClient, browserStore } from '@kiot/api-client'
import { timedFetch } from './clock'

/** Client API của máy bán: mỗi lần gọi đo lệch đồng hồ (12 §6.3). */
export const api = new ApiClient({ store: browserStore('kiot.pos'), fetch: timedFetch })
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
