/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S16 — ca làm việc / kết ca (04 C5):
 * - máy bán ở chi nhánh bắt kết ca: chưa mở ca → SHIFT_NOT_OPEN; mở 2 ca → SHIFT_ALREADY_OPEN; gửi lại cùng khóa → ca cũ.
 * - tiền mặt cuối ca = đầu ca + Σ thu tiền mặt − Σ chi tiền mặt trong ca (tính tay từ cash_vouchers).
 * - hủy hóa đơn của ca đã đóng → ca cũ không đổi (số đã chốt), ghi chú "có chứng từ bị hủy sau khi đóng ca".
 * - quyền hủy của thu ngân: chỉ hóa đơn của mình trong CA ĐANG MỞ.
 * - đóng ca song song với bán: số chốt = đúng các phiếu đã ghi trước khi đóng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let pos: string // thu ngân đăng nhập trên máy bán
let wh: string
let sup: string
let catId: string
let expenseType: string
let cashFund: string
let bank: string
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const P = (extra: Partial<Call> = {}): Call => ({ token: pos, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Call, key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const INV = '/api/v1/sales/invoices'
const SH = '/api/v1/sales/shifts'

let pSeq = 0
const product = async (price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name: `Hàng ca ${++pSeq}`,
      categoryId: catId,
      unitName: 'Cái',
      basePrice: price,
      barcode: `8816${String(pSeq).padStart(8, '0')}`,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  const rc = await cmd(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId: r.body.id, qty: '100', unitPrice: '1000' }],
    },
    H(),
  )
  expect(rc.status, JSON.stringify(rc.body)).toBe(201)
  return r.body.id as string
}
const sell = (c: Call, productId: string, qty: string, payments: unknown[], expectedTotal?: string) =>
  cmd('POST', INV, { lines: [{ productId, qty }], payments, ...(expectedTotal ? { expectedTotal } : {}) }, c)
const cash = (amount: string) => ({ method: 'CASH', amount })

/** Tính tay: tiền mặt dự kiến = đầu ca + Σ thu tiền mặt − Σ chi tiền mặt của các phiếu thuộc ca (phiếu đảo ngược dấu). */
const expectedByHand = async (shiftId: string) => {
  const s = (await q(`SELECT opening_cash::text FROM shifts WHERE id = $1`, [shiftId]))[0]
  const v = await q(
    `SELECT direction, amount::numeric AS amount, reverses_voucher_id FROM cash_vouchers WHERE shift_id = $1 AND method = 'CASH'`,
    [shiftId],
  )
  let t = BigInt(s.opening_cash.split('.')[0]!)
  for (const x of v) {
    const a = BigInt(String(x.amount).split('.')[0]!) * (x.reverses_voucher_id ? -1n : 1n)
    t += x.direction === 'IN' ? a : -a
  }
  return t.toString()
}

beforeAll(async () => {
  T = await bootApp()
  // CR-054: hủy chứng từ mặc định chỉ Chủ cửa hàng — test ca cần thu ngân hủy của mình trong ca, quản lý hủy trong 7 ngày.
  await T.t.pool.query(
    `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
     VALUES ($1,$3,'platform.doc_cancel.own_shift',true), ($2,$3,'platform.doc_cancel.within_7_days',true)`,
    [T.ids.cashier, T.ids.manager, T.ids.b1],
  )
  admin = await T.token('admin')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm ca' } })).body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC ca' } })).body.id
  const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
  cashFund = funds.find((f: any) => f.type === 'CASH').id
  bank = funds.find((f: any) => f.type === 'BANK').id
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    if (t.name === 'Chi khác') expenseType = t.id
  // Thu ngân được lập phiếu chi tại quầy (chi tiền điện nước…) — thêm quyền cho vai trò Thu ngân.
  const role = (await T.api('GET', '/api/v1/platform/roles', H())).body.items.find(
    (r: any) => r.name === 'Thu ngân',
  )
  const perms = (await T.api('GET', `/api/v1/platform/roles/${role.id}`, H())).body.permissions
  const up = await T.api('PUT', `/api/v1/platform/roles/${role.id}`, {
    ...H(),
    body: { permissions: [...perms, 'cashbook.payment.create'] },
  })
  expect(up.status, JSON.stringify(up.body)).toBe(200)
  // Ca mặc định tắt (03/12) — bật cho chi nhánh 1 để kiểm luồng bắt buộc mở ca.
  const st = await T.api('PUT', '/api/v1/platform/settings', {
    ...H(),
    body: [{ scope: 'BRANCH', branchId: T.ids.b1, key: 'shift_required', value: true }],
  })
  expect(st.status, JSON.stringify(st.body)).toBeLessThan(300)
  const dev = (await T.api('POST', '/api/v1/platform/devices', { ...H(), body: { name: 'Quầy ca' } })).body
  const lg = await T.login('thungan', undefined, { deviceCode: dev.code })
  expect(lg.status, JSON.stringify(lg.body)).toBe(200)
  pos = lg.body.accessToken
}, 180_000)
afterAll(async () => T?.close())

describe('S16 — ca làm việc', () => {
  let p1: string
  let shift: any
  let inv1: any
  let inv2: any

  it('máy bán chưa mở ca → không bán được; web (không có máy) không bắt ca', async () => {
    p1 = await product('10000')
    const cur = await T.api('GET', `${SH}/current`, P())
    expect(cur.body).toEqual({ required: true, shift: null })
    const r = await sell(P(), p1, '1', [cash('10000')])
    expect(r.status).toBe(422)
    expect(r.body.code).toBe('SHIFT_NOT_OPEN')
    const web = await sell(H(), p1, '1', [cash('10000')])
    expect(web.status, JSON.stringify(web.body)).toBe(201)
    expect((await q(`SELECT shift_id FROM invoices WHERE id = $1`, [web.body.docId]))[0].shift_id).toBeNull()
    await check()
  })

  it('mở ca: tiền đầu ca; mở lần 2 → SHIFT_ALREADY_OPEN; gửi lại cùng khóa → ca cũ', async () => {
    const key = randomUUID()
    const r = await cmd('POST', `${SH}/open`, { openingCash: '500000' }, P(), key)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    shift = r.body
    expect(shift).toMatchObject({ id: key, status: 'OPEN', openingCash: '500000', expectedCash: '500000' })
    expect(shift.code).toMatch(/^KC/)
    const again = await cmd('POST', `${SH}/open`, { openingCash: '500000' }, P(), key)
    expect(again.body.id).toBe(key)
    const dup = await cmd('POST', `${SH}/open`, { openingCash: '0' }, P())
    expect(dup.status).toBe(422)
    expect(dup.body.code).toBe('SHIFT_ALREADY_OPEN')
    expect((await T.api('GET', `${SH}/current`, P())).body.shift.id).toBe(key)
  })

  it('tiền mặt cuối ca = đầu ca + Σ thu tiền mặt − Σ chi tiền mặt trong ca', async () => {
    inv1 = (await sell(P(), p1, '3', [cash('50000')], '30000')).body // thừa 20.000 → thu 30.000
    expect(inv1.code, JSON.stringify(inv1)).toMatch(/^HD/)
    inv2 = (
      await sell(P(), p1, '2', [cash('5000'), { method: 'BANK_TRANSFER', amount: '15000', fundId: bank }])
    ).body
    expect(inv2.code, JSON.stringify(inv2)).toMatch(/^HD/)
    // trả hàng nhanh tiền mặt 10.000
    const ret = await cmd(
      'POST',
      '/api/v1/sales/returns',
      {
        invoiceId: inv1.docId,
        lines: [
          {
            invoiceLineId: (await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1`, [inv1.docId]))[0]
              .id,
            qty: '1',
          },
        ],
      },
      P(),
    )
    expect(ret.status, JSON.stringify(ret.body)).toBe(201)
    // phiếu chi tay 7.000 (thu ngân chi tiền điện nước tại quầy)
    const pc = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      {
        docType: 'PC',
        fundId: cashFund,
        voucherTypeId: expenseType,
        amount: '7000',
        payerPayeeName: 'Điện lực',
      },
      P(),
    )
    expect(pc.status, JSON.stringify(pc.body)).toBe(201)
    // hủy hóa đơn của mình trong ca đang mở → được; phiếu đảo thuộc ca này
    const c = await cmd('POST', `${INV}/${inv2.docId}/cancel`, { reason: 'Khách đổi ý' }, P())
    expect(c.status, JSON.stringify(c.body)).toBe(200)

    const s = (await T.api('GET', `${SH}/${shift.id}/summary`, P())).body
    // 500.000 + 30.000 + 5.000 − 10.000 − 7.000 − 5.000 (đảo HĐ2) = 513.000
    expect(s.expectedCash).toBe('513000')
    expect(s.expectedCash).toBe(await expectedByHand(shift.id))
    expect(s.cashIn).toBe('30000') // phiếu đảo trừ vào cột thu (như sổ quỹ)
    expect(s.cashOut).toBe('17000')
    expect(s.totals).toEqual(
      expect.arrayContaining([
        { kind: 'SALE', method: 'CASH', amount: '30000' },
        { kind: 'SALE', method: 'BANK_TRANSFER', amount: '0' },
        { kind: 'RETURN', method: 'CASH', amount: '10000' },
        { kind: 'PAYMENT', method: 'CASH', amount: '7000' },
      ]),
    )
    expect(s.invoiceCount).toBe(1) // HĐ2 đã hủy trong ca
    expect((await q(`SELECT shift_id FROM sales_returns WHERE id = $1`, [ret.body.docId]))[0].shift_id).toBe(
      shift.id,
    )
    await check()
  })

  it('kết ca: lệch bao nhiêu cũng phải ghi lý do (≥ 5 ký tự); đếm mệnh giá; phiếu KC không mở lại', async () => {
    const counts = [
      { denomination: 500000, count: 1 },
      { denomination: 10000, count: 1 },
    ] // 510.000 → thiếu 3.000 — dưới ngưỡng 50.000 vẫn phải giải trình (chủ dự án 05/12)
    const bad = await T.api('POST', `${SH}/${shift.id}/close`, {
      ...P(),
      body: { cashCounts: counts, actualCash: '400000' },
    })
    expect(bad.status).toBe(400) // tổng đếm khác tiền thực tế
    const far = await T.api('POST', `${SH}/${shift.id}/close`, { ...P(), body: { actualCash: '400000' } })
    expect(far.status).toBe(400)
    expect(far.body.message).toMatch(/lý do/)
    const noReason = await T.api('POST', `${SH}/${shift.id}/close`, { ...P(), body: { cashCounts: counts } })
    expect(noReason.status).toBe(400) // lệch 3.000 nhỏ vẫn bắt lý do
    expect(noReason.body.message).toMatch(/thiếu 3\.000đ — bắt buộc ghi lý do/)
    const shortReason = await T.api('POST', `${SH}/${shift.id}/close`, {
      ...P(),
      body: { cashCounts: counts, differenceReason: '  .  ' },
    })
    expect(shortReason.status).toBe(400) // ghi cho có → chặn
    const r = await T.api('POST', `${SH}/${shift.id}/close`, {
      ...P(),
      body: { cashCounts: counts, note: 'Bàn giao', differenceReason: 'Thối nhầm 3.000 cho khách' },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    expect(r.body).toMatchObject({
      status: 'CLOSED',
      expectedCash: '513000',
      actualCash: '510000',
      difference: '-3000',
      differenceReason: 'Thối nhầm 3.000 cho khách',
      cashCounts: [
        { denomination: 500000, count: 1 },
        { denomination: 10000, count: 1 },
      ],
    })
    const again = await T.api('POST', `${SH}/${shift.id}/close`, { ...P(), body: { actualCash: '510000' } })
    expect(again.body.code).toBe('SHIFT_CLOSED')
    // ca đã đóng → bán trên máy lại bị chặn
    expect((await sell(P(), p1, '1', [cash('10000')])).body.code).toBe('SHIFT_NOT_OPEN')
    shift = r.body
  })

  it('hủy hóa đơn của ca đã đóng → ca cũ không đổi; thu ngân không hủy được, quản lý hủy được', async () => {
    // thu ngân mở ca mới → vẫn không hủy được hóa đơn ca cũ (dù cùng ngày)
    const s2 = (await cmd('POST', `${SH}/open`, { openingCash: '0' }, P())).body
    const deny = await cmd('POST', `${INV}/${inv1.docId}/cancel`, { reason: 'thử' }, P())
    expect(deny.status).toBe(422)
    expect(deny.body.code).toBe('CANCEL_NOT_ALLOWED_AGE')
    // trả hết phần còn lại trước? không cần — chủ cửa hàng hủy (hóa đơn đã trả 1 phần vẫn hủy được theo luật S13 nếu cho phép)
    const before = (await T.api('GET', `${SH}/${shift.id}/summary`, P())).body
    const ok = await cmd('POST', `${INV}/${inv1.docId}/cancel`, { reason: 'Nhập sai' }, H())
    if (ok.status !== 200) {
      // Hóa đơn có phiếu trả → hủy phiếu trả trước rồi mới hủy hóa đơn.
      const rid = (
        await q(`SELECT id FROM sales_returns WHERE invoice_id = $1 AND status <> 'CANCELLED'`, [inv1.docId])
      )[0].id
      expect(
        (await cmd('POST', `/api/v1/sales/returns/${rid}/cancel`, { reason: 'Hủy trả' }, H())).status,
      ).toBe(200)
      expect((await cmd('POST', `${INV}/${inv1.docId}/cancel`, { reason: 'Nhập sai' }, H())).status).toBe(200)
    }
    const after = (await T.api('GET', `${SH}/${shift.id}/summary`, P())).body
    const { cancelledAfterClose: c0, ...b0 } = before
    const { cancelledAfterClose: c1, ...b1 } = after
    expect(b1).toEqual(b0)
    expect(c0).toEqual([])
    expect(c1.map((x: any) => x.code)).toContain(inv1.code)
    // phiếu đảo do chủ cửa hàng hủy không thuộc ca nào của thu ngân
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM cash_vouchers WHERE shift_id = $1 AND reverses_voucher_id IS NOT NULL AND source_doc_id = $2`,
          [s2.id, inv1.docId],
        )
      )[0].n,
    ).toBe(0)
    await check()
  })

  it('thu ngân chỉ xem ca của mình; quản lý xác nhận chênh lệch', async () => {
    const mine = (await T.api('GET', SH, P())).body.items
    expect(mine.every((x: any) => x.userId === T.ids.cashier)).toBe(true)
    const others = await T.api('GET', `${SH}?userId=${T.ids.admin}`, P())
    expect(others.status).toBe(403)
    const c = await T.api('POST', `${SH}/${shift.id}/confirm`, P())
    expect(c.status).toBe(403)
    const ok = await T.api('POST', `${SH}/${shift.id}/confirm`, H())
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.confirmedBy).toBe(T.ids.admin)
    const sellers = (await T.api('GET', '/api/v1/sales/sellers', P())).body
    expect(sellers.map((x: any) => x.id)).toEqual(expect.arrayContaining([T.ids.cashier, T.ids.admin]))
  })

  it('đóng ca song song với 6 hóa đơn: số chốt = đúng các phiếu ghi trước khi đóng', async () => {
    const cur = (await T.api('GET', `${SH}/current`, P())).body.shift
    const p2 = await product('1000')
    const sales = Array.from({ length: 6 }, () => sell(P(), p2, '1', [cash('1000')]))
    const close = new Promise((ok) => setTimeout(ok, 15)).then(() =>
      T.api('POST', `${SH}/${cur.id}/close`, {
        ...P(),
        body: { actualCash: '0', differenceReason: 'thử song song' },
      }),
    )
    const [rs, rc] = await Promise.all([Promise.all(sales), close])
    expect(rc.status, JSON.stringify(rc.body)).toBe(200)
    const okSales = rs.filter((r) => r.status === 201)
    for (const r of rs) if (r.status !== 201) expect(r.body.code).toBe('SHIFT_NOT_OPEN')
    const attached = (await q(`SELECT count(*)::int AS n FROM invoices WHERE shift_id = $1`, [cur.id]))[0].n
    expect(attached).toBe(okSales.length)
    expect(rc.body.expectedCash).toBe(String(okSales.length * 1000))
    expect(rc.body.expectedCash).toBe(await expectedByHand(cur.id))
    await check()
  })
})
