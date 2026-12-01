/**
 * CSDL cho test tích hợp.
 * - Có TEST_DATABASE_URL (CI dùng service postgres, hoặc máy dev): tạo database tạm riêng cho từng file test.
 * - Không có: khởi động PostgreSQL 16 bằng Testcontainers (cần Docker).
 */
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { migrate } from '@kiot/db-schema'

let container: { stop(): Promise<unknown>; getConnectionUri(): string } | undefined

async function adminUrl(): Promise<string> {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL
  if (!container) {
    const { PostgreSqlContainer } = await import('@testcontainers/postgresql')
    container = await new PostgreSqlContainer('postgres:16').start()
  }
  return container.getConnectionUri()
}

function withDatabase(url: string, db: string): string {
  const u = new URL(url)
  u.pathname = '/' + db
  return u.toString()
}

export interface TestDb {
  url: string
  pool: pg.Pool
  drop(): Promise<void>
}

/** Tạo database mới (đã migrate). Gọi drop() trong afterAll. */
export async function createTestDb(opts: { migrate?: boolean } = {}): Promise<TestDb> {
  const admin = await adminUrl()
  const name = 'kiot_test_' + randomBytes(5).toString('hex')
  const c = new pg.Client({ connectionString: admin })
  await c.connect()
  await c.query(`CREATE DATABASE ${name}`)
  await c.end()
  const url = withDatabase(admin, name)
  if (opts.migrate !== false) await migrate(url)
  const pool = new pg.Pool({ connectionString: url, max: 30 })
  // pool.end() xong trước khi các kết nối đóng hẳn → DROP … WITH (FORCE) cắt chúng; nuốt lỗi này để không thành "Uncaught Exception".
  pool.on('error', () => {})
  return {
    url,
    pool,
    async drop() {
      await pool.end()
      const a = new pg.Client({ connectionString: admin })
      await a.connect()
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
      await a.end()
    },
  }
}

export async function stopTestContainer(): Promise<void> {
  await container?.stop()
  container = undefined
}
