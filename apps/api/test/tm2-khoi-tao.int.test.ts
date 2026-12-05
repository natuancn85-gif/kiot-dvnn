/** TM2 — khởi tạo cửa hàng mới (bộ cài máy khách): đăng nhập được bằng tài khoản chủ vừa tạo; chạy lại không đè dữ liệu. */
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { INestApplication } from '@nestjs/common'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import { khoiTao, parseArgs } from '@kiot/db-schema/khoi-tao'

let t: TestDb
let app: INestApplication
let base: string
beforeAll(async () => {
  t = await createTestDb()
  process.env.DATABASE_URL = t.url
}, 120_000)
afterAll(async () => {
  await app?.close()
  await t?.drop()
})

it('tạo 1 chi nhánh + kho + quỹ + vai trò + chủ cửa hàng; chạy lại → bỏ qua', async () => {
  expect(parseArgs(['--ten-chi-nhanh', 'Tạp hóa Minh Anh', '--ten-dang-nhap', 'minhanh'])).toEqual({
    branchName: 'Tạp hóa Minh Anh',
    username: 'minhanh',
  })
  await expect(khoiTao(t.url, { branchName: ' ' })).rejects.toThrow(/Thiếu tên chi nhánh/)
  await expect(khoiTao(t.url, { branchName: 'X', username: 'Chủ' })).rejects.toThrow(/Tên đăng nhập/)
  const r = await khoiTao(t.url, { branchName: 'Tạp hóa Minh Anh', username: 'minhanh' })
  expect(r?.username).toBe('minhanh')
  expect(r?.password).toMatch(/^[A-Za-z0-9]{12}$/)
  const c = (
    await t.pool.query(`SELECT
      (SELECT count(*) FROM branches)::int b, (SELECT count(*) FROM warehouses WHERE is_default)::int w,
      (SELECT count(*) FROM cash_funds)::int f, (SELECT count(*) FROM roles)::int r,
      (SELECT count(*) FROM users WHERE is_owner)::int o, (SELECT count(*) FROM products)::int p,
      (SELECT count(*) FROM sale_channels WHERE is_default)::int sc,
      (SELECT count(*) FROM settings WHERE key = 'customer_required_fields')::int crf`)
  ).rows[0]
  // Không dữ liệu demo; khách bắt buộc SĐT giữ mặc định thật (không ghi đè thiết lập).
  expect(c).toEqual({ b: 1, w: 1, f: 1, r: 4, o: 1, p: 0, sc: 1, crf: 0 })
  expect(await khoiTao(t.url, { branchName: 'Khác' })).toBeNull()
  expect((await t.pool.query('SELECT count(*)::int n FROM users')).rows[0].n).toBe(1)

  const { createApp } = await import('../src/bootstrap')
  app = (await createApp()).app
  await app.listen(0)
  base = await app.getUrl()
  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'minhanh', password: r!.password }),
  })
  expect(login.status).toBe(200)
  const body = (await login.json()) as { accessToken: string }
  expect(body.accessToken).toBeTruthy()
})
