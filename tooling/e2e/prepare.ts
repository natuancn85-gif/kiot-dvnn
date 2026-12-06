/** Tạo CSDL riêng cho test giao diện (kiot_e2e): xóa → tạo → migrate → dữ liệu demo. */
import pg from 'pg'
import { migrate } from '@kiot/db-schema'
import { seed } from '@kiot/db-schema/seed'
import { E2E_DB_URL, adminUrl } from './env'

const admin = new pg.Client({ connectionString: adminUrl })
await admin.connect()
await admin.query(`DROP DATABASE IF EXISTS kiot_e2e WITH (FORCE)`)
await admin.query(`CREATE DATABASE kiot_e2e`)
await admin.end()
await migrate(E2E_DB_URL)
await seed(E2E_DB_URL)
// Ca mặc định tắt (03/12); test giao diện vẫn kiểm luồng mở / kết ca → bật cho mọi chi nhánh demo.
const db = new pg.Client({ connectionString: E2E_DB_URL })
await db.connect()
await db.query(
  `INSERT INTO settings(id, scope, branch_id, key, value)
   SELECT gen_random_uuid(), 'BRANCH', id, 'shift_required', 'true' FROM branches
   ON CONFLICT (scope, branch_id, key) DO UPDATE SET value = 'true'`,
)
// CR-054: "Bán nợ" là quyền riêng (thu ngân mặc định không có) — test POS kiểm luồng ghi nợ bằng tài khoản thu ngân.
await db.query(
  `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
   SELECT u.id, b.id, 'sales.invoice.debt', true FROM users u CROSS JOIN branches b WHERE u.username = 'thungan'
   ON CONFLICT DO NOTHING`,
)
await db.end()
console.log('E2E: đã tạo CSDL kiot_e2e')
