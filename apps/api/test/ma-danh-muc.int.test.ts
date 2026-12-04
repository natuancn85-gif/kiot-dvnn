/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Bộ đếm mã danh mục đi sau mã đã có (thử 10 tài khoản 03/12/2026): dữ liệu chuyển từ KiotViet có KH014599, NCC000060, SP000389
 * nhưng bộ đếm mới ở 11 / 3 / 27 → tạo khách / NCC / hàng không gõ mã bị "trùng mã". Mã tự sinh phải nhảy qua mã đã có.
 * CR-044 (thử 100 lần T1): app chạy bằng tài khoản chỉ có quyền app_rw (như chạy thật) — trước đây setval báo
 * "permission denied for sequence" → HTTP 500 mà test (chạy bằng chủ CSDL) không bắt được.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)

beforeAll(async () => {
  T = await bootApp({}, { asAppRole: true })
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm mã thử' } })).body
    .id
}, 180_000)
afterAll(async () => T?.close())

const next = async (seq: string) => BigInt((await q(`SELECT last_value::text AS v FROM ${seq}`))[0].v)

describe('Mã danh mục tự sinh không trùng mã đã có', () => {
  it('khách: mã KH đã có vượt bộ đếm (như chuyển từ KiotViet) → mã mới nhảy qua, không báo trùng', async () => {
    const n = await next('seq_code_kh')
    const taken = `KH${String(n + 1n).padStart(6, '0')}`
    const far = `KH${String(n + 500n).padStart(6, '0')}`
    for (const code of [taken, far]) {
      const r = await T.api('POST', '/api/v1/partners/customers', {
        ...H(),
        body: { code, name: `Khách cũ ${code}` },
      })
      expect(r.status).toBe(201)
    }
    const a = await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách mới 1' } })
    expect(a.status).toBe(201)
    expect(a.body.code).toBe(`KH${String(n + 501n).padStart(6, '0')}`)
    // lần sau đi tiếp, không kiểm lại từ đầu
    const b = await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: 'Khách mới 2' } })
    expect(b.body.code).toBe(`KH${String(n + 502n).padStart(6, '0')}`)
  })

  it('NCC: cùng lỗi, cùng cách sửa', async () => {
    const n = await next('seq_code_ncc')
    await T.api('POST', '/api/v1/partners/suppliers', {
      ...H(),
      body: { code: `NCC${String(n + 1n).padStart(6, '0')}`, name: 'NCC cũ' },
    })
    await T.api('POST', '/api/v1/partners/suppliers', {
      ...H(),
      body: { code: `NCC${String(n + 60n).padStart(6, '0')}`, name: 'NCC cũ 60' },
    })
    const r = await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC mới' } })
    expect(r.status).toBe(201)
    expect(r.body.code).toBe(`NCC${String(n + 61n).padStart(6, '0')}`)
  })

  it('hàng hóa: mã SP gõ tay / nhập Excel vượt bộ đếm → mã mới nhảy qua; mã khác dạng (TT-0001, SPA12) không ảnh hưởng', async () => {
    const n = await next('seq_code_sp')
    const mk = (body: Record<string, unknown>) =>
      T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { categoryId: catId, unitName: 'Cái', basePrice: '10000', ...body },
      })
    expect((await mk({ code: `SP${String(n + 1n).padStart(6, '0')}`, name: 'Hàng cũ 1' })).status).toBe(201)
    expect((await mk({ code: `SP${String(n + 362n).padStart(6, '0')}`, name: 'Hàng cũ 362' })).status).toBe(
      201,
    )
    expect((await mk({ code: 'SPA12', name: 'Hàng mã chữ' })).status).toBe(201)
    const r = await mk({ name: 'Hàng mới' })
    expect(r.status).toBe(201)
    expect(r.body.code).toBe(`SP${String(n + 363n).padStart(6, '0')}`)
  })

  it('nhiều người cùng tạo khách khi bộ đếm đụng mã đã có → không ai bị lỗi, mã không trùng', async () => {
    const n = await next('seq_code_kh')
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { code: `KH${String(n + 1n).padStart(6, '0')}`, name: 'Khách chặn' },
    })
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { code: `KH${String(n + 200n).padStart(6, '0')}`, name: 'Khách chặn xa' },
    })
    const rs = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: `Khách song song ${i}` } }),
      ),
    )
    expect(rs.map((r) => r.status)).toEqual(Array(8).fill(201))
    const codes = rs.map((r: any) => r.body.code)
    expect(new Set(codes).size).toBe(8)
    // mã trống ở giữa (n+2…n+199) vẫn được dùng; chỉ cần không trùng mã đã có
    for (const c of codes) expect([n + 1n, n + 200n]).not.toContain(BigInt(c.slice(2)))
  })

  it('đẩy bộ đếm sau chuyển dữ liệu (POST /admin/code-counters/sync): bộ đếm lên mã lớn nhất, không lùi; chỉ Chủ cửa hàng', async () => {
    const n = await next('seq_code_ncc')
    const far = n + 900n
    await T.api('POST', '/api/v1/partners/suppliers', {
      ...H(),
      body: { code: `NCC${String(far).padStart(6, '0')}`, name: 'NCC chuyển dữ liệu' },
    })
    const r = await T.api('POST', '/api/v1/admin/code-counters/sync', H())
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body.counters.find((x: any) => x.prefix === 'NCC').next).toBe(
      `NCC${String(far + 1n).padStart(6, '0')}`,
    )
    expect(await next('seq_code_ncc')).toBe(far)
    // chạy lại không lùi / không nhảy thêm
    await T.api('POST', '/api/v1/admin/code-counters/sync', H())
    expect(await next('seq_code_ncc')).toBe(far)
    const m = await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC sau đẩy' } })
    expect(m.body.code).toBe(`NCC${String(far + 1n).padStart(6, '0')}`)
    const qly = await T.token('quanly')
    const denied = await T.api('POST', '/api/v1/admin/code-counters/sync', { token: qly, branch: T.ids.b1 })
    expect(denied.body.code).toBe('PERMISSION_DENIED')
  })
})
