/** CR-052: app iOS / Android gọi API từ địa chỉ của app (capacitor://localhost, https://localhost). */
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import type { INestApplication } from '@nestjs/common'

let t: TestDb
let app: INestApplication
let base: string
beforeAll(async () => {
  t = await createTestDb()
  process.env.DATABASE_URL = t.url
  // Như chạy thật có khai CORS_ORIGINS: địa chỉ của app vẫn được thêm, địa chỉ lạ bị chặn.
  process.env.CORS_ORIGINS = 'https://quanly.cuahang.vn'
  const { createApp } = await import('../src/bootstrap')
  app = (await createApp()).app
  await app.listen(0)
  base = (await app.getUrl()).replace('[::1]', 'localhost')
}, 120_000)
afterAll(async () => {
  delete process.env.CORS_ORIGINS
  await app?.close()
  await t?.drop()
})

const preflight = (origin: string) =>
  fetch(`${base}/api/v1/auth/login`, {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,authorization,idempotency-key,x-branch-id,x-device-id',
    },
  })

it('app iOS / Android được gọi API, kèm các header của client', async () => {
  for (const origin of ['capacitor://localhost', 'https://localhost', 'https://quanly.cuahang.vn']) {
    const r = await preflight(origin)
    expect(r.headers.get('access-control-allow-origin')).toBe(origin)
    expect(r.headers.get('access-control-allow-headers')).toContain('idempotency-key')
  }
})

it('địa chỉ lạ không được gọi API từ trình duyệt', async () => {
  const r = await preflight('https://trang-la.vn')
  expect(r.headers.get('access-control-allow-origin')).toBeNull()
})

it('lộ header Date (máy bán đo lệch đồng hồ cho hóa đơn offline)', async () => {
  const r = await fetch(`${base}/health`, { headers: { origin: 'capacitor://localhost' } })
  expect(r.headers.get('access-control-expose-headers')).toContain('Date')
})
