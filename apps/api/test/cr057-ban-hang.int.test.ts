/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-057 — 4 lỗi nặng phần bán hàng (kiểm toán 06/12/2026):
 * 1. Không có quyền "Giảm giá hóa đơn" → không được giảm giá (mặc định mức tối đa = 0).
 * 2. Có quyền mà giảm giá → Chủ cửa hàng nhận báo động.
 * 3. Thu khác (phụ thu) không hoàn 2 lần; hoàn thì người lập thấy cảnh báo + Chủ cửa hàng nhận báo động.
 * 4. Trả hàng: phần trả bằng voucher không hoàn ra tiền; khách còn nợ → trừ nợ trước, không chi tiền mặt; gửi `refunds: []` = không chi.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let wh: string
let cash: string
let sup: string
let catId: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const C = (): Partial<Call> => ({ token: cashier })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const RET = '/api/v1/sales/returns'
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
let pSeq = 0
const product = async (price: string) => {
  const p = ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...H(),
      body: {
        name: `Hàng CR057 ${++pSeq}`,
        categoryId: catId,
        unitName: 'Cái',
        basePrice: price,
        barcode: `9957${String(pSeq).padStart(8, '0')}`,
      },
    }),
  )
  ok(
    await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: p.id, qty: '50', unitPrice: '10000' }],
    }),
  )
  return p.id as string
}
const customer = async () =>
  ok(
    await T.api('POST', '/api/v1/partners/customers', {
      ...H(),
      body: { name: `Khách CR057 ${++pSeq}`, phone: `09057${String(pSeq).padStart(5, '0')}` },
    }),
  ).id as string
const fund = async () =>
  (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing as string
const ownerNotes = (template: string) =>
  q(`SELECT data FROM notifications WHERE user_id = $1 AND template = $2 ORDER BY created_at`, [
    T.ids.admin,
    template,
  ])
const grant = (key: string) =>
  q(`INSERT INTO role_permissions(role_id, permission_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
    cashierRole,
    key,
  ])
const revoke = (key: string) =>
  q(`DELETE FROM role_permissions WHERE role_id = $1 AND permission_key = $2`, [cashierRole, key])
let cashierRole: string

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm CR057' } })).id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC CR057' } })).id
  cashierRole = (
    await q(`SELECT role_id FROM user_branch_roles WHERE user_id = $1 AND branch_id = $2`, [
      T.ids.cashier,
      T.ids.b1,
    ])
  )[0].role_id
  await revoke('sales.discount.limit')
  await revoke('sales.price.edit')
  cashier = await T.token('thungan')
}, 180_000)
afterAll(async () => T?.close())

describe('CR-057 — giảm giá theo quyền + báo động', () => {
  it('thu ngân không có quyền: giảm giá dòng / hóa đơn đều bị chặn; bán đúng giá thì được, không báo động', async () => {
    const p = await product('50000')
    const line = await cmd(
      'POST',
      INV,
      {
        lines: [{ productId: p, qty: '1', lineDiscount: '1000' }],
        payments: [{ method: 'CASH', amount: '49000' }],
      },
      C(),
    )
    expect(line.status).toBe(403)
    expect(line.body.message).toMatch(/không có quyền giảm giá/)
    const doc = await cmd(
      'POST',
      INV,
      {
        lines: [{ productId: p, qty: '1' }],
        discountRatio: '1',
        payments: [{ method: 'CASH', amount: '49500' }],
      },
      C(),
    )
    expect(doc.status).toBe(403)
    const before = (await ownerNotes('sales.discount_given')).length
    ok(
      await cmd(
        'POST',
        INV,
        { lines: [{ productId: p, qty: '1' }], payments: [{ method: 'CASH', amount: '50000' }] },
        C(),
      ),
    )
    expect((await ownerNotes('sales.discount_given')).length).toBe(before)
    await check()
  })

  it('thu ngân được cấp quyền: giảm giá được, Chủ cửa hàng nhận báo động đủ số; chủ tự giảm thì không báo', async () => {
    await grant('sales.discount.limit')
    cashier = await T.token('thungan')
    try {
      const p = await product('50000')
      const before = (await ownerNotes('sales.discount_given')).length
      const r = ok(
        await cmd(
          'POST',
          INV,
          {
            lines: [{ productId: p, qty: '2', lineDiscount: '5000' }],
            discount: '3000',
            payments: [{ method: 'CASH', amount: '92000' }],
          },
          C(),
        ),
      )
      const notes = await ownerNotes('sales.discount_given')
      expect(notes.length).toBe(before + 1)
      expect(notes.at(-1)!.data).toMatchObject({
        code: r.code,
        lineDiscount: '5000',
        docDiscount: '3000',
        total: '8000',
        payable: '92000',
      })
      expect(notes.at(-1)!.data.by).toBeTruthy()
      ok(
        await cmd('POST', INV, {
          lines: [{ productId: p, qty: '1', lineDiscount: '5000' }],
          payments: [{ method: 'CASH', amount: '45000' }],
        }),
      )
      expect((await ownerNotes('sales.discount_given')).length).toBe(before + 1)
      await check()
    } finally {
      await revoke('sales.discount.limit')
      cashier = await T.token('thungan')
    }
  })
})

describe('CR-057 — thu khác (phụ thu) khi trả hàng', () => {
  it('hoàn thu khác 1 lần; lần trả sau hoàn tiếp bị chặn; người lập thấy cảnh báo, chủ nhận báo động', async () => {
    ok(
      await T.api('PUT', '/api/v1/platform/settings', {
        ...H(),
        body: [{ scope: 'SYSTEM', key: 'surcharge_enabled', value: true }],
      }),
      200,
    )
    const st = ok(
      await T.api('POST', '/api/v1/sales/surcharge-types', {
        ...H(),
        body: { name: `Phí giao CR057 ${++pSeq}`, refundable: true },
      }),
    )
    const p = await product('50000')
    const inv = ok(
      await cmd('POST', INV, {
        lines: [{ productId: p, qty: '2' }],
        surcharges: [{ surchargeTypeId: st.id, amount: '20000' }],
        payments: [{ method: 'CASH', amount: '120000' }],
      }),
    )
    const lineId = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines[0].invoiceLineId
    await grant('sales.return.create')
    cashier = await T.token('thungan')
    const before = (await ownerNotes('sales.surcharge_refunded')).length
    const r1 = ok(
      await cmd(
        'POST',
        RET,
        {
          invoiceId: inv.docId,
          lines: [{ invoiceLineId: lineId, qty: '1' }],
          surcharges: [{ surchargeTypeId: st.id, amount: '20000' }],
        },
        C(),
      ),
    )
    expect(r1.warnings.map((w: any) => w.code)).toContain('SURCHARGE_REFUNDED')
    const notes = await ownerNotes('sales.surcharge_refunded')
    expect(notes.length).toBe(before + 1)
    expect(notes.at(-1)!.data).toMatchObject({ code: r1.code, amount: '20000', invoiceCode: inv.code })
    // Màn hình trả hàng: thu khác này không còn gì để hoàn.
    const again = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body
    expect(again.surcharges[0]).toMatchObject({ amount: '0', refundable: false })
    const r2 = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: lineId, qty: '1' }],
      surcharges: [{ surchargeTypeId: st.id, amount: '20000' }],
    })
    expect(r2.status).toBe(400)
    expect(r2.body.message).toMatch(/đã hoàn 20000/)
    // Hủy phiếu trả đầu → hoàn lại được.
    ok(await cmd('POST', `${RET}/${r1.docId}/cancel`, { reason: 'thử' }), 200)
    const r3 = ok(
      await cmd('POST', RET, {
        invoiceId: inv.docId,
        lines: [{ invoiceLineId: lineId, qty: '1' }],
        surcharges: [{ surchargeTypeId: st.id, amount: '15000' }],
      }),
    )
    expect(r3.docId).toBeTruthy()
    const r4 = await cmd('POST', RET, {
      invoiceId: inv.docId,
      lines: [{ invoiceLineId: lineId, qty: '1' }],
      surcharges: [{ surchargeTypeId: st.id, amount: '6000' }],
    })
    expect(r4.status).toBe(400)
    await check()
  })
})

describe('CR-057 — tiền hoàn khi trả hàng', () => {
  it('hóa đơn bán nợ: trả hàng không chi tiền mặt mà trừ nợ; cố chi tiền → chặn', async () => {
    const p = await product('50000')
    const c = await customer()
    const inv = ok(
      await cmd('POST', INV, {
        customerId: c,
        lines: [{ productId: p, qty: '2' }],
        payments: [{ method: 'CASH', amount: '30000' }],
      }),
    )
    const lineId = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines[0].invoiceLineId
    const body = { invoiceId: inv.docId, lines: [{ invoiceLineId: lineId, qty: '1' }] }
    const qt = ok(await T.api('POST', `${RET}/quote`, { ...H(), body }), 200)
    expect(qt.totals.payable).toBe('50000')
    expect(qt.maxCashRefund).toBe('0')
    const force = await cmd('POST', RET, { ...body, refunds: [{ method: 'CASH', amount: '50000' }] })
    expect(force.status).toBe(400)
    expect(force.body.message).toMatch(/trừ nợ trước/)
    const f0 = await fund()
    ok(await cmd('POST', RET, body))
    expect(await fund()).toBe(f0)
    const debt = (await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.debt
    expect(debt).toBe('20000')
    // Trả nốt: nợ còn 20.000, hàng trả 50.000 → chỉ chi ra 30.000 (đúng số khách đã trả).
    const qt2 = ok(await T.api('POST', `${RET}/quote`, { ...H(), body }), 200)
    expect(qt2.maxCashRefund).toBe('30000')
    ok(await cmd('POST', RET, body))
    expect(Number.parseInt(f0, 10) - Number.parseInt(await fund(), 10)).toBe(30000)
    expect((await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.debt).toBe('0')
    await check()
  })

  it('gửi refunds rỗng = không chi tiền (ghi có cho khách), không còn tự hoàn đủ tiền mặt', async () => {
    const p = await product('50000')
    const c = await customer()
    const inv = ok(
      await cmd('POST', INV, {
        customerId: c,
        lines: [{ productId: p, qty: '1' }],
        payments: [{ method: 'CASH', amount: '50000' }],
      }),
    )
    const lineId = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines[0].invoiceLineId
    const f0 = await fund()
    ok(
      await cmd('POST', RET, {
        invoiceId: inv.docId,
        lines: [{ invoiceLineId: lineId, qty: '1' }],
        refunds: [],
      }),
    )
    expect(await fund()).toBe(f0)
    expect((await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.debt).toBe('-50000')
    await check()
  })

  it('hóa đơn trả một phần bằng voucher: phần voucher không hoàn ra tiền', async () => {
    const PRO = '/api/v1/promotions'
    const camp = ok(
      await T.api('POST', `${PRO}/voucher-campaigns`, {
        ...H(),
        body: { name: `Voucher CR057 ${++pSeq}`, value: '30000', minInvoiceTotal: '1000' },
      }),
    )
    const code = ok(
      await T.api('POST', `${PRO}/voucher-campaigns/${camp.id}/vouchers`, { ...H(), body: { count: 1 } }),
    ).items[0].code
    const p = await product('50000')
    const inv = ok(
      await cmd('POST', INV, {
        lines: [{ productId: p, qty: '2' }],
        payments: [
          { method: 'VOUCHER', amount: '0', voucherCode: code },
          { method: 'CASH', amount: '70000' },
        ],
      }),
    )
    const lineId = (await T.api('GET', `${INV}/${inv.docId}/returnable`, H())).body.lines[0].invoiceLineId
    const f0 = await fund()
    // Trả cả 2: tiền hàng 100.000 nhưng khách chỉ trả 70.000 tiền thật → hoàn 70.000.
    const r = ok(
      await cmd('POST', RET, { invoiceId: inv.docId, lines: [{ invoiceLineId: lineId, qty: '2' }] }),
    )
    expect(r.warnings.map((w: any) => w.code)).toContain('NON_CASH_NOT_REFUNDED')
    expect(Number.parseInt(f0, 10) - Number.parseInt(await fund(), 10)).toBe(70000)
    await check()
  })
})
