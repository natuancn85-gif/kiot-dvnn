/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * H13 (CR-031): tìm hàng như KiotViet — không dấu, nhiều từ (thứ tự nào cũng được), xếp hạng (đúng mã / mã vạch → mã bắt đầu → tên bắt
 * đầu → tên chứa cụm → đầu từ → còn lại). Áp cho danh sách hàng, ô tìm hàng khi lập phiếu (`/catalog/lookup`), bảng giá.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const names = (r: any) => r.body.items.map((x: any) => x.name ?? x.fullName)

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm H13' } })).body
    .id
  let i = 0
  for (const [name, code] of [
    ['Bánh sữa Ba Vì H13', 'H13A'],
    ['Sữa chua nha đam H13', 'H13B'],
    ['Kẹo vị sữa tươi H13', 'H13C'],
    ['Sữa tươi Vinamilk H13', 'H13D'],
    ['Nước tăng lực H13', 'H13SUA'],
  ]) {
    const r = await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name,
        code,
        categoryId: cat,
        unitName: 'Cái',
        basePrice: '10000',
        barcode: `99130000000${++i}`,
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
  }
}, 180_000)
afterAll(async () => T?.close())

describe('H13 — tìm hàng', () => {
  it('danh sách hàng: không dấu, nhiều từ, tên bắt đầu bằng cụm lên đầu', async () => {
    const r = await T.api('GET', '/api/v1/catalog/products?q=sua tuoi h13&withTotal=true', H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(names(r)).toEqual(['Sữa tươi Vinamilk H13', 'Kẹo vị sữa tươi H13'])
    expect(r.body.total).toBe(2)
    // Thứ tự từ đảo, có dấu / không dấu lẫn lộn.
    const r2 = await T.api('GET', '/api/v1/catalog/products?q=VINAMILK sữa', H())
    expect(names(r2)).toEqual(['Sữa tươi Vinamilk H13'])
    // "sua h13": tên bắt đầu "Sữa" trước, mã chứa "sua" (H13SUA) vẫn có.
    const r3 = await T.api('GET', '/api/v1/catalog/products?q=sua h13&sort=code', H())
    expect(names(r3).slice(0, 2).sort()).toEqual(['Sữa chua nha đam H13', 'Sữa tươi Vinamilk H13'])
    expect(names(r3)).toContain('Nước tăng lực H13')
  })

  it('đúng mã / mã vạch lên đầu; chia trang theo vị trí', async () => {
    const r = await T.api('GET', '/api/v1/catalog/products?q=h13sua', H())
    expect(names(r)[0]).toBe('Nước tăng lực H13')
    const b = await T.api('GET', '/api/v1/catalog/products?q=991300000004', H())
    expect(names(b)).toEqual(['Sữa tươi Vinamilk H13'])
    const p1 = await T.api('GET', '/api/v1/catalog/products?q=h13&limit=2', H())
    expect(p1.body.items).toHaveLength(2)
    const p2 = await T.api('GET', `/api/v1/catalog/products?q=h13&limit=2&cursor=${p1.body.nextCursor}`, H())
    expect(p2.body.items).toHaveLength(2)
    const p3 = await T.api('GET', `/api/v1/catalog/products?q=h13&limit=2&cursor=${p2.body.nextCursor}`, H())
    expect(p3.body.items).toHaveLength(1)
    expect(p3.body.nextCursor).toBeNull()
  })

  it('ô tìm hàng khi lập phiếu (/catalog/lookup) dùng cùng cách tìm', async () => {
    const r = await T.api('GET', '/api/v1/catalog/lookup?q=sua tuoi h13', H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.items.map((x: any) => x.fullName)).toEqual(['Sữa tươi Vinamilk H13', 'Kẹo vị sữa tươi H13'])
    const c = await T.api('GET', '/api/v1/catalog/lookup?q=chua dam', H())
    expect(c.body.items.map((x: any) => x.code)).toEqual(['H13B'])
  })
})
