/**
 * S21 — chạy sau `pnpm db:migrate` khi triển khai (dịch vụ "migrate" trong infra/compose.yml):
 * tạo / đổi mật khẩu tài khoản ứng dụng `kiot_app` (chỉ có quyền app_rw — không sửa / xóa nhật ký, không xóa dòng sổ)
 * rồi cấp lại quyền cho mọi bảng (kể cả bảng thêm ở migration sau). DATABASE_URL = tài khoản quản trị (postgres).
 */
import { readFileSync } from 'node:fs'
import pg from 'pg'

const url = process.env.DATABASE_URL
const pass = process.env.APP_DB_PASSWORD
if (!url || !pass) {
  console.error('Thiếu DATABASE_URL hoặc APP_DB_PASSWORD')
  process.exit(1)
}
const c = new pg.Client({ connectionString: url })
await c.connect()
try {
  const lit = (await c.query<{ q: string }>('SELECT quote_literal($1) AS q', [pass])).rows[0]!.q
  const has = await c.query(`SELECT 1 FROM pg_roles WHERE rolname = 'kiot_app'`)
  await c.query(
    has.rowCount
      ? `ALTER ROLE kiot_app LOGIN PASSWORD ${lit}`
      : `CREATE ROLE kiot_app LOGIN PASSWORD ${lit} IN ROLE app_rw`,
  )
  await c.query('GRANT app_rw TO kiot_app')
  // Đọc số liệu hệ thống (phiên chờ khóa, deadlock) cho dịch vụ cảnh báo — chỉ đọc
  await c.query('GRANT pg_monitor TO kiot_app')
  // TM2: bản Windows đóng gói 1 file → đường dẫn quyen.sql truyền qua QUYEN_SQL.
  const quyen = process.env.QUYEN_SQL ?? new URL('../../infra/scripts/quyen.sql', import.meta.url)
  await c.query(readFileSync(quyen, 'utf8'))
  console.log('✔ Tài khoản ứng dụng kiot_app + quyền app_rw đã cập nhật')
} finally {
  await c.end()
}
