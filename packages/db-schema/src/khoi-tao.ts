/**
 * TM2 — Khởi tạo cửa hàng mới (bộ cài máy khách, không dữ liệu demo): 1 chi nhánh + kho bán hàng + quỹ tiền mặt,
 * danh mục gốc, vai trò mẫu, tài khoản Chủ cửa hàng với mật khẩu ngẫu nhiên (in ra 1 lần — bộ cài ghi vào phiếu bàn giao).
 * Chạy lại khi đã có người dùng → bỏ qua (không bao giờ đè dữ liệu của khách).
 *   khoi-tao --ten-chi-nhanh "Tạp hóa Minh Anh" [--ten-dang-nhap chu] [--ten-hien-thi "Chủ cửa hàng"]
 * DATABASE_URL = tài khoản quản trị CSDL.
 */
import { randomInt } from 'node:crypto'
import { hash } from '@node-rs/argon2'
import pg from 'pg'
import { v7 as uuid } from 'uuid'
import { type Q, insertBaseData, insertDefaultRoles } from './vai-tro-mau'

const CHU = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const randomPassword = (n = 12) => Array.from({ length: n }, () => CHU[randomInt(CHU.length)]).join('')

export interface KhoiTaoInput {
  branchName: string
  username?: string
  displayName?: string
}

/** Trả mật khẩu chủ cửa hàng; null = đã có dữ liệu, bỏ qua. */
export async function khoiTao(
  databaseUrl: string,
  i: KhoiTaoInput,
): Promise<{ username: string; password: string } | null> {
  const branchName = i.branchName.trim()
  if (!branchName) throw new Error('Thiếu tên chi nhánh (--ten-chi-nhanh)')
  const username = (i.username ?? 'chu').trim().toLowerCase()
  if (!/^[a-z0-9._-]{3,50}$/.test(username))
    throw new Error('Tên đăng nhập chỉ gồm chữ thường không dấu, số, dấu chấm / gạch (3–50 ký tự)')
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  const q: Q = (sql, params) => client.query(sql, params as unknown[])
  try {
    await q('BEGIN')
    await q('SELECT pg_advisory_xact_lock(727002)')
    if ((await q('SELECT 1 FROM users LIMIT 1')).rowCount) {
      await q('ROLLBACK')
      return null
    }
    const password = randomPassword()
    const owner = uuid()
    await q(
      `INSERT INTO users(id, username, password_hash, display_name, is_owner) VALUES ($1,$2,$3,$4,true)`,
      [owner, username, await hash(password), (i.displayName ?? 'Chủ cửa hàng').trim() || 'Chủ cửa hàng'],
    )
    const b = uuid()
    await q(`INSERT INTO branches(id, code, name, created_by) VALUES ($1,'CN1',$2,$3)`, [
      b,
      branchName,
      owner,
    ])
    await q(
      `INSERT INTO warehouses(id, branch_id, code, name, is_default, allows_direct_sale) VALUES ($1,$2,'K1','Kho bán hàng',true,true)`,
      [uuid(), b],
    )
    await q(`INSERT INTO cash_funds(id, type, branch_id, name) VALUES ($1,'CASH',$2,'Tiền mặt')`, [uuid(), b])
    const roles = await insertDefaultRoles(q)
    await q(`INSERT INTO user_branch_roles(user_id, branch_id, role_id) VALUES ($1,$2,$3)`, [
      owner,
      b,
      roles[0]!.id,
    ])
    await insertBaseData(q, { demo: false })
    await q(
      `INSERT INTO settings(id, scope, branch_id, key, value) VALUES ($1,'BRANCH',$2,'cash_rounding','"NONE"')`,
      [uuid(), b],
    )
    await q('COMMIT')
    return { username, password }
  } catch (e) {
    await q('ROLLBACK').catch(() => {})
    throw e
  } finally {
    await client.end()
  }
}

/** Đọc `--ten-chi-nhanh x --ten-dang-nhap y --ten-hien-thi z`. */
export function parseArgs(argv: string[]): KhoiTaoInput {
  const get = (k: string) => {
    const i = argv.indexOf(k)
    return i >= 0 ? argv[i + 1] : undefined
  }
  return {
    branchName: get('--ten-chi-nhanh') ?? '',
    ...(get('--ten-dang-nhap') ? { username: get('--ten-dang-nhap') } : {}),
    ...(get('--ten-hien-thi') ? { displayName: get('--ten-hien-thi') } : {}),
  }
}
