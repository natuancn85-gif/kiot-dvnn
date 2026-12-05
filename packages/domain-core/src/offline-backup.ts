/**
 * File dự phòng hóa đơn chờ gửi (TM1): máy bán lưu ra file (USB / Zalo / email) khi máy chủ tắt lâu hoặc máy sắp hỏng;
 * quản lý nhập file ở trang "Hóa đơn offline" → máy chủ nhận như chính máy đó gửi (chống trùng theo client_uuid).
 * Dùng chung cho máy bán (tạo) và trang quản lý (đọc).
 */
export const OFFLINE_BACKUP_KIND = 'kiot-offline-backup'
export const OFFLINE_BACKUP_VERSION = 1
/** Số hóa đơn tối đa mỗi lần gửi (khớp ArrayMaxSize của API). */
export const OFFLINE_BACKUP_CHUNK = 50

export interface OfflineBackup {
  kind: typeof OFFLINE_BACKUP_KIND
  version: number
  exportedAt: string
  deviceId: string
  deviceCode: string
  branchId: string | null
  /** Nguyên thân hóa đơn như máy gửi `POST /sync/offline-invoices`, theo deviceSeq tăng dần. */
  items: Record<string, unknown>[]
}

const seqOf = (x: Record<string, unknown>) => (typeof x.deviceSeq === 'number' ? x.deviceSeq : 0)

export function buildOfflineBackup(o: {
  deviceId: string
  deviceCode: string
  branchId: string | null
  items: Record<string, unknown>[]
  now?: Date
}): OfflineBackup {
  return {
    kind: OFFLINE_BACKUP_KIND,
    version: OFFLINE_BACKUP_VERSION,
    exportedAt: (o.now ?? new Date()).toISOString(),
    deviceId: o.deviceId,
    deviceCode: o.deviceCode,
    branchId: o.branchId,
    items: [...o.items].sort((a, b) => seqOf(a) - seqOf(b)),
  }
}

/** Tên file gợi ý: hoa-don-cho-<mã máy>-<ngày giờ>.json */
export function offlineBackupFileName(b: Pick<OfflineBackup, 'deviceCode' | 'exportedAt'>): string {
  const t = b.exportedAt.replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
  return `hoa-don-cho-${b.deviceCode}-${t}.json`
}

/** Đọc file — sai định dạng → ném lỗi có câu tiếng Việt để hiện cho người dùng. */
export function parseOfflineBackup(text: string): OfflineBackup {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    throw new Error('File không đúng định dạng (không phải file dự phòng hóa đơn)')
  }
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  if (o.kind !== OFFLINE_BACKUP_KIND) throw new Error('Không phải file dự phòng hóa đơn của máy bán')
  if (typeof o.version !== 'number' || o.version > OFFLINE_BACKUP_VERSION)
    throw new Error('File tạo từ phiên bản mới hơn — cập nhật phần mềm rồi nhập lại')
  if (typeof o.deviceId !== 'string' || typeof o.deviceCode !== 'string')
    throw new Error('File thiếu thông tin máy bán')
  if (!Array.isArray(o.items) || o.items.some((x) => !x || typeof x !== 'object'))
    throw new Error('File thiếu danh sách hóa đơn')
  const items = o.items as Record<string, unknown>[]
  const prefix = `HDO-${o.deviceCode}-`
  if (items.some((x) => typeof x.code !== 'string' || !x.code.startsWith(prefix)))
    throw new Error(`File có hóa đơn không thuộc máy ${o.deviceCode}`)
  return {
    kind: OFFLINE_BACKUP_KIND,
    version: o.version,
    exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '',
    deviceId: o.deviceId,
    deviceCode: o.deviceCode,
    branchId: typeof o.branchId === 'string' ? o.branchId : null,
    items: [...items].sort((a, b) => seqOf(a) - seqOf(b)),
  }
}

/** Chia lô gửi (giữ thứ tự deviceSeq). */
export function chunkOfflineBackup<T>(items: T[], size = OFFLINE_BACKUP_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
