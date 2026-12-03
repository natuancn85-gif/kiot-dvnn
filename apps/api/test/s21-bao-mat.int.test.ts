/**
 * S21 — bảo mật đăng nhập (CR-016):
 * - sai mật khẩu 5 lần trong 15 phút → tạm khóa (LOGIN_LOCKED, kể cả nhập đúng); hết hạn → vào được; đăng nhập đúng xóa đếm;
 * - OWNER_2FA_REQUIRED=1: Chủ cửa hàng chưa bật 2FA chỉ dùng được Tài khoản / cài 2FA; bật xong dùng bình thường;
 *   người khác không bị ảnh hưởng.
 * - lệnh vận hành dat-lai-dang-nhap: mật khẩu mới + tắt 2 lớp + đăng xuất mọi máy + xóa đếm sai mật khẩu.
 */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type TestApp } from './helpers'
import { totpAt } from '../src/modules/platform/auth/totp'

let T: TestApp
beforeAll(async () => {
  T = await bootApp({ OWNER_2FA_REQUIRED: '1' })
}, 180_000)
afterAll(async () => T?.close())

const sai = (u: string, n: number) => Promise.all(Array.from({ length: n }, () => T.login(u, 'sai-mat-khau')))

describe('S21 — tạm khóa khi đăng nhập sai nhiều lần', () => {
  it('5 lần sai → khóa (kể cả mật khẩu đúng), báo số phút; lúc khóa không đếm thêm; hết 15 phút → vào được', async () => {
    const r = await sai('quanly', 5)
    expect(r.every((x) => x.status === 401)).toBe(true)
    const locked = await T.login('quanly')
    expect(locked.status).toBe(429)
    expect(locked.body.code).toBe('LOGIN_LOCKED')
    expect(locked.body.details.retryAfterMinutes).toBeGreaterThanOrEqual(14)
    expect((await T.login('QuanLy', 'sai')).body.code).toBe('LOGIN_LOCKED') // không phân biệt hoa thường
    const n = await T.t.pool.query(
      `SELECT count(*)::int AS n FROM audit_logs WHERE action = 'LOGIN_FAILED' AND entity_code = 'quanly'`,
    )
    expect(n.rows[0].n).toBe(5)
    // Người khác không bị khóa
    expect((await T.login('thungan')).status).toBe(200)
    // Giả lập 16 phút trôi qua
    await T.t.pool.query(
      `UPDATE audit_logs SET at = at - interval '16 minutes' WHERE action = 'LOGIN_FAILED' AND entity_code = 'quanly'`,
    )
    expect((await T.login('quanly')).status).toBe(200)
  })

  it('đăng nhập đúng xóa đếm: 4 sai → đúng → 4 sai nữa vẫn chưa khóa', async () => {
    await sai('thungan', 4)
    expect((await T.login('thungan')).status).toBe(200)
    await sai('thungan', 4)
    expect((await T.login('thungan')).status).toBe(200)
  })
})

describe('S21 — Chủ cửa hàng bắt buộc 2FA (OWNER_2FA_REQUIRED=1)', () => {
  it('chưa bật: chỉ Tài khoản / cài 2FA; bật xong dùng bình thường; quản lý không bị ảnh hưởng', async () => {
    const tok = await T.token('admin')
    const me = await T.api('GET', '/api/v1/auth/me', { token: tok })
    expect(me.status).toBe(200)
    expect(me.body.twoFactorRequired).toBe(true)
    const blocked = await T.api('GET', '/api/v1/catalog/products', { token: tok, branch: T.ids.b1 })
    expect(blocked.status).toBe(403)
    expect(blocked.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED')
    expect((await T.api('GET', '/api/v1/platform/users', { token: tok })).body.code).toBe(
      'TWO_FACTOR_SETUP_REQUIRED',
    )

    const mgr = await T.token('quanly')
    expect((await T.api('GET', '/api/v1/catalog/products', { token: mgr, branch: T.ids.b1 })).status).toBe(
      200,
    )
    expect((await T.api('GET', '/api/v1/auth/me', { token: mgr })).body.twoFactorRequired).toBe(false)

    const s = await T.api('POST', '/api/v1/auth/2fa/setup', { token: tok })
    expect(s.status).toBe(200)
    const v = await T.api('POST', '/api/v1/auth/2fa/verify', {
      token: tok,
      body: { code: totpAt(s.body.secret, Math.trunc(Date.now() / 30_000)) },
    })
    expect(v.status).toBe(200)
    expect((await T.api('GET', '/api/v1/catalog/products', { token: tok, branch: T.ids.b1 })).status).toBe(
      200,
    )
    expect((await T.api('GET', '/api/v1/auth/me', { token: tok })).body.twoFactorRequired).toBe(false)

    // Tắt yêu cầu (dev / test) → không chặn dù chưa bật
    await T.t.pool.query(`UPDATE users SET two_factor_secret = NULL WHERE username = 'admin'`)
    process.env.OWNER_2FA_REQUIRED = '0'
    const tok2 = await T.token('admin')
    expect((await T.api('GET', '/api/v1/catalog/products', { token: tok2, branch: T.ids.b1 })).status).toBe(
      200,
    )
    process.env.OWNER_2FA_REQUIRED = '1'
  })
})

describe('S21 — lệnh đặt lại đăng nhập (quên mật khẩu / mất điện thoại 2 lớp)', () => {
  it('đang bị khóa + có 2 lớp → mật khẩu mới vào được ngay, 2 lớp tắt, phiên cũ bị đăng xuất, nhật ký LOGIN_RESET', async () => {
    const cu = await T.token('thungan')
    await T.t.pool.query(`UPDATE users SET two_factor_secret = 'x' WHERE username = 'thungan'`)
    await sai('thungan', 5)
    expect((await T.login('thungan')).body.code).toBe('LOGIN_LOCKED')
    const dbDir = fileURLToPath(new URL('../../../packages/db-schema', import.meta.url))
    const out = execFileSync('pnpm', ['exec', 'tsx', 'src/dat-lai-dang-nhap.ts', 'ThuNgan'], {
      cwd: dbDir,
      env: { ...process.env, DATABASE_URL: T.t.url },
      encoding: 'utf8',
    })
    const mk = /Mật khẩu mới: (\S+)/.exec(out)?.[1]
    expect(mk, out).toMatch(/^[A-Za-z0-9]{12}$/)
    expect((await T.login('thungan')).status).toBe(401) // mật khẩu cũ hết dùng (không còn bị khóa)
    const moi = await T.login('thungan', mk)
    expect(moi.status, JSON.stringify(moi.body)).toBe(200)
    expect((await T.api('GET', '/api/v1/auth/me', { token: cu })).status).toBe(401)
    const u = await T.t.pool.query(`SELECT two_factor_secret FROM users WHERE username = 'thungan'`)
    expect(u.rows[0].two_factor_secret).toBeNull()
    const a = await T.t.pool.query(
      `SELECT after FROM audit_logs WHERE action = 'LOGIN_RESET' AND entity_code = 'thungan'`,
    )
    expect(a.rows[0].after).toMatchObject({ twoFactorCleared: true })
  })
})
