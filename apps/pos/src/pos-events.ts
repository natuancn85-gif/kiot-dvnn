/**
 * CR-063: báo máy chủ việc "in tạm tính" — in, in rồi bỏ giỏ hàng, in rồi lập hóa đơn thấp hơn số đã in (hai việc sau báo Chủ
 * cửa hàng). Mất mạng → giữ trong máy, gửi lại ở lần báo sau / lần mở máy sau.
 */
import { api } from './api'

export interface PosEvent {
  id: string
  kind: 'PROVISIONAL_PRINT' | 'CART_DISCARDED' | 'PAID_LESS'
  total: string
  finalTotal?: string | null
  invoiceCode?: string | null
  lines?: { code: string; name: string; qty: string }[]
}

const KEY = 'kiot.pos.pendingEvents'
const read = (): PosEvent[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as PosEvent[]
  } catch {
    return []
  }
}
const write = (list: PosEvent[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(-200)))
  } catch {
    // bộ nhớ máy đầy — bỏ qua
  }
}

let busy = false
/** Gửi các việc đang chờ (theo thứ tự); dừng ở việc đầu tiên gửi không được. */
export async function flushPosEvents(): Promise<void> {
  if (busy) return
  busy = true
  try {
    for (;;) {
      const list = read()
      const e = list[0]
      if (!e) return
      try {
        await api.post('/api/v1/sales/pos-events', e)
      } catch (err) {
        // Lỗi mạng: để lần sau. Máy chủ từ chối (dữ liệu sai / hết quyền): bỏ để không kẹt hàng đợi.
        const code = (err as { code?: string }).code
        if (!code || code === 'NETWORK_ERROR') return
      }
      write(read().filter((x) => x.id !== e.id))
    }
  } finally {
    busy = false
  }
}

export function posEvent(e: Omit<PosEvent, 'id'>): void {
  write([...read(), { ...e, id: crypto.randomUUID() }])
  void flushPosEvents()
}
