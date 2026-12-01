import { bigint, jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'

/** Bảng cha phân vùng theo tháng (drizzle-kit pull không đọc bảng phân vùng) — khớp 0001_init.sql. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigint('id', { mode: 'number' }).generatedAlwaysAsIdentity(),
    at: timestamp('at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    userId: uuid('user_id'),
    branchId: uuid('branch_id'),
    deviceId: uuid('device_id'),
    ip: text('ip'),
    module: text('module').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    entityCode: text('entity_code'),
    before: jsonb('before'),
    after: jsonb('after'),
  },
  (t) => [primaryKey({ columns: [t.id, t.at] })],
)
