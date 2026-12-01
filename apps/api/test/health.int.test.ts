import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import type { INestApplication } from '@nestjs/common'

let t: TestDb
let app: INestApplication
let base: string
beforeAll(async () => {
  t = await createTestDb()
  process.env.DATABASE_URL = t.url
  const { createApp } = await import('../src/bootstrap')
  app = (await createApp()).app
  await app.listen(0)
  base = await app.getUrl()
}, 120_000)
afterAll(async () => {
  await app?.close()
  await t?.drop()
})

it('/health trả ok khi có CSDL', async () => {
  const r = await fetch(`${base}/health`)
  expect(r.status).toBe(200)
  expect(await r.json()).toMatchObject({ status: 'ok', db: true })
})

it('OpenAPI có /health', async () => {
  const r = await fetch(`${base}/api/openapi.json`)
  const doc = await r.json()
  expect(Object.keys(doc.paths)).toContain('/health')
})
