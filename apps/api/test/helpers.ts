/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/** Dựng app thật trên CSDL test đã seed (admin / quanly / thungan — mật khẩu 123456). */
import type { INestApplication } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { PostingEngine } from '@kiot/posting-engine'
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
  token(username: string, password?: string): Promise<string>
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

/**
 * `asAppRole` (CR-044): app kết nối bằng 1 tài khoản đăng nhập CHỈ có quyền `app_rw` — như khi chạy thật (kiot_app),
 * không phải chủ CSDL — để bắt lỗi thiếu quyền (vd. setval bộ đếm mã — thử 100 lần T1). Đặt `TEST_AS_APP_ROLE=1` để
 * mọi file test chạy theo cách này.
 */
export async function bootApp(
  env: Record<string, string> = {},
  opts: { asAppRole?: boolean } = {},
): Promise<TestApp> {
  const t = await createTestDb()
  await seed(t.url)
  let dropRole: (() => Promise<void>) | undefined
  if (opts.asAppRole ?? process.env.TEST_AS_APP_ROLE === '1') {
    const role = 'kiot_app_test_' + randomUUID().replaceAll('-', '').slice(0, 10)
    const pass = randomUUID()
    await t.pool.query(`CREATE ROLE ${role} LOGIN PASSWORD '${pass}' IN ROLE app_rw`)
    // Như triển khai thật: sau migrate chạy infra/scripts/quyen.sql (tooling/van-hanh/sau-migrate.ts).
    await t.pool.query(readFileSync(new URL('../../../infra/scripts/quyen.sql', import.meta.url), 'utf8'))
    const u = new URL(t.url)
    u.username = role
    u.password = pass
    process.env.DATABASE_URL = u.toString()
    dropRole = async () => {
      await t.pool.query(`DROP ROLE IF EXISTS ${role}`).catch(() => {})
    }
  } else process.env.DATABASE_URL = t.url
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
    async token(username, password) {
      const r = await login(username, password)
      if (r.status !== 200) throw new Error(`login ${username}: ${JSON.stringify(r.body)}`)
      return r.body.accessToken
    },
    ids: { b1, b2, admin: users.admin, manager: users.quanly, cashier: users.thungan, roles },
    async close() {
      await app.close()
      await dropRole?.()
      await t.drop()
    },
  }
}

/**
 * Hóa đơn khách lẻ trả tiền mặt với giờ bán `at` trong quá khứ — ghi thẳng qua bộ ghi sổ như hóa đơn offline đến muộn
 * (API online luôn lấy giờ máy chủ). Dùng để giả lập "ngày hôm trước" trong test.
 */
export async function invoiceAt(
  T: TestApp,
  o: {
    branchId: string
    warehouseId: string
    productId: string
    qty: string
    price: string
    cashFund: string
    at: Date
  },
) {
  const { productId, qty, price, cashFund } = o
  // Nạp động: module của app chỉ được nạp sau khi bootApp đặt biến môi trường.
  const { POSTING_ENGINE } = await import('../src/modules/platform')
  const { invoiceHandler } = await import('../src/modules/sales')
  const engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  const key = randomUUID()
  const amt = (BigInt(price) * BigInt(qty)).toString()
  const r = await engine.post(
    invoiceHandler,
    {
      id: key,
      branchId: o.branchId,
      warehouseId: o.warehouseId,
      customerId: null,
      customerName: null,
      priceBookId: null,
      soldBy: T.ids.admin,
      cashierId: T.ids.admin,
      deviceId: null,
      saleChannelId: null,
      taxMode: 'NONE',
      isTaxInclusive: false,
      lines: [
        {
          lineId: randomUUID(),
          productId,
          baseProductId: productId,
          isService: false,
          conversionValue: '1',
          qty,
          baseQty: qty,
          basePrice: price,
          unitPrice: price,
          lineAmount: amt,
          lineDiscount: '0',
          lineDiscountRatio: null,
          allocatedDocDiscount: '0',
          netAmount: amt,
          vatRate: '0',
          preTaxAmount: amt,
          vatAmount: '0',
          grossAmount: amt,
          netUnitPrice: price,
          note: null,
          components: [],
        },
      ],
      surcharges: [],
      totals: {
        totalGoods: amt,
        lineDiscountTotal: '0',
        discount: '0',
        discountRatio: null,
        preTaxTotal: amt,
        vatTotal: '0',
        grossTotal: amt,
        surchargeTotal: '0',
        total: amt,
        cashRounding: '0',
        payable: amt,
        paid: amt,
        debt: '0',
        customerGiven: null,
        change: '0',
      },
      payments: [{ method: 'CASH', fundId: cashFund, fundIsCash: true, amount: amt, bankRef: null }],
      collectOldDebt: '0',
      note: null,
      editedFromCode: null,
      clientUuid: key,
      createdBy: T.ids.admin,
      source: 'offline',
    } as any,
    { clientUuid: key, actorId: T.ids.admin, branchId: o.branchId, source: 'offline', txnTime: o.at },
  )
  return r
}
