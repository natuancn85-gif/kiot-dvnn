/**
 * Chạy migration SQL theo thứ tự tên file; ghi lại file đã chạy vào bảng schema_migrations.
 * Chạy lại nhiều lần không lỗi (file đã chạy thì bỏ qua). Mỗi file chạy trong 1 giao dịch.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')

export async function migrate(databaseUrl: string, log: (m: string) => void = () => {}): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  const applied: string[] = []
  try {
    await client.query('SELECT pg_advisory_lock(727001)')
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`)
    const done = new Set(
      (await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name as string),
    )
    const files = readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort()
    for (const f of files) {
      if (done.has(f)) continue
      const sql = readFileSync(join(MIGRATIONS_DIR, f), 'utf8')
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f])
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK')
        throw new Error(`Migration ${f} lỗi: ${(e as Error).message}`)
      }
      applied.push(f)
      log(`✔ ${f}`)
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {})
    await client.end()
  }
  return applied
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/kiot'
  migrate(url, console.log)
    .then((a) => console.log(a.length ? `Đã chạy ${a.length} migration` : 'Không có migration mới'))
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
}
