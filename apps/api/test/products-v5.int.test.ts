/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Vòng 5 (đối chiếu KiotViet — gói G7): danh sách hàng sắp xếp theo cột (mặc định trang quản lý: mới tạo lên đầu), lọc NCC /
 * thời gian tạo / bán trực tiếp, tổng số hàng theo bộ lọc. Phân trang theo con trỏ không lặp, không sót khi sắp xếp.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cat: string
const made: { id: string; code: string; price: string }[] = []
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const P = '/api/v1/catalog/products'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm SX5' } })).body.id
  const prices = ['5000', '15000', '15000', '1000', '9000', '20000', '7000']
  for (const [i, price] of prices.entries()) {
    const r = await T.api('POST', P, {
      ...H(),
      body: {
        name: `Hàng SX5 ${String.fromCharCode(71 - i)}`,
        basePrice: price,
        categoryId: cat,
        allowsSale: i !== 3,
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    made.push({ id: r.body.id, code: r.body.code, price })
  }
  // Thời gian tạo cách nhau rõ ràng (cùng giây trong test → đặt tay).
  for (const [i, m] of made.entries())
    await q(`UPDATE products SET created_at = now() - make_interval(days => $2) WHERE id = $1`, [
      m.id,
      10 - i,
    ])
}, 180_000)
afterAll(async () => T?.close())

const all = async (query: string) => {
  const out: any[] = []
  let cursor: string | null = null
  let first: any = null
  do {
    const r: any = (
      await T.api(
        'GET',
        `${P}?categoryId=${cat}&status=ALL&limit=2&${query}${cursor ? `&cursor=${cursor}` : ''}`,
        H(),
      )
    ).body
    first ??= r
    out.push(...r.items)
    cursor = r.nextCursor
  } while (cursor)
  return { items: out, first }
}

describe('Vòng 5 — danh sách hàng giống KiotViet', () => {
  it('sắp xếp mới tạo lên đầu / theo giá / theo tên qua nhiều trang, không lặp không sót; tổng số', async () => {
    const created = await all('sort=-created&withTotal=true')
    expect(created.items.map((x) => x.id)).toEqual([...made].reverse().map((m) => m.id))
    expect(created.first.total).toBe(made.length)

    const price = await all('sort=price')
    const ids = price.items.map((x) => x.id)
    expect(new Set(ids).size).toBe(made.length)
    const ps = price.items.map((x) => Number.parseInt(x.basePrice, 10))
    expect(ps).toEqual([...ps].sort((a, b) => a - b))
    // Cùng giá → theo mã.
    const same = price.items.filter((x) => x.basePrice === '15000').map((x) => x.code)
    expect(same).toEqual([...same].sort())

    const byName = await all('sort=-name')
    const names = byName.items.map((x) => x.fullName)
    expect(names).toEqual([...names].sort().reverse())

    // Mặc định (không sort) vẫn theo mã — con trỏ cũ tương thích.
    const plain = await all('')
    const codes = plain.items.map((x) => x.code)
    expect(codes).toEqual([...codes].sort())
    expect(plain.first.total).toBeUndefined()
  })

  it('lọc NCC đã nhập, thời gian tạo, bán trực tiếp', async () => {
    const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC SX5' } }))
      .body.id
    const r = await T.api('POST', '/api/v1/purchasing/purchase-receipts', {
      ...H(),
      headers: { 'idempotency-key': randomUUID() },
      body: {
        action: 'complete',
        warehouseId: wh,
        supplierId: sup,
        lines: [{ productId: made[1]!.id, qty: '3', unitPrice: '10000' }],
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    await assertInvariants(T.t.pool)

    const bySup = (await T.api('GET', `${P}?supplierId=${sup}&withTotal=true`, H())).body
    expect(bySup.items.map((x: any) => x.id)).toEqual([made[1]!.id])
    expect(bySup.total).toBe(1)

    const day = (
      await q(
        `SELECT ((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::text AS d FROM products WHERE id = $1`,
        [made[4]!.id],
      )
    )[0].d
    const byDay = (await T.api('GET', `${P}?categoryId=${cat}&createdFrom=${day}&createdTo=${day}`, H())).body
    expect(byDay.items.map((x: any) => x.id)).toEqual([made[4]!.id])

    const noSale = (await T.api('GET', `${P}?categoryId=${cat}&allowsSale=false`, H())).body
    expect(noSale.items.map((x: any) => x.id)).toEqual([made[3]!.id])

    const bad = await T.api('GET', `${P}?sort=code;DROP`, H())
    expect(bad.status).toBe(400)
  })
})
