/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/** Dựng app thật trên CSDL test đã seed (admin / quanly / thungan — mật khẩu 123456). */
import type { INestApplication } from '@nestjs/common'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import { seed, DEMO_PASSWORD } from '@kiot/db-schema/seed'

export interface Call {
  token?: string
  branch?: string
  body?: unknown
  headers?: Record<string, string>
}
export interface Res<T = any> {
  status: number
  body: T
}

export interface TestApp {
  t: TestDb
  app: INestApplication
  base: string
  api<T = any>(method: string, path: string, c?: Call): Promise<Res<T>>
  login(username: string, password?: string, extra?: Record<string, unknown>): Promise<Res>
  token(username: string): Promise<string>
  ids: {
    b1: string
    b2: string
    admin: string
    manager: string
    cashier: string
    roles: Record<string, string>
  }
  close(): Promise<void>
}

export async function bootApp(env: Record<string, string> = {}): Promise<TestApp> {
  const t = await createTestDb()
  await seed(t.url)
  process.env.DATABASE_URL = t.url
  process.env.DB_POOL_MAX = '15'
  for (const [k, v] of Object.entries(env)) process.env[k] = v
  const { createApp } = await import('../src/bootstrap')
  const { app } = await createApp()
  await app.listen(0)
  const base = (await app.getUrl()).replace('[::1]', 'localhost')
  const api = async (method: string, path: string, c: Call = {}): Promise<Res> => {
    const h: Record<string, string> = { 'content-type': 'application/json', ...(c.headers ?? {}) }
    if (c.token) h.authorization = `Bearer ${c.token}`
    if (c.branch) h['x-branch-id'] = c.branch
    const r = await fetch(base + path, {
      method,
      headers: h,
      body: c.body === undefined ? undefined : JSON.stringify(c.body),
    })
    const text = await r.text()
    return { status: r.status, body: text ? JSON.parse(text) : null }
  }
  const login = (username: string, password = DEMO_PASSWORD, extra: Record<string, unknown> = {}) =>
    api('POST', '/api/v1/auth/login', { body: { username, password, ...extra } })
  const q = (s: string, p: unknown[] = []) => t.pool.query(s, p).then((r) => r.rows)
  const [b1, b2] = (await q(`SELECT id FROM branches ORDER BY code`)).map((x) => x.id)
  const users = Object.fromEntries((await q(`SELECT username, id FROM users`)).map((x) => [x.username, x.id]))
  const roles = Object.fromEntries((await q(`SELECT name, id FROM roles`)).map((x) => [x.name, x.id]))
  return {
    t,
    app,
    base,
    api,
    login,
    async token(username) {
      const r = await login(username)
      if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.body)}`)
      return r.body.accessToken
    },
    ids: { b1, b2, admin: users.admin, manager: users.quanly, cashier: users.thungan, roles },
    async close() {
      await app.close()
      await t.drop()
    },
  }
}
