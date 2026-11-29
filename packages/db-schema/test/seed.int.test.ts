import { afterAll, beforeAll, expect, it } from 'vitest'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import { seed } from '../src/seed'

let t: TestDb
beforeAll(async () => {
  t = await createTestDb()
}, 120_000)
afterAll(async () => t?.drop())

it('db:seed tạo đủ dữ liệu demo và chạy lại không lỗi', async () => {
  expect(await seed(t.url)).toBe(true)
  expect(await seed(t.url)).toBe(false)
  const r = (
    await t.pool.query(`SELECT
    (SELECT count(*) FROM branches)::int b, (SELECT count(*) FROM warehouses)::int w,
    (SELECT count(*) FROM products WHERE master_unit_id IS NULL)::int p,
    (SELECT count(*) FROM products WHERE master_unit_id IS NOT NULL)::int u,
    (SELECT count(*) FROM suppliers)::int s, (SELECT count(*) FROM customers)::int c,
    (SELECT count(*) FROM users)::int us`)
  ).rows[0]
  expect(r).toEqual({ b: 2, w: 3, p: 20, u: 7, s: 3, c: 10, us: 3 })
  // cùng 1 SĐT có ở 2 chi nhánh (QĐ-09)
  const dup = await t.pool.query(
    `SELECT count(DISTINCT branch_id)::int n FROM customers WHERE phone='0901234567'`,
  )
  expect(dup.rows[0].n).toBe(2)
})
