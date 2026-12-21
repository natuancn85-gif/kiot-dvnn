/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-066 — Đặt hàng nhập: giảm giá dòng / cả phiếu, chi phí nhập trả NCC, cần trả NCC, trả trước NCC bằng phiếu chi (tính vào
 * công nợ NCC); gửi lại cùng khóa không chi 2 lần; không đổi NCC khi đã trả trước; ẩn tiền khi không có quyền xem giá nhập.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let A: any
let B: any
let sup: string
let sup2: string
let cash: string
let costType: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const PO = '/api/v1/purchasing/purchase-orders'
const debtOf = async (id: string) =>
  (await T.api('GET', `/api/v1/partners/suppliers/${id}`, H())).body.debt as string
const fund = async () =>
  (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing as string

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  const cat = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm DHN 066' } }))
    .body
  const mk = async (name: string) =>
    (
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name, basePrice: '20000', unitName: 'Bao', categoryId: cat.id },
      })
    ).body
  A = await mk('Phân đạm 066')
  B = await mk('Phân kali 066')
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC 066' } })).body.id
  sup2 = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC 066 khác' } })).body
    .id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  const types: Record<string, string> = {}
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    types[t.systemCode ?? t.name] = t.id
  await cmd('POST', '/api/v1/cashbook/cash-docs', {
    docType: 'PT',
    fundId: cash,
    voucherTypeId: types.OPENING_BALANCE,
    amount: '10000000',
    payerPayeeName: 'Chủ cửa hàng',
  })
  costType = (
    await T.api('POST', '/api/v1/purchasing/cost-types', {
      ...H(),
      body: { name: 'Bốc xếp 066', kind: 'SUPPLIER', value: '0' },
    })
  ).body.id
}, 180_000)
afterAll(async () => T?.close())

describe('CR-066 — giá trị phiếu đặt hàng nhập', () => {
  it('giảm giá dòng + giảm giá phiếu + chi phí → cần trả NCC; sửa phiếu giữ đúng số', async () => {
    const r = await cmd('POST', PO, {
      action: 'confirm',
      supplierId: sup,
      lines: [
        { productId: A.id, qty: '10', unitPrice: '12000', discount: '5000' },
        { productId: B.id, qty: '3', unitPrice: '3333.33' },
      ],
      discount: '15000',
      costs: [
        { costTypeId: costType, amount: '20000' },
        { name: ' Phí cầu đường ', amount: '7000' },
      ],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    // 120.000 − 5.000 + làm tròn(9.999,99 = 10.000) = 125.000; cần trả = 125.000 − 15.000 + 27.000 = 137.000
    expect(r.body).toMatchObject({
      totalGoods: '125000',
      discount: '15000',
      costTotal: '27000',
      payable: '137000',
      depositPaid: '0',
      costs: [
        { costTypeId: costType, name: 'Bốc xếp 066', amount: '20000' },
        { costTypeId: null, name: 'Phí cầu đường', amount: '7000' },
      ],
    })
    expect(r.body.lines[0]).toMatchObject({ lineAmount: '120000', discount: '5000', netAmount: '115000' })
    const up = await T.api('PUT', `${PO}/${r.body.id}`, {
      ...H(),
      body: {
        supplierId: sup,
        lines: [{ productId: A.id, qty: '10', unitPrice: '12000' }],
        discount: '0',
        costs: [],
      },
    })
    expect(up.status, JSON.stringify(up.body)).toBe(200)
    expect(up.body).toMatchObject({
      totalGoods: '120000',
      discount: '0',
      costTotal: '0',
      payable: '120000',
      costs: [],
    })
    const list = (await T.api('GET', `${PO}?q=${r.body.code}`, H())).body
    expect(list.items[0].payable).toBe('120000')
    expect(list.sums.payable).toBe('120000')
  })

  it('chặn: giảm giá dòng > thành tiền, giảm giá phiếu > tiền hàng, chi phí âm / không tên / 0', async () => {
    const base = { action: 'draft', supplierId: sup }
    const bad = async (body: Record<string, unknown>, msg: RegExp) => {
      const r = await cmd('POST', PO, { ...base, ...body })
      expect(r.status, JSON.stringify(r.body)).toBe(400)
      expect(r.body.message).toMatch(msg)
    }
    await bad(
      { lines: [{ productId: A.id, qty: '1', unitPrice: '1000', discount: '1001' }] },
      /lớn hơn thành tiền/,
    )
    await bad(
      { lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }], discount: '2000' },
      /lớn hơn tổng tiền hàng/,
    )
    await bad(
      { lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }], costs: [{ name: 'X', amount: '-1' }] },
      /.+/,
    )
    await bad(
      { lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }], costs: [{ name: '  ', amount: '100' }] },
      /tên chi phí/,
    )
    await bad(
      { lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }], costs: [{ name: 'X', amount: '0' }] },
      /lớn hơn 0/,
    )
  })

  it('trả trước NCC lúc đặt: 1 phiếu chi, quỹ giảm, NCC nợ giảm; gửi lại cùng khóa không chi lần 2; trả thêm sau', async () => {
    const f0 = Number(await fund())
    const d0 = Number(await debtOf(sup))
    const key = randomUUID()
    const body = {
      action: 'confirm',
      supplierId: sup,
      lines: [{ productId: A.id, qty: '20', unitPrice: '10000' }],
      deposit: { fundId: cash, amount: '50000' },
    }
    const r = await cmd('POST', PO, body, {}, key)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.depositPaid).toBe('50000')
    expect(r.body.deposits).toHaveLength(1)
    expect(r.body.deposits[0].code).toMatch(/^PC/)
    expect(Number(await fund())).toBe(f0 - 50000)
    expect(Number(await debtOf(sup))).toBe(d0 - 50000)
    const again = await cmd('POST', PO, body, {}, key)
    expect(again.body.id).toBe(r.body.id)
    expect(Number(await fund())).toBe(f0 - 50000)
    expect(
      (await q(`SELECT count(*)::int AS n FROM cash_docs WHERE related_doc_id = $1`, [r.body.id]))[0].n,
    ).toBe(1)

    const k2 = randomUUID()
    const more = await cmd('POST', `${PO}/${r.body.id}/deposits`, { fundId: cash, amount: '30000' }, {}, k2)
    expect(more.status, JSON.stringify(more.body)).toBe(201)
    expect(more.body.depositPaid).toBe('80000')
    await cmd('POST', `${PO}/${r.body.id}/deposits`, { fundId: cash, amount: '30000' }, {}, k2)
    expect(Number(await fund())).toBe(f0 - 80000)
    // Đã trả trước → không đổi NCC.
    const sw = await T.api('PUT', `${PO}/${r.body.id}`, {
      ...H(),
      body: { supplierId: sup2, lines: [{ productId: A.id, qty: '20', unitPrice: '10000' }] },
    })
    expect(sw.status, JSON.stringify(sw.body)).toBe(400)
    expect(sw.body.message).toMatch(/không đổi nhà cung cấp/)
    // Nhập theo phiếu đặt → NCC nợ thêm tiền hàng, trừ phần đã trả trước.
    const wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
    const pn = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      purchaseOrderId: r.body.id,
      lines: [{ productId: A.id, qty: '20', unitPrice: '10000' }],
    })
    expect(pn.status, JSON.stringify(pn.body)).toBe(201)
    expect(Number(await debtOf(sup))).toBe(d0 - 80000 + 200000)
    // Hủy phiếu chi trả trước ở Sổ quỹ → số đã trả của phiếu đặt giảm.
    const pc = r.body.deposits[0].id
    const c = await cmd('POST', `/api/v1/cashbook/cash-docs/${pc}/cancel`, { reason: 'Trả nhầm' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect((await T.api('GET', `${PO}/${r.body.id}`, H())).body.depositPaid).toBe('30000')
    await assertInvariants(T.t.pool)
  })

  it('chặn trả trước: không có NCC, số tiền 0, phiếu đã hủy', async () => {
    const r = await cmd('POST', PO, {
      action: 'draft',
      lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }],
      deposit: { fundId: cash, amount: '1000' },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(400)
    expect(r.body.message).toMatch(/Chọn nhà cung cấp/)
    const o = (
      await cmd('POST', PO, {
        action: 'draft',
        supplierId: sup,
        lines: [{ productId: A.id, qty: '1', unitPrice: '1000' }],
      })
    ).body
    const z = await cmd('POST', `${PO}/${o.id}/deposits`, { fundId: cash, amount: '0' })
    expect(z.status).toBe(400)
    await cmd('POST', `${PO}/${o.id}/cancel`, { reason: 'Không đặt nữa' })
    const x = await cmd('POST', `${PO}/${o.id}/deposits`, { fundId: cash, amount: '1000' })
    expect(x.body.code).toBe('DOC_STATUS_INVALID')
    const ws = await cmd('POST', `${PO}/${o.id}/cancel`, { reason: '   ' })
    expect(ws.status).toBe(400)
  })

  it('không có quyền xem giá nhập: phiếu đã xác nhận ẩn giảm giá, chi phí, cần trả, đã trả', async () => {
    const r = (
      await cmd('POST', PO, {
        action: 'confirm',
        supplierId: sup,
        lines: [{ productId: B.id, qty: '2', unitPrice: '5000', discount: '1000' }],
        discount: '1000',
        costs: [{ name: 'Phí', amount: '2000' }],
      })
    ).body
    await q(
      `DELETE FROM role_permissions WHERE role_id = (SELECT role_id FROM user_branch_roles WHERE user_id = $1 AND branch_id = $2 LIMIT 1)
         AND permission_key = 'purchasing.price.view'`,
      [T.ids.manager, T.ids.b1],
    )
    const m = await T.token('quanly')
    const d = await T.api('GET', `${PO}/${r.id}`, { token: m, branch: T.ids.b1 })
    expect(d.status, JSON.stringify(d.body)).toBe(200)
    expect(d.body).toMatchObject({
      priceHidden: true,
      discount: '0',
      costTotal: '0',
      payable: '0',
      depositPaid: '0',
    })
    expect(d.body.lines[0]).toMatchObject({ discount: '0', netAmount: '0' })
    expect(d.body.costs[0].amount).toBe('0')
  })
})
