/**
 * S21 — báo khi 2 người cùng sửa 1 phiếu tạm (CR-016): GET chi tiết trả updatedAt; PUT phiếu tạm kèm header If-Match = updatedAt đó.
 * Người A và B cùng mở phiếu → A lưu trước (được) → B lưu bằng bản cũ → 409 VERSION_CONFLICT, phiếu giữ bản của A.
 * Lưu tiếp bằng updatedAt mới (PUT trả về) → được. Không gửi If-Match → như cũ (ghi đè).
 * Áp dụng: phiếu nhập hàng, chuyển hàng, xuất hủy, xuất dùng nội bộ.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let quanly: string
let wh: string
let wh2: string
let productId: string
let reasonId: string
let typeId: string
const H = (token = admin): Call => ({ token, branch: T.ids.b1 })
const cmd = (path: string, body: unknown) =>
  T.api('POST', path, { ...H(), body, headers: { 'idempotency-key': randomUUID() } })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  quanly = await T.token('quanly')
  const cat = (
    await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm phiếu tạm' } })
  ).body.id
  const p = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name: 'Hàng phiếu tạm',
      categoryId: cat,
      unitName: 'Cái',
      basePrice: '1000',
      barcode: '993300990001',
    },
  })
  productId = p.body.id
  wh = (await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))
    .rows[0].id
  wh2 = (await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))
    .rows[0].id
  reasonId = (await T.api('GET', '/api/v1/inventory/disposal-reasons', H())).body.items[0].id
  typeId = (await T.api('GET', '/api/v1/inventory/internal-issue-types', H())).body.items[0].id
  // có hàng để xuất / chuyển
  const r = await cmd('/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    lines: [{ productId, qty: '100', unitPrice: '500' }],
    payment: null,
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}, 180_000)
afterAll(async () => T?.close())

const CASES: { name: string; path: string; body: (qty: string) => Record<string, unknown> }[] = [
  {
    name: 'phiếu nhập hàng',
    path: '/api/v1/purchasing/purchase-receipts',
    body: (qty) => ({ warehouseId: wh, lines: [{ productId, qty, unitPrice: '500' }], payment: null }),
  },
  {
    name: 'phiếu chuyển hàng',
    path: '/api/v1/inventory/transfers',
    body: (qty) => ({ fromWarehouseId: wh, toWarehouseId: wh2, lines: [{ productId, qty }] }),
  },
  {
    name: 'phiếu xuất hủy',
    path: '/api/v1/inventory/disposals',
    body: (qty) => ({ warehouseId: wh, categoryId: reasonId, lines: [{ productId, qty }] }),
  },
  {
    name: 'phiếu xuất dùng nội bộ',
    path: '/api/v1/inventory/internal-issues',
    body: (qty) => ({ warehouseId: wh, categoryId: typeId, lines: [{ productId, qty }] }),
  },
]

describe('S21 — 2 người cùng sửa phiếu tạm', () => {
  for (const c of CASES)
    it(`${c.name}: người lưu sau bằng bản cũ → VERSION_CONFLICT, không ghi đè`, async () => {
      const created = await cmd(c.path, { action: 'draft', ...c.body('1') })
      expect(created.status, JSON.stringify(created.body)).toBe(201)
      const id = created.body.docId as string
      // A (admin) và B (quanly) cùng mở phiếu
      const a0 = (await T.api('GET', `${c.path}/${id}`, H())).body
      const b0 = (await T.api('GET', `${c.path}/${id}`, H(quanly))).body
      expect(a0.updatedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
      expect(b0.updatedAt).toBe(a0.updatedAt)

      const a1 = await T.api('PUT', `${c.path}/${id}`, {
        ...H(),
        body: c.body('2'),
        headers: { 'if-match': a0.updatedAt },
      })
      expect(a1.status, JSON.stringify(a1.body)).toBe(200)
      expect(a1.body.updatedAt).not.toBe(a0.updatedAt)

      const b1 = await T.api('PUT', `${c.path}/${id}`, {
        ...H(quanly),
        body: c.body('3'),
        headers: { 'if-match': b0.updatedAt },
      })
      expect(b1.status).toBe(409)
      expect(b1.body.code).toBe('VERSION_CONFLICT')
      expect(b1.body.message).toContain('người khác')
      const now = (await T.api('GET', `${c.path}/${id}`, H())).body
      expect(now.lines[0].qty).toBe('2') // giữ bản của A
      expect(now.updatedAt).toBe(a1.body.updatedAt)

      // A lưu tiếp bằng updatedAt mới → được; B mở lại rồi lưu → được
      const a2 = await T.api('PUT', `${c.path}/${id}`, {
        ...H(),
        body: c.body('4'),
        headers: { 'if-match': a1.body.updatedAt },
      })
      expect(a2.status, JSON.stringify(a2.body)).toBe(200)
      const b2 = await T.api('PUT', `${c.path}/${id}`, {
        ...H(quanly),
        body: c.body('5'),
        headers: { 'if-match': a2.body.updatedAt },
      })
      expect(b2.status, JSON.stringify(b2.body)).toBe(200)
      // Không gửi If-Match → ghi đè như trước (app cũ)
      const old = await T.api('PUT', `${c.path}/${id}`, { ...H(), body: c.body('6') })
      expect(old.status, JSON.stringify(old.body)).toBe(200)
      expect((await T.api('GET', `${c.path}/${id}`, H())).body.lines[0].qty).toBe('6')
      await assertInvariants(T.t.pool)
    })

  it('2 người lưu cùng lúc bằng cùng 1 bản → đúng 1 người được', async () => {
    const created = await cmd(CASES[0]!.path, { action: 'draft', ...CASES[0]!.body('1') })
    const id = created.body.docId as string
    const v = (await T.api('GET', `${CASES[0]!.path}/${id}`, H())).body.updatedAt
    const rs = await Promise.all(
      [admin, quanly, admin, quanly].map((tok, i) =>
        T.api('PUT', `${CASES[0]!.path}/${id}`, {
          ...H(tok),
          body: CASES[0]!.body(String(i + 10)),
          headers: { 'if-match': v },
        }),
      ),
    )
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1)
    expect(rs.filter((r) => r.body.code === 'VERSION_CONFLICT')).toHaveLength(3)
  })

  it('If-Match dạng ETag có ngoặc kép được nhận; giá trị không phải thời điểm → VALIDATION_FAILED', async () => {
    const c = CASES[2]!
    const id = (await cmd(c.path, { action: 'draft', ...c.body('1') })).body.docId as string
    const v = (await T.api('GET', `${c.path}/${id}`, H())).body.updatedAt
    const ok = await T.api('PUT', `${c.path}/${id}`, {
      ...H(),
      body: c.body('2'),
      headers: { 'if-match': `"${v}"` },
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    const bad = await T.api('PUT', `${c.path}/${id}`, {
      ...H(),
      body: c.body('3'),
      headers: { 'if-match': 'abc' },
    })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
  })
})
