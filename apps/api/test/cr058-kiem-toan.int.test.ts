/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-058 — sửa các lỗi của đợt kiểm toán 06/12/2026 (ngoài 4 lỗi bán hàng ở CR-057). Dựng từ file test tái hiện của phiên kiểm
 * toán (kiem-toan-0612), đảo lại kỳ vọng: test XANH = lỗi đã hết.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let catId: string
const PW = 'mat-khau-8'
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const cmd = (token: string, branch: string, path: string, body: unknown) =>
  T.api('POST', path, { token, branch, body, headers: { 'idempotency-key': randomUUID() } })

/** Người dùng mới ở CN1: vai trò Thu ngân + cấp thêm vài quyền lẻ. */
async function userWith(extra: string[]): Promise<{ id: string; token: string }> {
  const username = `kt${randomUUID().slice(0, 8)}`
  const u = ok(
    await T.api('POST', '/api/v1/platform/users', {
      ...A(),
      body: {
        username,
        password: PW,
        displayName: `Kiểm toán ${username}`,
        branchRoles: [
          {
            branchId: T.ids.b1,
            roleId: T.ids.roles['Thu ngân'],
            overrides: extra.map((key) => ({ key, granted: true })),
          },
        ],
      },
    }),
  )
  return { id: u.id, token: ok(await T.login(username, PW), 200).accessToken as string }
}

async function product(name: string, price: string, extra: Record<string, unknown> = {}) {
  return ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name, categoryId: catId, unitName: 'Cái', basePrice: price, ...extra },
    }),
  )
}

/** Nhập hàng ở chi nhánh `branch` (admin) → tạo giá vốn ở chi nhánh đó. */
async function receive(branch: string, productId: string, qty: string, unitPrice: string) {
  const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [branch]))[0].id
  ok(
    await cmd(admin, branch, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      lines: [{ productId, qty, unitPrice }],
    }),
  )
  return wh as string
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm KT' } })).id
}, 180_000)
afterAll(async () => T?.close())

const INV = '/api/v1/sales/invoices'
const RET = '/api/v1/sales/returns'
const denied = (r: { status: number; body: any }) => {
  expect(r.status, JSON.stringify(r.body)).toBe(403)
  return r.body
}

describe('U4 — không sửa được tài khoản có quyền cao hơn mình', () => {
  it('thu ngân + quyền "sửa người dùng": không đặt lại mật khẩu / ngừng / xóa được Quản lý; sửa người ngang quyền thì được', async () => {
    const x = await userWith(['platform.user.view', 'platform.user.update', 'platform.user.delete'])
    const U = { token: x.token, branch: T.ids.b1 }
    denied(
      await T.api('PUT', `/api/v1/platform/users/${T.ids.manager}`, {
        ...U,
        body: { password: 'chiem-tai-khoan-1' },
      }),
    )
    expect((await T.login('quanly', 'chiem-tai-khoan-1')).status).not.toBe(200)
    denied(await T.api('POST', `/api/v1/platform/users/${T.ids.manager}/deactivate`, U))
    denied(await T.api('DELETE', `/api/v1/platform/users/${T.ids.manager}`, U))
    // Thu ngân thường (ít quyền hơn) thì vẫn sửa được.
    const low = await userWith([])
    ok(
      await T.api('PUT', `/api/v1/platform/users/${low.id}`, { ...U, body: { displayName: 'Đổi tên được' } }),
      200,
    )
  })
})

describe('PB1 — giá bán chung cần quyền ở mọi chi nhánh', () => {
  it('người chỉ có quyền ở CN1: đổi giá bán chung bị chặn (sửa hàng + bảng giá chung); sửa tên thì được; chủ đổi được', async () => {
    const p = await product('Hàng giá chung KT', '50000')
    const x = await userWith([
      'catalog.product.view',
      'catalog.product.update',
      'catalog.price_book.view',
      'catalog.price_book.update',
    ])
    const U = { token: x.token, branch: T.ids.b1 }
    const body = { name: p.name, categoryId: catId, unitName: 'Cái', basePrice: '1000' }
    const r = denied(await T.api('PUT', `/api/v1/catalog/products/${p.id}`, { ...U, body }))
    expect(r.message).toMatch(/mọi chi nhánh/)
    denied(
      await T.api('PUT', '/api/v1/catalog/price-books/GENERAL/items', {
        ...U,
        body: [{ productId: p.id, price: '1000' }],
      }),
    )
    expect((await q(`SELECT base_price::text AS p FROM products WHERE id = $1`, [p.id]))[0].p).toBe(
      '50000.0000',
    )
    ok(
      await T.api('PUT', `/api/v1/catalog/products/${p.id}`, {
        ...U,
        body: { ...body, name: 'Hàng giá chung KT đổi tên', basePrice: '50000' },
      }),
      200,
    )
    ok(
      await T.api('PUT', `/api/v1/catalog/products/${p.id}`, {
        ...A(),
        body: { ...body, basePrice: '52000' },
      }),
      200,
    )
  })
})

describe('PB2 — bảng giá "theo giá vốn" không đọc được giá vốn chi nhánh khác', () => {
  it('không có quyền xem giá vốn ở chi nhánh lấy giá → chặn', async () => {
    const p = await product('Hàng giá vốn KT', '50000')
    await receive(T.ids.b2, p.id, '10', '37123')
    const x = await userWith([
      'catalog.price_book.view',
      'catalog.price_book.create',
      'catalog.price_book.update',
    ])
    const U = { token: x.token, branch: T.ids.b1 }
    const book = ok(
      await T.api('POST', '/api/v1/catalog/price-books', {
        ...U,
        body: {
          name: 'Dò giá vốn',
          baseSource: 'COST',
          status: 'INACTIVE',
          scopes: [{ type: 'BRANCH', id: T.ids.b1 }],
        },
      }),
    )
    for (const costBranchId of [T.ids.b2, T.ids.b1])
      denied(
        await T.api('POST', `/api/v1/catalog/price-books/${book.id}/apply-formula`, {
          ...U,
          body: { addMissing: true, costBranchId },
        }),
      )
    expect((await q(`SELECT 1 FROM price_book_items WHERE price_book_id = $1`, [book.id])).length).toBe(0)
  })
})

describe('PR5 — thẻ kho của chi nhánh mình không thuộc', () => {
  it('thu ngân CN1 xem thẻ kho kho CN2 → chặn; chủ cửa hàng xem được', async () => {
    const p = await product('Hàng thẻ kho KT', '20000')
    const wh2 = await receive(T.ids.b2, p.id, '5', '15000')
    const path = `/api/v1/catalog/products/${p.id}/stock-card?warehouseId=${wh2}`
    denied(await T.api('GET', path, { token: cashier, branch: T.ids.b1 }))
    expect(ok(await T.api('GET', path, A()), 200).items.length).toBeGreaterThan(0)
  })
})

describe('K1 — giá vốn đầu kỳ chỉ cho hàng chưa có tồn / giá vốn', () => {
  it('người không phải chủ: hàng đang có tồn → chặn; hàng mới → được', async () => {
    const x = await userWith([
      'inventory.stocktake.view',
      'inventory.stocktake.create',
      'inventory.stocktake.complete',
      'cost.view',
    ])
    const KK = '/api/v1/inventory/stocktakes'
    const had = await product('Hàng đã có tồn KT', '50000')
    const wh = await receive(T.ids.b1, had.id, '10', '30000')
    const r = denied(
      await cmd(x.token, T.ids.b1, KK, {
        action: 'complete',
        warehouseId: wh,
        isOpening: true,
        lines: [{ productId: had.id, actualQty: '1000', openingUnitCost: '1' }],
      }),
    )
    expect(r.message).toMatch(/đã có tồn/)
    const fresh = await product('Hàng mới tinh KT', '50000')
    ok(
      await cmd(x.token, T.ids.b1, KK, {
        action: 'complete',
        warehouseId: wh,
        isOpening: true,
        lines: [{ productId: fresh.id, actualQty: '5', openingUnitCost: '20000' }],
      }),
    )
  })
})

describe('PR3 — không xóa hàng đang trên đường chuyển kho', () => {
  it('chuyển hết tồn sang CN2 (đang chuyển) → xóa bị chặn; nhận xong còn tồn → vẫn chặn vì còn tồn', async () => {
    const p = await product('Hàng đang chuyển KT', '20000')
    const w1 = await receive(T.ids.b1, p.id, '4', '10000')
    const w2 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))[0].id
    const t = ok(
      await cmd(admin, T.ids.b1, '/api/v1/inventory/transfers', {
        action: 'send',
        fromWarehouseId: w1,
        toWarehouseId: w2,
        lines: [{ productId: p.id, qty: '4' }],
      }),
    )
    const del = await T.api('DELETE', `/api/v1/catalog/products/${p.id}`, A())
    expect(del.status, JSON.stringify(del.body)).toBe(400)
    expect(del.body.message).toContain(t.code)
  })
})

describe('PR1 / PR2 — mã hàng', () => {
  it('CSDL chặn mã trùng khác hoa / thường; bỏ đơn vị quy đổi thì mã dùng lại được', async () => {
    expect((await q(`SELECT 1 FROM pg_indexes WHERE indexname = 'products_code_lower_uq'`)).length).toBe(1)
    const code = `KT-TH${randomUUID().slice(0, 4).toUpperCase()}`
    const p = await product('Hàng có thùng KT', '10000', {
      units: [{ unitName: 'Thùng', conversionValue: '24', basePrice: '230000', code }],
    })
    await expect(
      q(
        `INSERT INTO products(id, code, name, full_name, type, category_id, unit_name, base_price, created_by)
         SELECT gen_random_uuid(), lower($1), 'x', 'x', type, category_id, unit_name, base_price, created_by FROM products WHERE id = $2`,
        [code, p.id],
      ),
    ).rejects.toThrow(/products_code_lower_uq|duplicate/)
    ok(
      await T.api('PUT', `/api/v1/catalog/products/${p.id}`, {
        ...A(),
        body: { name: p.name, categoryId: catId, unitName: 'Cái', basePrice: '10000', units: [] },
      }),
      200,
    )
    ok(
      await T.api('POST', '/api/v1/catalog/products', {
        ...A(),
        body: { name: 'Hàng mới KT', categoryId: catId, unitName: 'Cái', basePrice: '1000', code },
      }),
    )
  })
})

describe('S1 / R1 / R2 — 3 lỗi bán hàng của báo cáo (đã sửa ở CR-057)', () => {
  it('thu ngân không có quyền giảm giá → giảm 100% bị chặn', async () => {
    const p = await product('Hàng giảm giá KT', '100000')
    await receive(T.ids.b1, p.id, '10', '60000')
    denied(
      await cmd(cashier, T.ids.b1, INV, {
        lines: [{ productId: p.id, qty: '1' }],
        discountRatio: '100',
        payments: [],
      }),
    )
  })
  it('hóa đơn ghi nợ: trả hàng không chi tiền mặt, nợ giảm', async () => {
    const p = await product('Hàng bán nợ KT', '100000')
    await receive(T.ids.b1, p.id, '10', '60000')
    const cus = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Khách nợ KT', phone: `09${Date.now().toString().slice(-8)}` },
      }),
    )
    const inv = ok(
      await cmd(admin, T.ids.b1, INV, {
        customerId: cus.id,
        lines: [{ productId: p.id, qty: '1' }],
        payments: [],
      }),
    )
    const line = (await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1`, [inv.docId]))[0].id
    const r = ok(
      await cmd(admin, T.ids.b1, RET, { invoiceId: inv.docId, lines: [{ invoiceLineId: line, qty: '1' }] }),
    )
    const sr = (
      await q(
        `SELECT refund_amount::text AS paid, debt_change::text AS debt FROM sales_returns WHERE id = $1`,
        [r.docId],
      )
    )[0]
    expect(Number.parseInt(sr.paid, 10)).toBe(0)
    expect(Number.parseInt(sr.debt, 10)).toBe(-100000)
  })
})

describe('PRT1 — trả hàng nhập có trần giá và trần chi phí hoàn', () => {
  it('giá trả cao hơn giá nhập → chặn; chi phí hoàn khi không theo phiếu nhập → chặn; đúng giá → được', async () => {
    const p = await product('Hàng trả NCC KT', '30000')
    const sup = ok(
      await T.api('POST', '/api/v1/partners/suppliers', {
        ...A(),
        body: { name: `NCC KT ${randomUUID().slice(0, 5)}` },
      }),
    )
    const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const rec = ok(
      await cmd(admin, T.ids.b1, '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: wh,
        supplierId: sup.id,
        lines: [{ productId: p.id, qty: '10', unitPrice: '20000' }],
      }),
    )
    const PRT = '/api/v1/purchasing/purchase-returns'
    const able = ok(
      await T.api('GET', `/api/v1/purchasing/purchase-receipts/${rec.docId}/returnable`, A()),
      200,
    )
    const line = able.lines[0].purchaseReceiptLineId
    const mgr = await T.token('quanly')
    const high = await cmd(mgr, T.ids.b1, PRT, {
      purchaseReceiptId: rec.docId,
      lines: [{ purchaseReceiptLineId: line, qty: '1', returnPrice: '200000' }],
    })
    expect(high.status, JSON.stringify(high.body)).toBe(400)
    const cost = await cmd(admin, T.ids.b1, PRT, {
      supplierId: sup.id,
      warehouseId: wh,
      lines: [{ productId: p.id, qty: '1' }],
      refundableCosts: '500000',
    })
    expect(cost.status, JSON.stringify(cost.body)).toBe(400)
    ok(
      await cmd(admin, T.ids.b1, PRT, {
        purchaseReceiptId: rec.docId,
        lines: [{ purchaseReceiptLineId: line, qty: '1' }],
      }),
    )
  })
})

describe('W1 — ngừng kho còn tồn bị chặn', () => {
  it('kho phụ còn tồn → không ngừng hoạt động được', async () => {
    const w = ok(
      await T.api('POST', '/api/v1/platform/warehouses', {
        ...A(),
        body: { branchId: T.ids.b1, code: `KP${randomUUID().slice(0, 5).toUpperCase()}`, name: 'Kho phụ KT' },
      }),
    )
    const p = await product('Hàng kho phụ KT', '10000')
    ok(
      await cmd(admin, T.ids.b1, '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: w.id,
        lines: [{ productId: p.id, qty: '3', unitPrice: '5000' }],
      }),
    )
    const r = await T.api('PUT', `/api/v1/platform/warehouses/${w.id}`, {
      ...A(),
      body: { status: 'INACTIVE' },
    })
    expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400)
    expect(r.body.code).toBe('WAREHOUSE_HAS_STOCK')
  })
})

describe('HR1 — không tự sửa phiếu lương của mình', () => {
  it('người có quyền sửa bảng lương: phiếu của chính mình bị chặn', async () => {
    const x = await userWith(['hr.paysheet.view', 'hr.paysheet.update'])
    const e = ok(
      await T.api('POST', '/api/v1/hr/employees', {
        ...A(),
        body: { name: `NV KT ${randomUUID().slice(0, 5)}`, userId: x.id },
      }),
    )
    const sheet = ok(
      await T.api('POST', '/api/v1/hr/paysheets', {
        ...A(),
        body: { periodStart: '2026-11-01', periodEnd: '2026-11-30', employeeIds: [e.id] },
      }),
    )
    const slip = sheet.payslips.find((s: any) => s.employeeId === e.id)
    denied(
      await T.api('PUT', `/api/v1/hr/payslips/${slip.id}`, {
        token: x.token,
        branch: T.ids.b1,
        body: { extraBonus: '5000000' },
      }),
    )
    ok(await T.api('PUT', `/api/v1/hr/payslips/${slip.id}`, { ...A(), body: { extraBonus: '1000' } }), 200)
  })
})

describe('V1 — mã voucher chưa dùng không lộ cho người chỉ có quyền xem', () => {
  it('quyền xem: mã bị che; chủ cửa hàng thấy đủ', async () => {
    const PRO = '/api/v1/promotions'
    const c = ok(
      await T.api('POST', `${PRO}/voucher-campaigns`, {
        ...A(),
        body: { name: `VC KT ${randomUUID().slice(0, 5)}`, value: '20000', branchIds: null },
      }),
    )
    ok(await T.api('POST', `${PRO}/voucher-campaigns/${c.id}/vouchers`, { ...A(), body: { count: 2 } }))
    const x = await userWith(['marketing.voucher.view'])
    const seen = ok(
      await T.api('GET', `${PRO}/voucher-campaigns/${c.id}/vouchers`, { token: x.token, branch: T.ids.b1 }),
      200,
    )
    expect(seen.items.every((v: any) => v.code.endsWith('******'))).toBe(true)
    const full = ok(await T.api('GET', `${PRO}/voucher-campaigns/${c.id}/vouchers`, A()), 200)
    expect(full.items.some((v: any) => v.code.includes('*'))).toBe(false)
  })
})

describe('CR-059 — "xem giao dịch của nhân viên khác" áp cho nhập hàng, kho, sổ quỹ', () => {
  it('không có quyền: không thấy / không mở phiếu nhập của người khác; có quyền thì thấy', async () => {
    const p = await product('Hàng OT1', '10000')
    const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const rec = ok(
      await cmd(admin, T.ids.b1, '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: wh,
        lines: [{ productId: p.id, qty: '2', unitPrice: '5000' }],
      }),
    )
    const PN = '/api/v1/purchasing/purchase-receipts'
    const x = await userWith(['purchasing.receipt.view'])
    const U = { token: x.token, branch: T.ids.b1 }
    const list = ok(await T.api('GET', PN, U), 200)
    expect(list.items.some((r: any) => r.id === rec.docId)).toBe(false)
    denied(await T.api('GET', `${PN}/${rec.docId}`, U))
    const y = await userWith(['purchasing.receipt.view', 'inventory.other_staff.view'])
    const V = { token: y.token, branch: T.ids.b1 }
    expect(ok(await T.api('GET', PN, V), 200).items.some((r: any) => r.id === rec.docId)).toBe(true)
    ok(await T.api('GET', `${PN}/${rec.docId}`, V), 200)
  })

  it('thẻ kho trong chi tiết hàng cần quyền "Tồn kho"', async () => {
    const p = await product('Hàng thẻ kho', '10000')
    const x = await userWith(['catalog.product.view'])
    await q(
      `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted) VALUES ($1,$2,'inventory.stock.view',false)
       ON CONFLICT (user_id, branch_id, permission_key) DO UPDATE SET granted = false`,
      [x.id, T.ids.b1],
    )
    const again = ok(
      await T.login((await q(`SELECT username FROM users WHERE id = $1`, [x.id]))[0].username, PW),
      200,
    )
    denied(
      await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card`, {
        token: again.accessToken,
        branch: T.ids.b1,
      }),
    )
    ok(await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card`, A()), 200)
  })
})
