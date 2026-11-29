import { ApiClient, browserStore } from '@kiot/api-client'

export const api = new ApiClient({ store: browserStore('kiot.pos') })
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
