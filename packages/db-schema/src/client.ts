import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'

export type Db = NodePgDatabase<Record<string, never>>

/** Tạo pool + Drizzle. NUMERIC luôn trả về chuỗi (không ép sang number). */
export function createDb(connectionString: string, max = 10): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString, max })
  return { db: drizzle(pool), pool }
}
