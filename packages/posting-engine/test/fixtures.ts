/** Dựng CSDL test: migrate + dữ liệu demo + bảng test_docs; trả về id hay dùng. */
import { randomUUID } from 'node:crypto'
import { seed } from '@kiot/db-schema/seed'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import { MemoryAudit, PostingEngine, registerRecalcRule, testCodes, type PostMeta } from '../src'
import { testIn, testOut, testPay } from './test-handlers'

export interface World {
  t: TestDb
  engine: PostingEngine
  audit: MemoryAudit
  admin: string
  b1: string
  b2: string
  k1: string
  k2: string
  k21: string
  products: string[]
  supplier1: string
  customer1: string
  customer2: string
  customerOtherBranch: string
  cash1: string
  cash2: string
  meta(extra?: Partial<PostMeta>): PostMeta
}

// Hóa đơn thử ghi chỉ số giá vốn 'cogs' như HD → bộ tính lại (S18) sửa cả chỉ số này.
registerRecalcRule('TEST_OUT', { costStat: (_q, vc) => ['cogs', vc.neg()] })

export async function setupWorld(): Promise<World> {
  const t = await createTestDb()
  await seed(t.url)
  await t.pool
    .query(`CREATE TABLE test_docs(id uuid, version int, doc_type text, code text, status text, body jsonb,
    PRIMARY KEY (id, version))`)
  const one = async <T>(sql: string, p: unknown[] = []) => (await t.pool.query(sql, p)).rows[0] as T
  const all = async <T>(sql: string, p: unknown[] = []) => (await t.pool.query(sql, p)).rows as T[]
  const { id: admin } = await one<{ id: string }>(`SELECT id FROM users WHERE username = 'admin'`)
  const { id: b1 } = await one<{ id: string }>(`SELECT id FROM branches WHERE code = 'CN1'`)
  const { id: b2 } = await one<{ id: string }>(`SELECT id FROM branches WHERE code = 'CN2'`)
  const { id: k1 } = await one<{ id: string }>(
    `SELECT id FROM warehouses WHERE branch_id = $1 AND code = 'K1'`,
    [b1],
  )
  const { id: k2 } = await one<{ id: string }>(
    `SELECT id FROM warehouses WHERE branch_id = $1 AND code = 'K2'`,
    [b1],
  )
  const { id: k21 } = await one<{ id: string }>(`SELECT id FROM warehouses WHERE branch_id = $1`, [b2])
  const products = (
    await all<{ id: string }>(`SELECT id FROM products WHERE master_unit_id IS NULL ORDER BY code`)
  ).map((r) => r.id)
  const { id: supplier1 } = await one<{ id: string }>(
    `SELECT id FROM suppliers WHERE branch_id = $1 ORDER BY code LIMIT 1`,
    [b1],
  )
  const custs = await all<{ id: string }>(
    `SELECT id FROM customers WHERE branch_id = $1 ORDER BY code LIMIT 2`,
    [b1],
  )
  const { id: customerOtherBranch } = await one<{ id: string }>(
    `SELECT id FROM customers WHERE branch_id = $1 LIMIT 1`,
    [b2],
  )
  const { id: cash1 } = await one<{ id: string }>(
    `SELECT id FROM cash_funds WHERE type = 'CASH' AND branch_id = $1`,
    [b1],
  )
  const { id: cash2 } = await one<{ id: string }>(
    `SELECT id FROM cash_funds WHERE type = 'CASH' AND branch_id = $1`,
    [b2],
  )
  const audit = new MemoryAudit()
  const engine = new PostingEngine({ pool: t.pool, providers: { codes: testCodes, audit } })
  engine.register(testIn).register(testOut).register(testPay)
  return {
    t,
    engine,
    audit,
    admin,
    b1,
    b2,
    k1,
    k2,
    k21,
    products,
    supplier1,
    customer1: custs[0]!.id,
    customer2: custs[1]!.id,
    customerOtherBranch,
    cash1,
    cash2,
    meta: (extra = {}) => ({
      clientUuid: randomUUID(),
      actorId: admin,
      branchId: b1,
      source: 'web',
      ...extra,
    }),
  }
}

export const line = () => randomUUID()

/** Lấy 1 số (chuỗi) từ CSDL. */
export async function scalar(w: World, sql: string, p: unknown[] = []): Promise<string> {
  const r = await w.t.pool.query(sql, p)
  const v = Object.values(r.rows[0] ?? {})[0]
  return v === null || v === undefined ? '0' : String(v)
}
