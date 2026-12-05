/**
 * TM1: xin trình duyệt giữ dữ liệu máy bán bền (hàng đợi hóa đơn chờ gửi, danh mục đệm) — không tự xóa khi máy đầy ổ
 * hoặc dọn dẹp. Trình duyệt có thể từ chối (tab thường, chưa cài app) → máy bán nhắc "Cài app" và lưu file dự phòng.
 */
import { useEffect, useState } from 'react'

/** true = đã giữ bền; false = trình duyệt từ chối; null = trình duyệt không hỗ trợ. */
export type PersistState = boolean | null

let cached: Promise<PersistState> | null = null

export function ensurePersistentStorage(
  nav: Navigator | undefined = globalThis.navigator,
): Promise<PersistState> {
  cached ??= (async () => {
    const st = nav?.storage
    if (!st?.persist || !st.persisted) return null
    try {
      if (await st.persisted()) return true
      return await st.persist()
    } catch {
      return null
    }
  })()
  return cached
}

/** Cho test. */
export function resetPersistCache(): void {
  cached = null
}

export function usePersistentStorage(): PersistState | undefined {
  const [v, setV] = useState<PersistState | undefined>(undefined)
  useEffect(() => {
    let stop = false
    void ensurePersistentStorage().then((x) => !stop && setV(x))
    return () => {
      stop = true
    }
  }, [])
  return v
}
