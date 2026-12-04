/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type TestApp } from './helpers'
import { totpAt } from '../src/modules/platform/auth/totp'

let T: TestApp
beforeAll(async () => {
  T = await bootApp()
}, 180_000)
afterAll(async () => T?.close())

describe('Đăng nhập, token, phiên', () => {
  it('sai mật khẩu → UNAUTHENTICATED, có nhật ký LOGIN_FAILED', async () => {
    const r = await T.login('admin', 'sai')
    expect(r.status).toBe(401)
    expect(r.body.code).toBe('UNAUTHENTICATED')
    const a = await T.t.pool.query(
      `SELECT 1 FROM audit_logs WHERE action = 'LOGIN_FAILED' AND entity_code = 'admin'`,
    )
    expect(a.rowCount).toBeGreaterThan(0)
  })

  it('đăng nhập → me trả chi nhánh + quyền theo X-Branch-Id', async () => {
    const r = await T.login('thungan')
    expect(r.status).toBe(200)
    expect(r.body.branches.map((b: any) => b.code)).toEqual(['CN1'])
    const me = await T.api('GET', '/api/v1/auth/me', { token: r.body.accessToken, branch: T.ids.b1 })
    expect(me.status).toBe(200)
    expect(me.body.permissions).toContain('sales.invoice.create')
    expect(me.body.permissions).not.toContain('cost.view')
    const noToken = await T.api('GET', '/api/v1/auth/me')
    expect(noToken.status).toBe(401)
  })

  it('chủ cửa hàng thấy mọi chi nhánh, có quyền chỉ của chủ', async () => {
    const r = await T.login('admin')
    expect(r.body.user.isOwner).toBe(true)
    expect(r.body.branches).toHaveLength(2)
    const me = await T.api('GET', '/api/v1/auth/me', { token: r.body.accessToken, branch: T.ids.b2 })
    expect(me.body.permissions).toContain('platform.txn_time.change')
  })

  it('làm mới token xoay vòng: token cũ hết dùng được; đăng xuất → token truy cập hết hiệu lực', async () => {
    const r = await T.login('quanly')
    const f = await T.api('POST', '/api/v1/auth/refresh', { body: { refreshToken: r.body.refreshToken } })
    expect(f.status).toBe(200)
    const again = await T.api('POST', '/api/v1/auth/refresh', { body: { refreshToken: r.body.refreshToken } })
    expect(again.status).toBe(401)
    expect((await T.api('GET', '/api/v1/auth/me', { token: f.body.accessToken })).status).toBe(200)
    expect((await T.api('POST', '/api/v1/auth/logout', { token: f.body.accessToken })).status).toBe(204)
    expect((await T.api('GET', '/api/v1/auth/me', { token: f.body.accessToken })).status).toBe(401)
  })

  it('tự đổi mật khẩu: sai mật khẩu cũ → lỗi; đúng → phiên khác bị đăng xuất, phiên hiện tại giữ', async () => {
    const other = await T.token('thungan')
    const cur = await T.token('thungan')
    const bad = await T.api('POST', '/api/v1/auth/password', {
      token: cur,
      body: { currentPassword: 'sai', newPassword: 'mat-khau-moi' },
    })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    const ok = await T.api('POST', '/api/v1/auth/password', {
      token: cur,
      body: { currentPassword: '123456', newPassword: 'mat-khau-moi' },
    })
    expect(ok.status).toBe(204)
    expect((await T.api('GET', '/api/v1/auth/me', { token: cur })).status).toBe(200)
    expect((await T.api('GET', '/api/v1/auth/me', { token: other })).status).toBe(401)
    expect((await T.login('thungan', 'mat-khau-moi')).status).toBe(200)
    // Trả lại mật khẩu mẫu (123456 — ngắn hơn 8 ký tự nên không đổi qua API được) cho các test sau.
    await T.t.pool.query(
      `UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE username = 'quanly') WHERE username = 'thungan'`,
    )
  })

  it('token giả mạo bị từ chối', async () => {
    const tok = await T.token('thungan')
    const [h, p] = tok.split('.')
    const forged = `${h}.${p}.AAAA`
    expect((await T.api('GET', '/api/v1/auth/me', { token: forged })).status).toBe(401)
  })

  it('giờ máy chủ không cần đăng nhập', async () => {
    const r = await T.api('GET', '/api/v1/time')
    expect(r.status).toBe(200)
    expect(Date.parse(r.body.serverTime)).toBeGreaterThan(0)
  })
})

describe('Khung giờ truy cập (01 A1 nghiệm thu 3)', () => {
  it('ngoài khung giờ → không đăng nhập được; đang dùng thì bị chặn', async () => {
    const admin = await T.token('admin')
    const cashierTok = await T.token('thungan')
    // Khung giờ chỉ 1 phút ở ngày khác hôm nay → bây giờ ngoài khung.
    const wd = ((new Date(Date.now() + 7 * 3600_000).getUTCDay() + 3) % 7) + 1
    const w = await T.api('PUT', `/api/v1/platform/users/${T.ids.cashier}/access-windows`, {
      token: admin,
      branch: T.ids.b1,
      body: [{ weekday: wd, startTime: '03:00', endTime: '03:01' }],
    })
    expect(w.status).toBe(200)
    const me = await T.api('GET', '/api/v1/auth/me', { token: cashierTok })
    expect(me.status).toBe(401)
    expect(me.body.code).toBe('ACCESS_TIME_DENIED')
    expect((await T.login('thungan')).body.code).toBe('ACCESS_TIME_DENIED')
    await T.api('PUT', `/api/v1/platform/users/${T.ids.cashier}/access-windows`, {
      token: admin,
      branch: T.ids.b1,
      body: [],
    })
    expect((await T.login('thungan')).status).toBe(200)
  })
})

describe('Xác thực 2 lớp', () => {
  it('cài → xác nhận → đăng nhập phải có mã', async () => {
    const tok = await T.token('quanly')
    const s = await T.api('POST', '/api/v1/auth/2fa/setup', { token: tok })
    expect(s.status).toBe(200)
    expect(s.body.otpauthUrl).toContain('otpauth://totp/')
    const code = totpAt(s.body.secret, Math.trunc(Date.now() / 30_000))
    expect(
      (
        await T.api('POST', '/api/v1/auth/2fa/verify', {
          token: tok,
          body: { code: '000000' === code ? '111111' : '000000' },
        })
      ).status,
    ).toBe(400)
    expect((await T.api('POST', '/api/v1/auth/2fa/verify', { token: tok, body: { code } })).status).toBe(200)
    const no = await T.login('quanly')
    expect(no.status).toBe(401)
    expect(no.body.code).toBe('TWO_FACTOR_REQUIRED')
    const ok = await T.login('quanly', undefined, {
      otp: totpAt(s.body.secret, Math.trunc(Date.now() / 30_000)),
    })
    expect(ok.status).toBe(200)
    // Bí mật lưu đã mã hóa.
    const raw = await T.t.pool.query(`SELECT two_factor_secret FROM users WHERE username = 'quanly'`)
    expect(raw.rows[0].two_factor_secret).not.toContain(s.body.secret)
    await T.t.pool.query(`UPDATE users SET two_factor_secret = NULL WHERE username = 'quanly'`)
  })
})
