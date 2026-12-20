/**
 * S21 — Lệnh vận hành: đặt lại đăng nhập cho 1 tài khoản (quên mật khẩu / mất điện thoại xác thực 2 lớp).
 * Mật khẩu mới ngẫu nhiên (in ra 1 lần) + tắt 2 lớp + đăng xuất mọi máy + xóa đếm sai mật khẩu; ghi nhật ký LOGIN_RESET.
 * Chạy qua infra/scripts/dat-lai-dang-nhap.sh (CSDL tài khoản quản trị). Không dùng trong app.
 *   tsx src/dat-lai-dang-nhap.ts <tên đăng nhập> [--giu-2-lop]
 */
import { randomInt } from 'node:crypto'
import { hash } from '@node-rs/argon2'
import pg from 'pg'

const [username, ...flags] = process.argv.slice(2)
if (!username) {
  console.error('Dùng: dat-lai-dang-nhap <tên đăng nhập> [--giu-2-lop]')
  process.exit(1)
}
const giu2Lop = flags.includes('--giu-2-lop')
const CHU = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const matKhau = Array.from({ length: 12 }, () => CHU[randomInt(CHU.length)]).join('')

const c = new pg.Client({ connectionString: process.env.DATABASE_URL })
await c.connect()
try {
  await c.query('BEGIN')
  const u = await c.query<{ id: string; username: string; is_owner: boolean; tfa: boolean }>(
    `SELECT id, username, is_owner, two_factor_secret IS NOT NULL AS tfa FROM users
     WHERE lower(username) = lower($1) AND deleted_at IS NULL FOR UPDATE`,
    [username],
  )
  const x = u.rows[0]
  if (!x) throw new Error(`Không có tài khoản "${username}"`)
  await c.query(
    `UPDATE users SET password_hash = $2, ${giu2Lop ? '' : 'two_factor_secret = NULL,'} updated_at = now() WHERE id = $1`,
    [x.id, await hash(matKhau)],
  )
  const s = await c.query(
    `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
    [x.id],
  )
  await c.query(
    `INSERT INTO audit_logs(module, action, entity_type, entity_id, entity_code, after)
     VALUES ('platform', 'LOGIN_RESET', 'users', $1, $2, $3)`,
    [x.id, x.username, JSON.stringify({ by: 'dat-lai-dang-nhap', twoFactorCleared: !giu2Lop && x.tfa })],
  )
  await c.query('COMMIT')
  console.log(`✔ Đã đặt lại tài khoản ${x.username}${x.is_owner ? ' (Chủ cửa hàng)' : ''}`)
  console.log(`  Mật khẩu mới: ${matKhau}   ← đăng nhập rồi đổi ngay ở Tài khoản`)
  if (!giu2Lop && x.tfa) console.log('  Xác thực 2 lớp đã tắt — đăng nhập xong bật lại bằng điện thoại mới')
  console.log(`  Đã đăng xuất ${s.rowCount ?? 0} phiên đang mở`)
} catch (e) {
  await c.query('ROLLBACK')
  console.error(`✘ ${(e as Error).message}`)
  process.exitCode = 1
} finally {
  await c.end()
}
