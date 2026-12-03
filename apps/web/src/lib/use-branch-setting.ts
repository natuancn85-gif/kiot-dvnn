import { useEffect, useState } from 'react'
import type { SettingDto } from '@kiot/api-client'
import type { SettingKey } from '@kiot/contracts'
import { api } from './api'
import { useSession } from './session'

const cache = new Map<string, Promise<SettingDto[]>>()

/** Đọc thiết lập theo chi nhánh đang làm (vd. `serial_tracking_enabled` — CR-035). Chưa tải xong / lỗi → `undefined`. */
export function useBranchSetting<T>(key: SettingKey): T | undefined {
  const { branchId } = useSession()
  const [v, setV] = useState<T | undefined>(undefined)
  useEffect(() => {
    if (!branchId) return setV(undefined)
    let p = cache.get(branchId)
    if (!p) {
      p = api
        .get<{ items: SettingDto[] }>('/api/v1/platform/settings', { scope: 'BRANCH', branchId })
        .then((r) => r.items)
      p.catch(() => cache.delete(branchId!))
      cache.set(branchId, p)
      // Thiết lập có thể vừa đổi ở trang Thiết lập — chỉ giữ đệm 1 phút.
      setTimeout(() => cache.delete(branchId!), 60_000)
    }
    let live = true
    p.then((items) => live && setV(items.find((i) => i.key === key)?.value as T | undefined)).catch(() =>
      live ? setV(undefined) : undefined,
    )
    return () => {
      live = false
    }
  }, [branchId, key])
  return v
}

/** Gọi sau khi lưu Thiết lập để màn hình khác đọc lại ngay. */
export const clearBranchSettingCache = () => cache.clear()
