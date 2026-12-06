/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-056 (lượt soát thứ ba) — hàng hóa: bỏ đơn vị quy đổi làm đủ bước như xóa hàng, mã vạch có khoảng trắng, đổi thương hiệu
 * hàng loạt, xóa vị trí đang dùng ở chi nhánh khác, sửa / xóa / tạo combo cùng lúc.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const P = '/api/v1/catalog/products'
const create = (body: Record<string, unknown>) =>
  T.api('POST', P, { ...H(), body: { categoryId: catId, unitName: 'Chai', basePrice: '5000', ...body } })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm CR-056' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

describe('CR-056 — hàng hóa', () => {
  it('bỏ đơn vị quy đổi: combo đang dùng → chặn; không thì nhả mã, gỡ mã vạch phụ + giá bảng giá', async () => {
    const p = await create({
      name: 'Nước ngọt 056',
      units: [{ unitName: 'Thùng', conversionValue: '24', basePrice: '110000', code: 'NN056-T' }],
    })
    expect(p.status, JSON.stringify(p.body)).toBe(201)
    const thung = p.body.units[0].id as string
    const combo = await create({
      name: 'Combo Tết 056',
      type: 'COMBO',
      unitName: 'Bộ',
      basePrice: '100000',
      components: [{ productId: thung, quantity: '1' }],
    })
    expect(combo.status, JSON.stringify(combo.body)).toBe(201)
    const body = { categoryId: catId, unitName: 'Chai', name: 'Nước ngọt 056', basePrice: '5000', units: [] }
    const blocked = await T.api('PUT', `${P}/${p.body.id}`, { ...H(), body })
    expect(blocked.status).toBe(400)
    expect(blocked.body.message).toContain('combo')
    expect((await T.api('DELETE', `${P}/${combo.body.id}`, H())).status).toBeLessThan(300)
    // Gắn mã vạch phụ + giá bảng giá cho đơn vị Thùng rồi bỏ đơn vị.
    await q(
      `INSERT INTO product_barcodes(id, product_id, barcode) VALUES (gen_random_uuid(), $1, '8930560000001')`,
      [thung],
    )
    const book = await T.api('POST', '/api/v1/catalog/price-books', { ...H(), body: { name: 'BG 056' } })
    expect(book.status, JSON.stringify(book.body)).toBeLessThan(300)
    const items = await T.api('PUT', `/api/v1/catalog/price-books/${book.body.id}/items`, {
      ...H(),
      body: [{ productId: thung, price: '99000' }],
    })
    expect(items.status, JSON.stringify(items.body)).toBeLessThan(300)
    expect((await q(`SELECT 1 FROM price_book_items WHERE product_id = $1`, [thung])).length).toBe(1)
    const ok = await T.api('PUT', `${P}/${p.body.id}`, { ...H(), body })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.units).toEqual([])
    const row = (await q(`SELECT code, deleted_at, barcode FROM products WHERE id = $1`, [thung]))[0]
    expect(row.deleted_at).not.toBeNull()
    expect(row.code).toContain('{DEL}')
    expect((await q(`SELECT 1 FROM product_barcodes WHERE product_id = $1`, [thung])).length).toBe(0)
    expect((await q(`SELECT 1 FROM price_book_items WHERE product_id = $1`, [thung])).length).toBe(0)
    // Mã đã nhả → dùng lại được cho đơn vị mới.
    const again = await T.api('PUT', `${P}/${p.body.id}`, {
      ...H(),
      body: {
        ...body,
        units: [{ unitName: 'Thùng', conversionValue: '24', basePrice: '110000', code: 'NN056-T' }],
      },
    })
    expect(again.status, JSON.stringify(again.body)).toBe(200)
  })

  it('mã vạch dán kèm khoảng trắng vẫn bị bắt trùng', async () => {
    expect((await create({ name: 'Hàng mã vạch 1', barcode: '8930560000101' })).status).toBe(201)
    const dup = await create({ name: 'Hàng mã vạch 2', barcode: ' 8930560000101 ' })
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
    const dup2 = await create({ name: 'Hàng mã vạch 3', barcodes: ['8930560000101  '] })
    expect(dup2.body.code).toBe('DUPLICATE_VALUE')
    const self = await create({
      name: 'Hàng mã vạch 4',
      barcode: '8930560000202',
      barcodes: [' 8930560000202'],
    })
    expect(self.status).toBe(400)
  })

  it('đổi thương hiệu hàng loạt rồi xóa được thương hiệu cũ', async () => {
    const mk = async (name: string) =>
      (await T.api('POST', '/api/v1/catalog/brands', { ...H(), body: { name } })).body.id as string
    const cu = await mk('Hiệu cũ 056')
    const moi = await mk('Hiệu mới 056')
    const ids: string[] = []
    for (let i = 0; i < 3; i++) ids.push((await create({ name: `Hàng hiệu ${i}`, brandId: cu })).body.id)
    expect((await T.api('DELETE', `/api/v1/catalog/brands/${cu}`, H())).body.code).toBe('ENTITY_IN_USE')
    const r = await T.api('POST', `${P}/set-brand`, { ...H(), body: { ids: ids.slice(0, 2), brandId: moi } })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.updated).toBe(2)
    const r2 = await T.api('POST', `${P}/set-brand`, { ...H(), body: { ids: [ids[2]], brandId: null } })
    expect(r2.body.updated).toBe(1)
    expect((await T.api('GET', `${P}/${ids[0]}`, H())).body.brandId).toBe(moi)
    expect((await T.api('GET', `${P}/${ids[2]}`, H())).body.brandId).toBeNull()
    expect((await T.api('DELETE', `/api/v1/catalog/brands/${cu}`, H())).status).toBe(204)
    // Thương hiệu đã xóa không gán hàng loạt được.
    const dead = await T.api('POST', `${P}/set-brand`, { ...H(), body: { ids, brandId: cu } })
    expect(dead.status).toBe(400)
  })

  it('xóa vị trí đang dùng ở chi nhánh khác: người chỉ thuộc CN1 bị chặn, Chủ cửa hàng xóa được', async () => {
    const sh = (await T.api('POST', '/api/v1/catalog/shelves', { ...H(), body: { name: 'Kệ chung 056' } }))
      .body.id
    const p = await create({ name: 'Hàng kệ 056', shelfIds: [sh] })
    expect(p.status, JSON.stringify(p.body)).toBe(201)
    await q(`INSERT INTO product_shelves(product_id, branch_id, shelf_id) VALUES ($1, $2, $3)`, [
      p.body.id,
      T.ids.b2,
      sh,
    ])
    const role = await T.api('POST', '/api/v1/platform/roles', {
      ...H(),
      body: { name: 'VT hàng hóa 056', permissions: ['catalog.product.view', 'catalog.product.update'] },
    })
    expect(role.status, JSON.stringify(role.body)).toBe(201)
    const u = await T.api('POST', '/api/v1/platform/users', {
      ...H(),
      body: {
        username: 'hanghoa056',
        password: 'mat-khau-8',
        displayName: 'Hàng hóa CN1',
        branchRoles: [{ branchId: T.ids.b1, roleId: role.body.id }],
      },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(201)
    const token = await T.token('hanghoa056', 'mat-khau-8')
    const denied = await T.api('DELETE', `/api/v1/catalog/shelves/${sh}`, H({ token }))
    expect(denied.status).toBe(403)
    expect(denied.body.message).toContain('chi nhánh')
    expect((await q(`SELECT 1 FROM product_shelves WHERE shelf_id = $1`, [sh])).length).toBe(2)
    expect((await T.api('DELETE', `/api/v1/catalog/shelves/${sh}`, H())).status).toBe(204)
  })

  it('sửa + xóa cùng lúc, tạo combo + xóa thành phần cùng lúc, tạo hàng + xóa nhóm cùng lúc → không để lại dữ liệu hỏng', async () => {
    for (let i = 0; i < 5; i++) {
      const p = await create({ name: `Hàng đua ${i}`, barcodes: [`89305699000${i}`] })
      const body = { categoryId: catId, unitName: 'Chai', name: `Hàng đua ${i} sửa`, basePrice: '6000' }
      const [up, del] = await Promise.all([
        T.api('PUT', `${P}/${p.body.id}`, { ...H(), body: { ...body, barcodes: [`89305699100${i}`] } }),
        T.api('DELETE', `${P}/${p.body.id}`, H()),
      ])
      expect([200, 404]).toContain(up.status)
      expect(del.status).toBeLessThan(300)
      // Hàng đã xóa: không còn mã vạch phụ, mã mang {DEL}.
      const row = (await q(`SELECT code, deleted_at FROM products WHERE id = $1`, [p.body.id]))[0]
      expect(row.deleted_at).not.toBeNull()
      expect(row.code).toContain('{DEL}')
      expect((await q(`SELECT 1 FROM product_barcodes WHERE product_id = $1`, [p.body.id])).length).toBe(0)

      const part = await create({ name: `Thành phần đua ${i}` })
      const [cb, rm] = await Promise.all([
        create({
          name: `Combo đua ${i}`,
          type: 'COMBO',
          unitName: 'Bộ',
          basePrice: '1',
          components: [{ productId: part.body.id, quantity: '1' }],
        }),
        T.api('DELETE', `${P}/${part.body.id}`, H()),
      ])
      // Đúng 1 trong 2 thành: combo tạo được thì thành phần không bị xóa, và ngược lại.
      expect([cb.status === 201, rm.status < 300].filter(Boolean).length, `${cb.status}/${rm.status}`).toBe(1)

      const cat = (
        await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: `Nhóm đua ${i}` } })
      ).body.id
      const [np, dc] = await Promise.all([
        T.api('POST', P, {
          ...H(),
          body: { categoryId: cat, unitName: 'Cái', name: `Hàng nhóm đua ${i}`, basePrice: '1' },
        }),
        T.api('DELETE', `/api/v1/catalog/categories/${cat}`, H()),
      ])
      expect([np.status === 201, dc.status < 300].filter(Boolean).length, `${np.status}/${dc.status}`).toBe(1)
    }
    const broken = await q(
      `SELECT p.code FROM products p JOIN categories c ON c.id = p.category_id WHERE p.deleted_at IS NULL AND c.deleted_at IS NOT NULL`,
    )
    expect(broken).toEqual([])
    const badCombo = await q(
      `SELECT c.code FROM product_formulas f JOIN products c ON c.id = f.product_id JOIN products x ON x.id = f.component_id
       WHERE c.deleted_at IS NULL AND x.deleted_at IS NOT NULL`,
    )
    expect(badCombo).toEqual([])
  })
})
