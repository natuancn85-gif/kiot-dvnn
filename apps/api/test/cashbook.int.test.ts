/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/** S08 — NCC + sổ quỹ + công nợ (kịch bản D2 của đặc tả 05/07, hợp đồng mục 8). */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pg from 'pg'
import { money } from '@kiot/domain-core'
import { type DocumentHandler, type PostingEngine, emptyPlan } from '@kiot/posting-engine'
import { allInvariants, assertInvariants } from '@kiot/test-kit'
import { POSTING_ENGINE } from '../src/modules/platform'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let engine: PostingEngine
let cash1: string
let cash2: string
let bank: string
const types: Record<string, string> = {}
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)

/** Chứng từ thử tạo nợ (như phiếu nhập S09 / hóa đơn S10 sẽ làm): chỉ có dòng công nợ. */
interface DebtDoc {
  id: string
  code: string
  branchId: string
  partnerType: 'SUPPLIER' | 'CUSTOMER'
  partnerId: string
  amount: string
}
const debtHandler: DocumentHandler<DebtDoc> = {
  docType: 'TEST_DEBT',
  validateStatic() {},
  lockKeys: (d) => ({ stock: [], partners: [{ type: d.partnerType, id: d.partnerId }], cashLimitFunds: [] }),
  buildLedgerPlan(d) {
    const p = emptyPlan()
    p.partner.push({ type: d.partnerType, partnerId: d.partnerId, amountChange: money(d.amount) })
    return p
  },
  checkConstraints: () => [],
  async saveDocument() {},
  presetId: (d) => d.id,
  presetCode: (d) => d.code,
}
let debtSeq = 0
const debt = async (
  partnerId: string,
  amount: string,
  branchId = T.ids.b1,
  partnerType: 'SUPPLIER' | 'CUSTOMER' = 'SUPPLIER',
) => {
  const id = randomUUID()
  const code = `TD${String(++debtSeq).padStart(4, '0')}`
  await engine.post(
    debtHandler,
    { id, code, branchId, partnerType, partnerId, amount },
    {
      clientUuid: randomUUID(),
      actorId: T.ids.admin,
      branchId,
      source: 'web',
    },
  )
  return id
}
const openItem = async (docId: string) =>
  (await q(`SELECT remaining::text FROM open_debt_items WHERE doc_id = $1 AND side = 'DEBIT'`, [docId]))[0]
    ?.remaining
const supplier = async (name: string, phone?: string, branch = T.ids.b1) => {
  const r = await T.api('POST', '/api/v1/partners/suppliers', { ...H({ branch }), body: { name, phone } })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body.id as string
}
const debtOf = async (id: string, branch = T.ids.b1) =>
  (await T.api('GET', `/api/v1/partners/suppliers/${id}`, H({ branch }))).body.debt as string

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  engine.register(debtHandler)
  const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
  cash1 = funds.find((f: any) => f.type === 'CASH').id
  bank = funds.find((f: any) => f.type === 'BANK').id
  cash2 = (await T.api('GET', '/api/v1/cashbook/funds', H({ branch: T.ids.b2 }))).body.items.find(
    (f: any) => f.type === 'CASH',
  ).id
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    types[t.systemCode ?? t.name] = t.id
  // Tồn quỹ đầu kỳ 20tr cho CN1
  const r = await cmd('POST', '/api/v1/cashbook/cash-docs', {
    docType: 'PT',
    fundId: cash1,
    voucherTypeId: types.OPENING_BALANCE,
    amount: '20000000',
    payerPayeeName: 'Chủ cửa hàng',
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
}, 180_000)
afterAll(async () => T?.close())

describe('S08 — nhà cung cấp', () => {
  it('D2-3: SĐT trùng trong cùng chi nhánh bị chặn, khác chi nhánh được (QĐ-09)', async () => {
    await supplier('NCC Sữa Hà Nội', '0901000001')
    const dup = await T.api('POST', '/api/v1/partners/suppliers', {
      ...H(),
      body: { name: 'NCC khác', phone: '0901000001' },
    })
    expect(dup.status).toBe(422)
    expect(dup.body.code).toBe('DUPLICATE_PHONE')
    await supplier('NCC Sữa CN2', '0901000001', T.ids.b2)
    // NCC của CN1 không thấy ở CN2
    const list2 = (await T.api('GET', '/api/v1/partners/suppliers?q=Hà Nội', H({ branch: T.ids.b2 }))).body
      .items
    expect(list2.length).toBe(0)
  })

  it('mã tự sinh NCC000001…, sửa / ngừng / xóa mềm', async () => {
    const id = await supplier('NCC Bánh kẹo')
    const s = (await T.api('GET', `/api/v1/partners/suppliers/${id}`, H())).body
    expect(s.code).toMatch(/^NCC\d{6}$/)
    expect(s.debt).toBe('0')
    const u = await T.api('PUT', `/api/v1/partners/suppliers/${id}`, {
      ...H(),
      body: { name: 'NCC Bánh kẹo Hải Hà' },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    expect((await T.api('POST', `/api/v1/partners/suppliers/${id}/deactivate`, H())).status).toBe(200)
    expect((await T.api('DELETE', `/api/v1/partners/suppliers/${id}`, H())).status).toBe(204)
    // xóa mềm: chứng từ cũ vẫn đọc được tên, danh sách không còn
    const list = (await T.api('GET', '/api/v1/partners/suppliers?q=Hải Hà', H())).body.items
    expect(list.length).toBe(0)
  })
})

describe('S08 — thanh toán công nợ NCC', () => {
  let sup: string
  let d1: string, d2: string, d3: string
  let pay: any

  it('D2-1: nợ 1tr / 2tr / 3tr, trả 2,5tr "cũ trước" → 1 phiếu chi + 2 phân bổ', async () => {
    sup = await supplier('NCC Thực phẩm', '0902000002')
    d1 = await debt(sup, '1000000')
    d2 = await debt(sup, '2000000')
    d3 = await debt(sup, '3000000')
    expect(await debtOf(sup)).toBe('6000000')

    const pv = await T.api('POST', '/api/v1/cashbook/debt-payments/preview', {
      ...H(),
      body: { partnerType: 'SUPPLIER', partnerId: sup, amount: '2500000' },
    })
    expect(pv.status, JSON.stringify(pv.body)).toBe(200)
    expect(pv.body.allocations.map((x: any) => [x.docId, x.amount])).toEqual([
      [d1, '1000000'],
      [d2, '1500000'],
    ])
    expect(pv.body.unallocated).toBe('0')

    const key = randomUUID()
    const body = {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types.SUPPLIER_PAYMENT,
      amount: '2500000',
      partnerType: 'SUPPLIER',
      partnerId: sup,
      allocationMode: 'AUTO_OLDEST',
    }
    const r = await cmd('POST', '/api/v1/cashbook/cash-docs', body, {}, key)
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    pay = r.body
    expect(pay.code).toMatch(/^PC/)
    // gửi lại cùng khóa → kết quả cũ, không ghi thêm
    const again = await cmd('POST', '/api/v1/cashbook/cash-docs', body, {}, key)
    expect(again.body.docId, JSON.stringify(again.body)).toBe(pay.docId)
    expect((await q(`SELECT count(*)::int AS n FROM cash_docs WHERE client_uuid = $1`, [key]))[0].n).toBe(1)

    const vouchers = await q(
      `SELECT code, direction, amount::text FROM cash_vouchers WHERE source_doc_id = $1`,
      [pay.docId],
    )
    expect(vouchers).toEqual([{ code: pay.code, direction: 'OUT', amount: '2500000.00' }])
    const allocs = await q(
      `SELECT debit_doc_id, amount::text FROM debt_allocations WHERE credit_doc_id = $1 ORDER BY amount`,
      [pay.docId],
    )
    expect(allocs.map((x) => [x.debit_doc_id, x.amount])).toEqual([
      [d1, '1000000.00'],
      [d2, '1500000.00'],
    ])
    expect(await openItem(d1)).toBe('0.00')
    expect(await openItem(d2)).toBe('500000.00')
    expect(await openItem(d3)).toBe('3000000.00')
    expect(await debtOf(sup)).toBe('3500000')
    await check()
  })

  it('tab công nợ + lịch sử của NCC', async () => {
    const dbt = (await T.api('GET', `/api/v1/partners/suppliers/${sup}/debt`, H())).body
    expect(dbt.openDocuments.map((x: any) => x.remaining)).toEqual(['500000', '3000000'])
    const hist = (await T.api('GET', `/api/v1/partners/suppliers/${sup}/history`, H())).body
    expect(hist.items.length).toBe(4)
    expect(hist.items[0].balanceAfter).toBe('3500000')
  })

  it('phân bổ chọn tay: trả 1tr vào phiếu nợ 3tr', async () => {
    const r = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types.SUPPLIER_PAYMENT,
      amount: '1000000',
      partnerType: 'SUPPLIER',
      partnerId: sup,
      allocationMode: 'MANUAL',
      allocations: [{ docType: 'TEST_DEBT', docId: d3, amount: '1000000' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await openItem(d3)).toBe('2000000.00')
    expect(await openItem(d2)).toBe('500000.00')
    const det = (await T.api('GET', `/api/v1/cashbook/cash-docs/${r.body.docId}`, H())).body
    expect(det.allocations).toEqual([{ docType: 'TEST_DEBT', docId: d3, amount: '1000000' }])
    // phân bổ vượt số còn lại → lỗi
    const bad = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types.SUPPLIER_PAYMENT,
      amount: '900000',
      partnerType: 'SUPPLIER',
      partnerId: sup,
      allocationMode: 'MANUAL',
      allocations: [{ docType: 'TEST_DEBT', docId: d2, amount: '900000' }],
    })
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    expect(await debtOf(sup)).toBe('2500000')
    await check()
  })

  it('hủy phiếu chi: ghi đảo tại ngày hủy, ngày gốc giữ nguyên, gỡ phân bổ (QĐ-11)', async () => {
    const before = await q(`SELECT txn_time FROM cash_vouchers WHERE source_doc_id = $1`, [pay.docId])
    const r = await cmd('POST', `/api/v1/cashbook/cash-docs/${pay.docId}/cancel`, { reason: 'Chi nhầm' })
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    const rows = await q(
      `SELECT direction, txn_time, reverses_voucher_id, status FROM cash_vouchers WHERE source_doc_id = $1 ORDER BY seq`,
      [pay.docId],
    )
    expect(rows.length).toBe(2)
    expect(rows[0].txn_time.getTime()).toBe(before[0].txn_time.getTime())
    // phiếu đảo cùng chiều phiếu gốc, trừ vào cột "chi" của ngày hủy
    expect(rows[1].direction).toBe('OUT')
    expect(rows[1].reverses_voucher_id).not.toBeNull()
    expect(rows[1].txn_time.getTime()).toBeGreaterThanOrEqual(rows[0].txn_time.getTime())
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM debt_allocations WHERE credit_doc_id = $1 AND reversed_at IS NULL`,
          [pay.docId],
        )
      )[0].n,
    ).toBe(0)
    expect(await openItem(d1)).toBe('1000000.00')
    expect(await openItem(d2)).toBe('2000000.00')
    expect(await debtOf(sup)).toBe('5000000')
    const det = (await T.api('GET', `/api/v1/cashbook/cash-docs/${pay.docId}`, H())).body
    expect(det.status).toBe('CANCELLED')
    expect(det.cancelReason).toBe('Chi nhầm')
    // sổ quỹ hiện cả phiếu gốc và phiếu đảo
    const v = (await T.api('GET', `/api/v1/cashbook/vouchers?fundIds=${cash1}&q=${pay.code}`, H())).body.items
    expect(v.filter((x: any) => x.isReversal).length).toBe(1)
    await check()
  })

  it('chiết khấu thanh toán giảm nợ, hủy thì nợ quay lại', async () => {
    const r = await cmd('POST', '/api/v1/cashbook/payment-discounts', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      amount: '200000',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await debtOf(sup)).toBe('4800000')
    expect(await openItem(d1)).toBe('800000.00')
    const c = await cmd('POST', `/api/v1/cashbook/payment-discounts/${r.body.docId}/cancel`, {
      reason: 'Nhầm',
    })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await debtOf(sup)).toBe('5000000')
    await check()
  })

  it('sửa phiếu chi = hủy + lập lại (mã .01)', async () => {
    const r = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi phí điện nước'],
      amount: '300000',
      payerPayeeName: 'EVN',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const rep = await cmd('POST', `/api/v1/cashbook/cash-docs/${r.body.docId}/replace`, {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi phí điện nước'],
      amount: '350000',
      payerPayeeName: 'EVN',
    })
    expect(rep.status, JSON.stringify(rep.body)).toBe(200)
    expect(rep.body.code).toBe(`${r.body.code}.01`)
    const old = (await T.api('GET', `/api/v1/cashbook/cash-docs/${r.body.docId}`, H())).body
    expect(old.status).toBe('CANCELLED')
    expect(old.replacedByDocId).toBe(rep.body.docId)
    await check()
  })
})

describe('S08 — điều chỉnh công nợ', () => {
  it('D2-2: nợ đầu kỳ 10tr → công nợ 10tr; điều chỉnh tiếp về 7tr', async () => {
    const sup = await supplier('NCC Gia vị')
    const r = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      newDebt: '10000000',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^DCN/)
    expect(await debtOf(sup)).toBe('10000000')
    const r2 = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      newDebt: '7000000',
    })
    expect(r2.status, JSON.stringify(r2.body)).toBe(201)
    expect(await debtOf(sup)).toBe('7000000')
    const same = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      newDebt: '7000000',
    })
    expect(same.body.code).toBe('VALIDATION_FAILED')
    const c = await cmd('POST', `/api/v1/cashbook/debt-adjustments/${r2.body.docId}/cancel`, {
      reason: 'Sai số',
    })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(await debtOf(sup)).toBe('10000000')
    await check()
  })

  it('đang dư tiền (nợ âm): đưa nợ về 0 → nợ đúng 0, không cộng thêm phần dư (thử 10 tài khoản 03/12)', async () => {
    const sup = await supplier('NCC trả dư')
    await debt(sup, '100000')
    // trả 150.000 cho nợ 100.000 → dư 50.000 chưa phân bổ, nợ hiển thị −50.000
    const pay = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types.SUPPLIER_PAYMENT,
      amount: '150000',
      partnerType: 'SUPPLIER',
      partnerId: sup,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(pay.status, JSON.stringify(pay.body)).toBe(201)
    expect(await debtOf(sup)).toBe('-50000')
    const r = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      newDebt: '0',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(await debtOf(sup)).toBe('0') // trước khi sửa: 50.000 (trừ tiền dư 2 lần)
    const r2 = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: sup,
      newDebt: '-20000',
    })
    expect(r2.status, JSON.stringify(r2.body)).toBe(201)
    expect(await debtOf(sup)).toBe('-20000')
    await check()
  })

  it('NCC chi nhánh khác: không lập chứng từ được (BRANCH_SCOPE_DENIED)', async () => {
    const other = await supplier('NCC riêng CN2', undefined, T.ids.b2)
    const r = await cmd('POST', '/api/v1/cashbook/debt-adjustments', {
      partnerType: 'SUPPLIER',
      partnerId: other,
      newDebt: '1',
    })
    expect(r.body.code).toBe('BRANCH_SCOPE_DENIED')
  })
})

describe('S08 — sổ quỹ', () => {
  it('chuyển quỹ tiền mặt → ngân hàng: 1 phiếu chi + 1 phiếu thu, hủy cùng nhau', async () => {
    const sumBefore = (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${bank}`, H())).body
    const r = await cmd('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
      fromFundId: cash1,
      toFundId: bank,
      amount: '1000000',
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const v = await q(
      `SELECT direction, fund_id, code FROM cash_vouchers WHERE source_doc_id = $1 ORDER BY direction`,
      [r.body.docId],
    )
    expect(v.map((x) => [x.direction, x.fund_id])).toEqual([
      ['IN', bank],
      ['OUT', cash1],
    ])
    const sum = (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${bank}`, H())).body
    expect(money(sum.totalIn).minus(sumBefore.totalIn).toString()).toBe('1000000')
    expect(
      (
        await cmd('POST', `/api/v1/cashbook/cash-docs/${r.body.docId}/replace`, {
          docType: 'PC',
          fundId: cash1,
          voucherTypeId: types.FUND_TRANSFER,
          amount: '1',
        })
      ).body.code,
    ).toBe('VALIDATION_FAILED')
    const c = await cmd('POST', `/api/v1/cashbook/cash-docs/${r.body.docId}/cancel`, { reason: 'Thử' })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM cash_vouchers WHERE source_doc_id = $1 AND reverses_voucher_id IS NOT NULL`,
          [r.body.docId],
        )
      )[0].n,
    ).toBe(2)
    await check()
  })

  it('tồn đầu / thu / chi / tồn cuối khớp danh sách phiếu', async () => {
    const s = (await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash1}`, H())).body
    const items = (await T.api('GET', `/api/v1/cashbook/vouchers?fundIds=${cash1}&limit=200`, H())).body.items
    // phiếu đảo mang dấu âm trong chiều của phiếu gốc
    const sumOf = (dir: string) =>
      items
        .filter((x: any) => x.direction === dir)
        .reduce((a: any, x: any) => (x.isReversal ? a.minus(x.amount) : a.plus(x.amount)), money(0))
    expect(sumOf('IN').toString()).toBe(s.totalIn)
    expect(sumOf('OUT').toString()).toBe(s.totalOut)
    expect(money(s.opening).plus(s.totalIn).minus(s.totalOut).toString()).toBe(s.closing)
    expect((await T.api('GET', `/api/v1/cashbook/funds/${cash1}/summary`, H())).body).toEqual(s)
    const outs = (await T.api('GET', `/api/v1/cashbook/vouchers?fundIds=${cash1}&direction=OUT&limit=2`, H()))
      .body
    expect(outs.items.length).toBe(2)
    expect(outs.nextCursor).not.toBeNull()
  })

  it('chặn chi vượt tồn quỹ tiền mặt khi bật thiết lập', async () => {
    const on = await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'block_cash_overdraft', value: true }],
    })
    expect(on.status, JSON.stringify(on.body)).toBe(200)
    const r = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      {
        docType: 'PC',
        fundId: cash2,
        voucherTypeId: types['Chi khác'],
        amount: '500000',
        payerPayeeName: 'Ai đó',
      },
      { branch: T.ids.b2 },
    )
    expect(r.status).toBe(422)
    expect(r.body.code).toBe('CASH_OVERDRAFT')
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'block_cash_overdraft', value: false }],
    })
    const ok = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      {
        docType: 'PC',
        fundId: cash2,
        voucherTypeId: types['Chi khác'],
        amount: '500000',
        payerPayeeName: 'Ai đó',
      },
      { branch: T.ids.b2 },
    )
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    await check()
  })

  it('loại phiếu sai chiều / quỹ chi nhánh khác / thiếu quyền bị chặn', async () => {
    const wrong = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '1000',
    })
    expect(wrong.body.code).toBe('VALIDATION_FAILED')
    const otherFund = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: cash2,
      voucherTypeId: types['Thu khác'],
      amount: '1000',
    })
    expect(otherFund.status).toBeGreaterThanOrEqual(400)
    const cashier = await T.token('thungan')
    const denied = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      {
        docType: 'PC',
        fundId: cash1,
        voucherTypeId: types['Chi khác'],
        amount: '1000',
      },
      { token: cashier },
    )
    expect(denied.body.code).toBe('PERMISSION_DENIED')
    // thu ngân vẫn xem được sổ quỹ
    expect((await T.api('GET', '/api/v1/cashbook/vouchers', H({ token: cashier }))).status).toBe(200)
  })

  it('2 chi nhánh dùng chung 1 tài khoản ngân hàng ghi đồng thời không chờ khóa của nhau', async () => {
    const c = new pg.Client({ connectionString: T.t.url })
    await c.connect()
    try {
      await cmd('POST', '/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: bank,
        voucherTypeId: types['Thu khác'],
        amount: '1000',
        payerPayeeName: 'x',
      })
      await c.query('BEGIN')
      const held = await c.query(
        `SELECT 1 FROM fund_daily WHERE fund_id = $1 AND branch_id = $2 FOR UPDATE`,
        [bank, T.ids.b1],
      )
      expect(held.rowCount).toBeGreaterThan(0)
      const t0 = Date.now()
      const r = await cmd(
        'POST',
        '/api/v1/cashbook/cash-docs',
        {
          docType: 'PT',
          fundId: bank,
          voucherTypeId: types['Thu khác'],
          amount: '2000',
          payerPayeeName: 'y',
        },
        { branch: T.ids.b2 },
      )
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      expect(Date.now() - t0).toBeLessThan(3000)
    } finally {
      await c.query('ROLLBACK').catch(() => {})
      await c.end()
    }
    await check()
  })

  it('chi nhánh mới tự có quỹ tiền mặt', async () => {
    const r = await T.api('POST', '/api/v1/platform/branches', {
      ...H(),
      body: { code: 'CN9', name: 'Chi nhánh 9' },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const f = await q(`SELECT type, name FROM cash_funds WHERE branch_id = $1`, [r.body.id])
    expect(f).toEqual([{ type: 'CASH', name: expect.stringContaining('Tiền mặt') }])
  })

  it('quỹ ngân hàng mới + loại thu chi mới', async () => {
    const f = await T.api('POST', '/api/v1/cashbook/funds', {
      ...H(),
      body: {
        type: 'BANK',
        name: 'Techcombank CN1',
        bankName: 'Techcombank',
        accountNumber: '19001234',
        branchIds: [T.ids.b1],
      },
    })
    expect(f.status, JSON.stringify(f.body)).toBe(201)
    const list2 = (await T.api('GET', '/api/v1/cashbook/funds', H({ branch: T.ids.b2 }))).body.items
    expect(list2.some((x: any) => x.id === f.body.id)).toBe(false)
    const t = await T.api('POST', '/api/v1/cashbook/voucher-types', {
      ...H(),
      body: { name: 'Chi tiếp khách', direction: 'OUT' },
    })
    expect(t.status, JSON.stringify(t.body)).toBe(201)
    expect(t.body.defaultBusinessResult).toBe(true)
  })
})

describe('S08 — bất biến chứng từ ↔ sổ (4a, 5a)', () => {
  it('phát hiện phiếu chi bị sửa số tiền ngoài bộ ghi sổ / DCN lệch sổ công nợ', async () => {
    const c = new pg.Client({ connectionString: T.t.url })
    await c.connect()
    try {
      await c.query('BEGIN')
      await c.query(
        `UPDATE cash_docs SET amount = amount + 1 WHERE id = (SELECT id FROM cash_docs WHERE status = 'COMPLETED' LIMIT 1)`,
      )
      await c.query(
        `UPDATE debt_adjustments SET delta = delta + 1 WHERE id = (SELECT id FROM debt_adjustments LIMIT 1)`,
      )
      const p = await allInvariants().runAll(c, ['4a', '5a'])
      expect(p.map((x) => x.invariant).sort()).toEqual(['4a', '5a'])
    } finally {
      await c.query('ROLLBACK')
      await c.end()
    }
    await check()
  })
})
