/**
 * Giữ chắc hóa đơn offline trên app điện thoại (CR-052).
 * Hàng đợi chính vẫn ở IndexedDB (db.queue). Trong app iOS / Android, mỗi lần hàng đợi đổi, máy chép thêm các hóa đơn
 * CHƯA GỬI (+ số thứ tự máy) vào bộ nhớ riêng của app (Capacitor Preferences = UserDefaults / SharedPreferences) — hệ điều
 * hành không tự dọn vùng này như bộ đệm trình duyệt. Mở app mà IndexedDB mất hóa đơn → chép lại vào hàng đợi rồi gửi
 * như thường (máy chủ nhận theo client_uuid: gửi trùng → DUPLICATE, không thành 2 hóa đơn).
 * Trên trình duyệt: chỉ ghi số hóa đơn chưa gửi (trang quản lý trong app đọc để chặn đổi địa chỉ cửa hàng).
 */
import { isNativeApp } from '@kiot/api-client'
import { db, getMeta, type QueuedInvoice, setMeta } from './db'

export const QUEUE_BACKUP_KEY = 'kiot.pos.queueBackup'
export const UNSENT_KEY = 'kiot.pos.unsent'
const SEQ = 'deviceSeq'

interface PrefsPlugin {
  get(o: { key: string }): Promise<{ value: string | null }>
  set(o: { key: string; value: string }): Promise<void>
}
const prefs = (): PrefsPlugin | undefined =>
  isNativeApp()
    ? (globalThis as { Capacitor?: { Plugins?: { Preferences?: PrefsPlugin } } }).Capacitor?.Plugins
        ?.Preferences
    : undefined

interface Backup {
  seq: string | null
  items: QueuedInvoice[]
}

let chain: Promise<void> = Promise.resolve()

/** Chép hàng đợi chưa gửi ra bộ nhớ riêng của app (lần gọi nối tiếp nhau, lần sau luôn ghi bản mới nhất). */
export function backupQueue(): Promise<void> {
  chain = chain.then(writeBackup, writeBackup)
  return chain
}

async function writeBackup(): Promise<void> {
  try {
    const items = await db.queue.where('status').anyOf('PENDING', 'SENDING').toArray()
    try {
      localStorage.setItem(UNSENT_KEY, String(items.length))
    } catch {
      /* bỏ qua */
    }
    const p = prefs()
    if (!p) return
    const b: Backup = { seq: await getMeta(SEQ), items }
    await p.set({ key: QUEUE_BACKUP_KEY, value: JSON.stringify(b) })
  } catch {
    /* bản sao chỉ là lớp dự phòng — lỗi không chặn bán hàng */
  }
}

/** Mở app: hóa đơn chưa gửi có trong bản sao mà IndexedDB không còn → chép lại. Trả số hóa đơn đã khôi phục. */
export async function restoreQueue(): Promise<number> {
  const p = prefs()
  if (!p) return 0
  let b: Backup
  try {
    const { value } = await p.get({ key: QUEUE_BACKUP_KEY })
    if (!value) return 0
    b = JSON.parse(value) as Backup
  } catch {
    return 0
  }
  return db.transaction('rw', db.queue, db.meta, async () => {
    let n = 0
    for (const it of b.items ?? []) {
      if (await db.queue.get(it.id)) continue
      // Mã HDO trùng (không nên xảy ra) → bỏ qua, không làm hỏng hàng đợi đang có.
      if (await db.queue.where('code').equals(it.code).first()) continue
      await db.queue.put({ ...it, status: 'PENDING' })
      n++
    }
    // Số thứ tự máy không bao giờ lùi (QĐ-08).
    const cur = Number.parseInt((await getMeta(SEQ)) ?? '0', 10)
    const saved = Number.parseInt(b.seq ?? '0', 10)
    if (saved > cur) await setMeta(SEQ, String(saved))
    return n
  })
}

/** Xin trình duyệt / app giữ IndexedDB lâu dài (không tự xóa khi máy thiếu dung lượng). */
export async function askPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted()))
      await navigator.storage.persist()
  } catch {
    /* trình duyệt không hỗ trợ */
  }
}

/** Mọi thay đổi hàng đợi (thêm / gửi xong / lỗi) → cập nhật bản sao. */
export function watchQueue(): void {
  const schedule = () => {
    // hook chạy trong giao dịch Dexie → ghi bản sao sau khi giao dịch xong
    setTimeout(() => void backupQueue(), 0)
  }
  db.queue.hook('creating', schedule)
  db.queue.hook('updating', schedule)
  db.queue.hook('deleting', schedule)
}
