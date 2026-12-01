/**
 * Đồng bộ danh mục xuống máy (12 §6.5): lần đầu tải toàn bộ, sau đó chỉ phần thay đổi từ mốc.
 * Mở phiên (máy chủ chốt mốc trên) → mỗi bảng tải theo trang tới hết (tombstone áp trước dòng) → finish → lưu mốc mới.
 * Đứt giữa chừng → không lưu mốc → lần sau tải lại từ mốc cũ (dòng trùng ghi đè).
 */
import { api } from './api'
import { type CatalogRow, db, getMeta, setMeta } from './db'
import { bumpSeq } from './offline'

interface SessionDto {
  sessionId: string
  branchId: string
  lowerTxid: string
  upperTxid: string
  entities: string[]
  deviceCode?: string
  lastDeviceSeq?: number
}
interface ChangesDto {
  entity: string
  keyColumns: string[]
  items: Record<string, unknown>[]
  tombstones: { key: Record<string, unknown>; txid: string }[]
  nextCursor: string | null
}

export const rowKey = (entity: string, keyColumns: string[], row: Record<string, unknown>): string =>
  `${entity}|${keyColumns.map((k) => String(row[k])).join('|')}`

const MARK = 'catalogTxid'
const MARK_BRANCH = 'catalogBranch'

export interface SyncResult {
  changed: number
  upperTxid: string
}

let running: Promise<SyncResult> | null = null

/** Đồng bộ 1 lượt (gọi chồng nhau → dùng chung lượt đang chạy). */
export function syncCatalog(branchId: string): Promise<SyncResult> {
  running ??= run(branchId).finally(() => {
    running = null
  })
  return running
}

async function run(branchId: string): Promise<SyncResult> {
  // Máy đổi sang chi nhánh khác (đăng ký lại) → xóa đệm, tải lại toàn bộ.
  if ((await getMeta(MARK_BRANCH)) !== branchId) {
    await db.rows.clear()
    await setMeta(MARK, null)
    await setMeta(MARK_BRANCH, branchId)
  }
  const from = await getMeta(MARK)
  const s = await api.post<SessionDto>('/api/v1/sync/sessions', from ? { fromTxid: from } : {})
  // S19: mã máy + số hóa đơn offline lớn nhất máy chủ đã nhận → đánh số HDO tiếp, không trùng.
  if (s.deviceCode) await setMeta('deviceCode', s.deviceCode)
  if (s.lastDeviceSeq !== undefined) await bumpSeq(s.lastDeviceSeq)
  let changed = 0
  for (const entity of s.entities) {
    let cursor: string | null = null
    do {
      const page: ChangesDto = await api.get<ChangesDto>(`/api/v1/sync/sessions/${s.sessionId}/changes`, {
        entity,
        cursor: cursor ?? undefined,
        limit: 1000,
      })
      if (page.tombstones.length)
        await db.rows.bulkDelete(page.tombstones.map((t) => rowKey(entity, page.keyColumns, t.key)))
      if (page.items.length)
        await db.rows.bulkPut(
          page.items.map((data): CatalogRow => ({ k: rowKey(entity, page.keyColumns, data), entity, data })),
        )
      changed += page.items.length + page.tombstones.length
      cursor = page.nextCursor
    } while (cursor)
  }
  await api.post(`/api/v1/sync/sessions/${s.sessionId}/finish`)
  await setMeta(MARK, s.upperTxid)
  return { changed, upperTxid: s.upperTxid }
}

export const catalogMark = () => getMeta(MARK)
