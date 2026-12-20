/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * KV-057 — danh sách hàng như KiotViet: `branchBusiness=true` chỉ hiện hàng đang kinh doanh ở chi nhánh đang làm; `false` chỉ hàng
 * ngừng kinh doanh ở chi nhánh này; không gửi = mọi hàng (như trước).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const P = '/api/v1/catalog/products'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
}, 180_000)
afterAll(async () => T?.close())

describe('KV-057 — hàng theo chi nhánh đang xem', () => {
  it('ngừng kinh doanh ở chi nhánh 1 → ẩn ở CN1 khi lọc, vẫn hiện ở CN2', async () => {
    const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm KV57' } }))
      .body
    const mk = async (name: string) =>
      (
        await T.api('POST', P, {
          ...H(),
          body: { name, basePrice: '1000', unitName: 'Cái', categoryId: cat.id },
        })
      ).body.id as string
    const a = await mk('Hàng KV57 bán')
    const b = await mk('Hàng KV57 ngừng')
    const r = await T.api('POST', `${P}/${b}/deactivate`, { ...H(), body: { branchIds: [T.ids.b1] } })
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300)

    const ids = async (extra: string, branch = T.ids.b1) =>
      ((await T.api('GET', `${P}?categoryId=${cat.id}${extra}`, H({ branch }))).body.items as any[]).map(
        (x) => x.id,
      )
    expect(await ids('&branchBusiness=true')).toEqual([a])
    expect(await ids('&branchBusiness=false')).toEqual([b])
    expect((await ids('')).sort()).toEqual([a, b].sort())
    expect((await ids('&branchBusiness=true', T.ids.b2)).sort()).toEqual([a, b].sort())
    // Có từ khóa (danh sách xếp hạng) cũng lọc.
    expect(await ids('&branchBusiness=true&q=KV57')).toEqual([a])
  })
})
