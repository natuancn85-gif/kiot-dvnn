import { customType } from 'drizzle-orm/pg-core'

/** Mốc đồng bộ PostgreSQL (xid8) — đọc/ghi dạng chuỗi. Gán bằng trigger bump_sync_txid. */
export const xid8 = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'xid8'
  },
})
