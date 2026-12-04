/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * KV01 — vào bán hàng giống KiotViet: vé chuyển phiên từ trang quản lý, máy bán tự đăng ký (không khai báo mã máy),
 * đổi chi nhánh tại chỗ theo quyền.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
beforeAll(async () => {
  T = await bootApp()
}, 180_000)
afterAll(async () => T?.close())

const handoff = async (token: string) => {
  const r = await T.api('POST', '/api/v1/auth/handoff', { token })
  expect(r.status).toBe(200)
  return r.body.token as string
}

describe('Vé chuyển phiên trang quản lý → bán hàng', () => {
  it('đổi vé → phiên máy bán ở chi nhánh chọn, máy tự đăng ký mã M…, ghi nhật ký theo tài khoản', async () => {
    const web = await T.token('thungan')
    const installId = randomUUID()
    const r = await T.api('POST', '/api/v1/auth/handoff/exchange', {
      body: {
        handoffToken: await handoff(web),
        installId,
        branchId: T.ids.b1,
        deviceName: 'Máy bán Mac Chrome',
      },
    })
    expect(r.status).toBe(200)
    expect(r.body.device.code).toMatch(/^M\d{3,5}$/)
    expect(r.body.device.branchId).toBe(T.ids.b1)
    expect(r.body.user.username).toBe('thungan')
    const me = await T.api('GET', '/api/v1/auth/me', { token: r.body.accessToken, branch: T.ids.b1 })
    expect(me.body.deviceId).toBe(r.body.device.id)
    expect(me.body.permissions).toContain('sales.invoice.create')
    // Trang quản lý vẫn đăng nhập bình thường.
    expect((await T.api('GET', '/api/v1/auth/me', { token: web })).status).toBe(200)
    const d = await T.t.pool.query(`SELECT install_id, name, branch_id FROM devices WHERE id = $1`, [
      r.body.device.id,
    ])
    expect(d.rows[0]).toMatchObject({
      install_id: installId,
      name: 'Máy bán Mac Chrome',
      branch_id: T.ids.b1,
    })
    const log = await T.t.pool.query(
      `SELECT after FROM audit_logs WHERE action = 'LOGIN' AND user_id = $1 AND device_id = $2`,
      [T.ids.cashier, r.body.device.id],
    )
    expect(log.rows[0].after).toMatchObject({ via: 'HANDOFF' })
    // Máy tự đăng ký đồng bộ danh mục được như máy khai báo tay.
    const s = await T.api('POST', '/api/v1/sync/sessions', {
      token: r.body.accessToken,
      branch: T.ids.b1,
      body: {},
    })
    expect(s.status).toBe(201)
    expect(s.body.deviceCode).toBe(r.body.device.code)
  })

  it('vé không dùng làm token truy cập được; vé sai / hết hạn bị từ chối', async () => {
    const tok = await handoff(await T.token('quanly'))
    expect((await T.api('GET', '/api/v1/auth/me', { token: tok })).status).toBe(401)
    const access = await T.token('quanly')
    const bad = await T.api('POST', '/api/v1/auth/handoff/exchange', {
      body: { handoffToken: access, installId: randomUUID(), branchId: T.ids.b1 },
    })
    expect(bad.status).toBe(401)
  })

  it('vé chỉ dùng 1 lần (CR-045): đổi vé lần 2 → 401 "đã được dùng"', async () => {
    const tok = await handoff(await T.token('quanly'))
    const body = { handoffToken: tok, installId: randomUUID(), branchId: T.ids.b1 }
    expect((await T.api('POST', '/api/v1/auth/handoff/exchange', { body })).status).toBe(200)
    const again = await T.api('POST', '/api/v1/auth/handoff/exchange', {
      body: { ...body, installId: randomUUID() },
    })
    expect(again.status).toBe(401)
    expect(again.body.message).toContain('đã được dùng')
  })

  it('phiên trang quản lý đã đăng xuất → vé hết dùng được', async () => {
    const web = await T.token('quanly')
    const tok = await handoff(web)
    await T.api('POST', '/api/v1/auth/logout', { token: web })
    const r = await T.api('POST', '/api/v1/auth/handoff/exchange', {
      body: { handoffToken: tok, installId: randomUUID(), branchId: T.ids.b1 },
    })
    expect(r.status).toBe(401)
  })

  it('chi nhánh không được phân quyền → BRANCH_SCOPE_DENIED', async () => {
    const r = await T.api('POST', '/api/v1/auth/handoff/exchange', {
      body: {
        handoffToken: await handoff(await T.token('thungan')),
        installId: randomUUID(),
        branchId: T.ids.b2,
      },
    })
    expect(r.body.code).toBe('BRANCH_SCOPE_DENIED')
  })
})

describe('Đăng nhập ở máy bán + đổi chi nhánh tại chỗ', () => {
  it('đăng nhập không mã máy → pos-session tự đăng ký; cùng máy đăng nhập lại → cùng mã máy', async () => {
    const installId = randomUUID()
    const a = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('thungan'),
      body: { installId, branchId: T.ids.b1 },
    })
    expect(a.status).toBe(200)
    const b = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('thungan'),
      body: { installId, branchId: T.ids.b1 },
    })
    expect(b.body.device.id).toBe(a.body.device.id)
    expect(b.body.device.code).toBe(a.body.device.code)
  })

  it('đổi chi nhánh: phiên mới ở chi nhánh kia (cùng máy), phiên cũ đóng — không cần đăng nhập lại', async () => {
    const installId = randomUUID()
    const first = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('admin'),
      body: { installId, branchId: T.ids.b1 },
    })
    const sw = await T.api('POST', '/api/v1/auth/pos-session', {
      token: first.body.accessToken,
      body: { installId, branchId: T.ids.b2 },
    })
    expect(sw.status).toBe(200)
    expect(sw.body.device.id).toBe(first.body.device.id)
    expect(sw.body.device.branchId).toBe(T.ids.b2)
    expect((await T.api('GET', '/api/v1/auth/me', { token: first.body.accessToken })).status).toBe(401)
    const me = await T.api('GET', '/api/v1/auth/me', { token: sw.body.accessToken, branch: T.ids.b2 })
    expect(me.body.branchId).toBe(T.ids.b2)
    const s = await T.api('POST', '/api/v1/sync/sessions', {
      token: sw.body.accessToken,
      branch: T.ids.b2,
      body: {},
    })
    expect(s.body.branchId).toBe(T.ids.b2)
  })

  it('không có quyền ở chi nhánh kia → không đổi được, phiên cũ giữ nguyên', async () => {
    const installId = randomUUID()
    const first = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('thungan'),
      body: { installId, branchId: T.ids.b1 },
    })
    const sw = await T.api('POST', '/api/v1/auth/pos-session', {
      token: first.body.accessToken,
      body: { installId, branchId: T.ids.b2 },
    })
    expect(sw.body.code).toBe('BRANCH_SCOPE_DENIED')
    expect((await T.api('GET', '/api/v1/auth/me', { token: first.body.accessToken })).status).toBe(200)
  })

  it('máy đã bị thu hồi → không vào bán được', async () => {
    const installId = randomUUID()
    const a = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('admin'),
      body: { installId, branchId: T.ids.b1 },
    })
    await T.t.pool.query(`UPDATE devices SET status = 'REVOKED' WHERE id = $1`, [a.body.device.id])
    const b = await T.api('POST', '/api/v1/auth/pos-session', {
      token: await T.token('admin'),
      body: { installId, branchId: T.ids.b1 },
    })
    expect(b.status).toBe(401)
  })

  it('đăng nhập kèm mã máy cũ (M001) vẫn dùng được', async () => {
    const r = await T.login('thungan', undefined, { deviceCode: 'M001' })
    expect(r.status).toBe(200)
    expect(r.body.device.code).toBe('M001')
  })
})
