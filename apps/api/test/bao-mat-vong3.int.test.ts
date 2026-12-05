/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Rà bảo mật vòng 3 (05/12/2026, CR-047): nhân viên vượt quyền để sửa số liệu tiền —
 * trả hàng không theo hóa đơn (rút tiền két), bảng giá gọi thẳng API, hóa đơn offline sửa giá / bảng giá vượt quyền.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let cashier: string
let productId: string
const PW = 'mat-khau-8'
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const cmd = (token: string, path: string, body: unknown) =>
  T.api('POST', path, { token, branch: T.ids.b1, body, headers: { 'idempotency-key': randomUUID() } })
const RET = '/api/v1/sales/returns'
const QUOTE = '/api/v1/sales/invoices/quote'

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  cashier = await T.token('thungan')
  const cat = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm V3' } })).id
  productId = ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name: 'Hàng V3', categoryId: cat, unitName: 'Cái', basePrice: '10000' },
    }),
  ).id
}, 180_000)
afterAll(async () => T?.close())

describe('Trả hàng không theo hóa đơn — quyền riêng, giá trả không vượt giá bán', () => {
  it('thu ngân mặc định không trả nhanh; người được cấp nhưng không có quyền sửa giá thì không trả cao hơn giá bán', async () => {
    const r = await cmd(cashier, RET, { lines: [{ productId, qty: '1', unitPrice: '9000000' }] })
    expect(r.status).toBe(403)
    expect(r.body.code).toBe('PERMISSION_DENIED')
    // Vai trò Thu ngân + cấp thêm "trả không theo hóa đơn".
    const username = `v3${randomUUID().slice(0, 6)}`
    ok(
      await T.api('POST', '/api/v1/platform/users', {
        ...A(),
        body: {
          username,
          password: PW,
          displayName: 'Thu ngân trả nhanh',
          branchRoles: [
            {
              branchId: T.ids.b1,
              roleId: T.ids.roles['Thu ngân'],
              overrides: [{ key: 'sales.return.without_invoice', granted: true }],
            },
          ],
        },
      }),
    )
    const tk = ok(await T.login(username, PW), 200).accessToken as string
    const high = await cmd(tk, RET, { lines: [{ productId, qty: '1', unitPrice: '10001' }] })
    expect(high.status).toBe(403)
    expect(high.body.code).toBe('PERMISSION_DENIED')
    const neg = await cmd(tk, RET, { lines: [{ productId, qty: '1', unitPrice: '-1' }] })
    expect(neg.status).toBeGreaterThanOrEqual(400)
    // Đúng giá bán → qua kiểm quyền (có thể vướng quỹ âm, nhưng không phải lỗi quyền).
    const fine = await cmd(tk, RET, { lines: [{ productId, qty: '1', unitPrice: '10000' }] })
    expect(fine.body.code, JSON.stringify(fine.body)).not.toBe('PERMISSION_DENIED')
    // Quản lý (có quyền sửa giá) vẫn trả cao hơn được.
    const mgr = await cmd(manager, RET, { lines: [{ productId, qty: '1', unitPrice: '12000' }] })
    expect(mgr.body.code, JSON.stringify(mgr.body)).not.toBe('PERMISSION_DENIED')
  })

  it('vai trò Thu ngân không có quyền mới; Quản lý chi nhánh có', async () => {
    const has = async (role: string) =>
      (
        await q(
          `SELECT 1 FROM role_permissions WHERE role_id = $1 AND permission_key = 'sales.return.without_invoice'`,
          [T.ids.roles[role]],
        )
      ).length > 0
    expect(await has('Thu ngân')).toBe(false)
    expect(await has('Quản lý chi nhánh')).toBe(true)
  })
})

describe('Bảng giá — máy chủ kiểm phạm vi và quyền đổi bảng giá', () => {
  let forManager: string
  let forBranch: string
  const book = async (name: string, scopes: { type: string; id: string }[], price: string) => {
    const id = ok(await T.api('POST', '/api/v1/catalog/price-books', { ...A(), body: { name, scopes } })).id
    await T.api('PUT', `/api/v1/catalog/price-books/${id}/items`, { ...A(), body: [{ productId, price }] })
    return id as string
  }
  const quote = (token: string, priceBookId: string | null) =>
    T.api('POST', QUOTE, { token, branch: T.ids.b1, body: { priceBookId, lines: [{ productId, qty: '1' }] } })

  beforeAll(async () => {
    forManager = await book('Giá riêng quản lý', [{ type: 'USER', id: T.ids.manager }], '1000')
    forBranch = await book('Giá CN1', [{ type: 'BRANCH', id: T.ids.b1 }], '9000')
  })

  it('bảng giá chỉ cho người khác → thu ngân / quản lý khác đều không dùng được qua API', async () => {
    const r = await quote(cashier, forManager)
    expect(r.status).toBe(403)
    expect(ok(await quote(manager, forManager), 200).payable ?? '').toBe('1000')
  })

  it('thu ngân không có quyền đổi bảng giá: chỉ dùng bảng giá tự chọn (Giá CN1), không về Bảng giá chung', async () => {
    const own = await quote(cashier, forBranch)
    expect(own.status, JSON.stringify(own.body)).toBeLessThan(300)
    expect(own.body.payable).toBe('9000')
    const general = await quote(cashier, 'GENERAL')
    expect(general.status).toBe(403)
    // Quản lý có quyền đổi → chọn Bảng giá chung được.
    expect((await quote(manager, 'GENERAL')).status).toBeLessThan(300)
  })

  it('hóa đơn offline dùng bảng giá không được phép → "cần xem" + báo ngay cho Chủ cửa hàng', async () => {
    const s = ok(
      await T.api('POST', '/api/v1/auth/pos-session', {
        token: cashier,
        body: { installId: randomUUID(), branchId: T.ids.b1 },
      }),
      200,
    )
    const r = computeInvoice({
      lines: [{ qty: '1', unitPrice: '1000', vatRate: '0' }],
      taxMode: 'NONE',
      cashRounding: 'NONE',
    })
    const now = new Date()
    const item = {
      clientUuid: randomUUID(),
      deviceSeq: 1,
      code: `HDO-${s.device.code}-000001`,
      deviceSoldAt: now.toISOString(),
      clockOffsetMs: 0,
      clockSampledAt: new Date(now.getTime() - 60_000).toISOString(),
      monotonicElapsedMs: 60_000,
      catalogTxid: '1',
      invoice: {
        customerId: null,
        priceBookId: forManager,
        lines: [{ productId, qty: '1', unitPrice: '1000', basePrice: '1000', vatRate: '0' }],
        payments: [{ method: 'CASH', amount: r.payable.toString() }],
        taxMode: 'NONE',
        cashRounding: 'NONE',
        computed: {
          payable: r.payable.toString(),
          total: r.total.toString(),
          preTaxTotal: r.preTaxTotal.toString(),
          vatTotal: r.vatTotal.toString(),
        },
      },
    }
    const [res] = ok(
      await T.api('POST', '/api/v1/sync/offline-invoices', {
        token: s.accessToken,
        branch: T.ids.b1,
        body: { items: [item] },
      }),
      200,
    )
    expect(res.status).toBe('ACCEPTED')
    expect(res.warnings.map((w: any) => w.code)).toContain('PRICE_BOOK_NOT_ALLOWED')
    const n = await q(`SELECT user_id FROM notifications WHERE template = 'offline.risky'`)
    expect(n.map((x) => x.user_id)).toContain(T.ids.admin)
  })
})
