/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/** S10 — khách hàng & công nợ phải thu (06 nghiệm thu 1–10; QĐ-09, QĐ-13). */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { money } from '@kiot/domain-core'
import { type DocumentHandler, type PostingEngine, emptyPlan } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { CustomerGroupsService, CustomerQuery } from '../src/modules/partners'
import { EventBus, POSTING_ENGINE } from '../src/modules/platform'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let engine: PostingEngine
let cash1: string
const types: Record<string, string> = {}
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const C = '/api/v1/partners/customers'

/** Chứng từ thử tạo nợ khách (như hóa đơn trả thiếu ở S11). */
interface DebtDoc {
  id: string
  code: string
  branchId: string
  partnerId: string
  amount: string
}
const debtHandler: DocumentHandler<DebtDoc> = {
  docType: 'TEST_INV',
  validateStatic() {},
  lockKeys: (d) => ({ stock: [], partners: [{ type: 'CUSTOMER', id: d.partnerId }], cashLimitFunds: [] }),
  buildLedgerPlan(d) {
    const p = emptyPlan()
    p.partner.push({ type: 'CUSTOMER', partnerId: d.partnerId, amountChange: money(d.amount) })
    return p
  },
  checkConstraints: () => [],
  async saveDocument() {},
  presetId: (d) => d.id,
  presetCode: (d) => d.code,
}
let seq = 0
const invoice = async (customerId: string, amount: string) => {
  const id = randomUUID()
  await engine.post(
    debtHandler,
    { id, code: `TI${String(++seq).padStart(4, '0')}`, branchId: T.ids.b1, partnerId: customerId, amount },
    { clientUuid: randomUUID(), actorId: T.ids.admin, branchId: T.ids.b1, source: 'web' },
  )
  return id
}
const customer = async (body: Record<string, unknown>, branch = T.ids.b1) => {
  const r = await T.api('POST', C, { ...H({ branch }), body })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}
const debtOf = async (id: string) => (await T.api('GET', `${C}/${id}`, H())).body.debt as string
const remaining = async (docId: string) =>
  (await q(`SELECT remaining::text FROM open_debt_items WHERE doc_id = $1 AND side = 'DEBIT'`, [docId]))[0]
    ?.remaining
const collect = (customerId: string, amount: string, extra: Record<string, unknown> = {}) =>
  cmd('POST', '/api/v1/cashbook/cash-docs', {
    docType: 'PT',
    fundId: cash1,
    voucherTypeId: types.DEBT_COLLECTION,
    amount,
    partnerType: 'CUSTOMER',
    partnerId: customerId,
    allocationMode: 'AUTO_OLDEST',
    ...extra,
  })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  engine.register(debtHandler)
  cash1 = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find(
    (f: any) => f.type === 'CASH',
  ).id
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    types[t.systemCode ?? t.name] = t.id
}, 180_000)
afterAll(async () => T?.close())

describe('S10 — hồ sơ khách theo chi nhánh (QĐ-09)', () => {
  it('nghiệm thu 1: SĐT đã có ở CN1 → tạo thêm ở CN1 bị chặn; ở CN2 được; mã KH tự sinh', async () => {
    const a = await customer({
      name: 'Chị Lan',
      phone: '0911 222 333',
      birthDate: '1990-05-20',
      gender: 'FEMALE',
    })
    expect(a.code).toMatch(/^KH\d{6}$/)
    expect(a.phone).toBe('0911222333')
    const dup = await T.api('POST', C, { ...H(), body: { name: 'Lan 2', phone: '0911222333' } })
    expect(dup.body.code).toBe('DUPLICATE_PHONE')
    const b = await customer({ name: 'Chị Lan (CN2)', phone: '0911222333' }, T.ids.b2)
    expect(b.branchId).toBe(T.ids.b2)
  })

  it('nghiệm thu 2: tìm khách để bán chỉ ra khách chi nhánh đang làm; thu ngân CN1 không xem được chi nhánh khác', async () => {
    const r1 = await T.api('GET', `${C}/search-for-sale?q=0911222333`, H())
    expect(r1.body.items.map((x: any) => x.branchId)).toEqual([T.ids.b1])
    const r2 = await T.api('GET', `${C}/search-for-sale?q=0911222333`, H({ branch: T.ids.b2 }))
    expect(r2.body.items.map((x: any) => x.branchId)).toEqual([T.ids.b2])
    expect(
      (await CustomerQuery.searchForSale(T.t.pool, T.ids.b2, 'Chị Lan')).every(
        (x) => x.branchId === T.ids.b2,
      ),
    ).toBe(true)
    const cashier = await T.token('thungan')
    const no = await T.api('GET', `${C}?branchId=ALL`, H({ token: cashier }))
    expect(no.body.code).toBe('BRANCH_SCOPE_DENIED')
    // lập phiếu thu cho khách CN2 khi đang ở CN1 → chặn
    const other = (await T.api('GET', `${C}?branchId=${T.ids.b2}&q=0911222333`, H())).body.items[0]
    const pt = await collect(other.id, '1000')
    expect(pt.body.code).toBe('BRANCH_SCOPE_DENIED')
  })

  it('nghiệm thu 3: người có quyền xem chi nhánh khác lọc được khách cả 2 chi nhánh', async () => {
    const all = (await T.api('GET', `${C}?branchId=ALL&q=0911222333`, H())).body.items
    expect(new Set(all.map((x: any) => x.branchId))).toEqual(new Set([T.ids.b1, T.ids.b2]))
  })

  it('sửa / ngừng / xóa ẩn; khách đã xóa giải phóng SĐT; không sửa khách chi nhánh khác', async () => {
    const c = await customer({ name: 'Anh Tú', phone: '0922000111' })
    const u = await T.api('PUT', `${C}/${c.id}`, {
      ...H(),
      body: { name: 'Anh Tú', debtLimit: '5000000', debtDaysLimit: 30, facebook: ' fb.com/anhtu ' },
    })
    expect(u.body.debtLimit).toBe('5000000')
    // KV-044: ô Facebook lưu được, sửa không gửi thì giữ nguyên.
    expect(u.body.facebook).toBe('fb.com/anhtu')
    const u2 = await T.api('PUT', `${C}/${c.id}`, { ...H(), body: { name: 'Anh Tú' } })
    expect(u2.body.facebook).toBe('fb.com/anhtu')
    expect((await T.api('POST', `${C}/${c.id}/deactivate`, H())).body.status).toBe('INACTIVE')
    expect((await CustomerQuery.searchForSale(T.t.pool, T.ids.b1, '0922000111')).length).toBe(0)
    expect((await T.api('DELETE', `${C}/${c.id}`, H())).status).toBe(204)
    await customer({ name: 'Anh Tú mới', phone: '0922000111' })
    const cn2 = (await T.api('GET', `${C}?branchId=${T.ids.b2}`, H())).body.items[0]
    const x = await T.api('PUT', `${C}/${cn2.id}`, { ...H(), body: { name: 'Sửa' } })
    expect(x.body.code).toBe('BRANCH_SCOPE_DENIED')
  })

  it('import / export Excel: xuất → sửa → nhập lại; lỗi 1 dòng → không ghi dòng nào', async () => {
    const ex = await fetch(`${T.base}${C}/export`, {
      headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
    })
    expect(ex.status).toBe(200)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await ex.arrayBuffer())
    const ws = wb.worksheets[0]!
    ws.addRow([
      '',
      'Khách import',
      '0933444555',
      '',
      '',
      '1985-01-02',
      'Nam',
      'Cá nhân',
      '',
      '',
      '',
      '',
      '',
      'Nhóm import',
      '2000000',
      '',
    ])
    const send = async (w: ExcelJS.Workbook) => {
      const fd = new FormData()
      fd.append('file', new Blob([await w.xlsx.writeBuffer()]), 'kh.xlsx')
      return fetch(`${T.base}${C}/import`, {
        method: 'POST',
        headers: { authorization: `Bearer ${admin}`, 'x-branch-id': T.ids.b1 },
        body: fd,
      }).then(async (r) => ({ status: r.status, body: await r.json() }))
    }
    const ok = await send(wb)
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    expect(ok.body.created).toBe(1)
    const imp = (await T.api('GET', `${C}?q=0933444555`, H())).body.items[0]
    expect(imp.groupNames).toEqual(['Nhóm import'])
    expect(imp.gender).toBe('MALE')
    ws.addRow(['', 'Trùng SĐT', '0933444555'])
    ws.addRow(['', 'Khách hợp lệ khác', '0933444666'])
    const bad = await send(wb)
    expect(bad.body.code).toBe('VALIDATION_FAILED')
    expect((await T.api('GET', `${C}?q=0933444666`, H())).body.items.length).toBe(0)
  })
})

describe('S10 — công nợ phải thu', () => {
  it('nghiệm thu 6: thu 1,5 tr cho 2 hóa đơn nợ 1 tr (cũ) + 1 tr (mới) → 1 phiếu thu + 2 phân bổ', async () => {
    const c = await customer({ name: 'Khách nợ 6' })
    const i1 = await invoice(c.id, '1000000')
    const i2 = await invoice(c.id, '1000000')
    const pv = await T.api('POST', '/api/v1/cashbook/debt-payments/preview', {
      ...H(),
      body: { partnerType: 'CUSTOMER', partnerId: c.id, amount: '1500000' },
    })
    expect(pv.body.allocations.map((x: any) => x.amount)).toEqual(['1000000', '500000'])
    const r = await collect(c.id, '1500000')
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.code).toMatch(/^PT/)
    expect(await remaining(i1)).toBe('0.00')
    expect(await remaining(i2)).toBe('500000.00')
    expect(await debtOf(c.id)).toBe('500000')
    await check()
  })

  it('nghiệm thu 4: hạn mức 5 tr chế độ chặn; nợ 4,5 tr + 1 tr → vượt; phiếu chi tính nợ cho khách bị chặn', async () => {
    const c = await customer({ name: 'Khách hạn mức', debtLimit: '5000000' })
    await invoice(c.id, '4500000')
    const chk = await CustomerQuery.checkDebtLimit(T.t.pool, c.id, '1000000')
    expect(chk.exceeded).toBe(true)
    expect(chk.debtAfter.toString()).toBe('5500000')
    expect((await CustomerQuery.checkDebtLimit(T.t.pool, c.id, '400000')).exceeded).toBe(false)
    const forSale = await CustomerQuery.getForSale(T.t.pool, c.id, T.ids.b1)
    expect(forSale.overDebtLimit).toBe(false)
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'debt_limit_mode', value: 'BLOCK' }],
    })
    const pc = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '1000000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(pc.body.code).toBe('DEBT_LIMIT_EXCEEDED')
    // CR-056: lập phiếu nhỏ (trong hạn mức) rồi SỬA nâng số tiền vượt hạn mức → cũng bị chặn; sửa giảm thì được.
    const small = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '100000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(small.status, JSON.stringify(small.body)).toBe(201)
    const up = await cmd('POST', `/api/v1/cashbook/cash-docs/${small.body.docId}/replace`, {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '1000000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(up.body.code).toBe('DEBT_LIMIT_EXCEEDED')
    const down = await cmd('POST', `/api/v1/cashbook/cash-docs/${small.body.docId}/replace`, {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '50000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(down.status, JSON.stringify(down.body)).toBeLessThan(300)
    const undo = await cmd('POST', `/api/v1/cashbook/cash-docs/${down.body.docId}/cancel`, {
      reason: 'dọn test',
    })
    expect(undo.status, JSON.stringify(undo.body)).toBeLessThan(300)
    // CR-056: 2 phiếu chi 300.000 bấm CÙNG LÚC (nợ 4,5 tr, hạn mức 5 tr): từng phiếu thì lọt, cả hai thì vượt → chỉ 1 phiếu thành.
    for (let i = 0; i < 4; i++) {
      const pair = await Promise.all(
        [0, 1].map(() =>
          cmd('POST', '/api/v1/cashbook/cash-docs', {
            docType: 'PC',
            fundId: cash1,
            voucherTypeId: types['Chi khác'],
            amount: '300000',
            partnerType: 'CUSTOMER',
            partnerId: c.id,
            allocationMode: 'AUTO_OLDEST',
          }),
        ),
      )
      const ok = pair.filter((x) => x.status === 201)
      expect(ok.length, pair.map((x) => `${x.status} ${x.body.code}`).join(' | ')).toBe(1)
      expect(pair.find((x) => x.status !== 201)!.body.code).toBe('DEBT_LIMIT_EXCEEDED')
      expect(await debtOf(c.id)).toBe('4800000')
      await cmd('POST', `/api/v1/cashbook/cash-docs/${ok[0]!.body.docId}/cancel`, { reason: 'dọn test' })
      expect(await debtOf(c.id)).toBe('4500000')
    }
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'debt_limit_mode', value: 'WARN' }],
    })
    const warn = await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PC',
      fundId: cash1,
      voucherTypeId: types['Chi khác'],
      amount: '1000000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'AUTO_OLDEST',
    })
    expect(warn.status, JSON.stringify(warn.body)).toBe(201)
    expect(warn.body.warnings.map((w: any) => w.code)).toContain('DEBT_LIMIT_EXCEEDED')
    expect((await CustomerQuery.getForSale(T.t.pool, c.id, T.ids.b1)).overDebtLimit).toBe(true)
    await check()
  })

  it('CR-056: quyền sửa phiếu sổ quỹ không đủ để gỡ phần trừ nợ của phiếu thu nợ', async () => {
    const c = await customer({ name: 'Khách thu nợ CR-056' })
    await invoice(c.id, '800000')
    const pt = await collect(c.id, '500000')
    expect(pt.status, JSON.stringify(pt.body)).toBe(201)
    expect(await debtOf(c.id)).toBe('300000')
    const role = await T.api('POST', '/api/v1/platform/roles', {
      ...H(),
      body: {
        name: 'VT sửa phiếu quỹ',
        permissions: ['cashbook.fund.view', 'cashbook.receipt.create', 'cashbook.voucher.update'],
      },
    })
    expect(role.status, JSON.stringify(role.body)).toBe(201)
    const u = await T.api('POST', '/api/v1/platform/users', {
      ...H(),
      body: {
        username: 'suaphieu056',
        password: 'mat-khau-8',
        displayName: 'Sửa phiếu',
        branchRoles: [{ branchId: T.ids.b1, roleId: role.body.id }],
      },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(201)
    const token = await T.token('suaphieu056', 'mat-khau-8')
    const body = {
      docType: 'PT',
      fundId: cash1,
      voucherTypeId: types.DEBT_COLLECTION,
      amount: '500000',
      partnerType: 'CUSTOMER',
      partnerId: c.id,
      allocationMode: 'NONE',
    }
    const strip = await cmd('POST', `/api/v1/cashbook/cash-docs/${pt.body.docId}/replace`, body, { token })
    expect(strip.status, JSON.stringify(strip.body)).toBe(403)
    const other = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${pt.body.docId}/replace`,
      { ...body, partnerType: 'OTHER', partnerId: null, payerPayeeName: 'Ai đó' },
      { token },
    )
    expect(other.status, JSON.stringify(other.body)).toBe(403)
    expect(await debtOf(c.id)).toBe('300000')
    // Lượt 3: quyền Sổ quỹ vẫn sửa được SỐ TIỀN phiếu thu nợ, nhưng Chủ cửa hàng nhận báo động ngay.
    const n0 = (
      await q(`SELECT count(*)::int AS n FROM notifications WHERE template = 'cashbook.debt_voucher_changed'`)
    )[0].n
    const amt = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${pt.body.docId}/replace`,
      { ...body, amount: '400000', allocationMode: 'AUTO_OLDEST' },
      { token },
    )
    // người này không có quyền thanh toán nợ (debt.pay) → không lập được bản mới có phân bổ
    expect(amt.status).toBe(403)
    await q(
      `INSERT INTO role_permissions(role_id, permission_key) VALUES ($1, 'partners.customer.debt.pay'), ($1, 'cashbook.voucher.cancel'), ($1, 'platform.doc_cancel.own_shift')`,
      [role.body.id],
    )
    const token2 = await T.token('suaphieu056', 'mat-khau-8')
    // Phiếu do chính người này lập (thiết lập mặc định: chỉ sửa / hủy chứng từ của mình).
    const own = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      { ...body, amount: '100000', allocationMode: 'AUTO_OLDEST' },
      { token: token2 },
    )
    expect(own.status, JSON.stringify(own.body)).toBe(201)
    expect(await debtOf(c.id)).toBe('200000')
    const amt2 = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${own.body.docId}/replace`,
      { ...body, amount: '10000', allocationMode: 'AUTO_OLDEST' },
      { token: token2 },
    )
    expect(amt2.status, JSON.stringify(amt2.body)).toBe(200)
    expect(await debtOf(c.id)).toBe('290000')
    const al = await q(
      `SELECT user_id, data FROM notifications WHERE template = 'cashbook.debt_voucher_changed' ORDER BY created_at DESC`,
    )
    expect(al.length).toBe(n0 + 1)
    expect(al[0].user_id).toBe(T.ids.admin)
    expect(al[0].data).toMatchObject({ action: 'update', oldAmount: '100000', newAmount: '10000' })
    // Hủy bằng quyền Sổ quỹ → cũng báo động; lập lại để thử tiếp.
    const cx = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${amt2.body.docId}/cancel`,
      { reason: 'thử báo động' },
      { token: token2 },
    )
    expect(cx.status, JSON.stringify(cx.body)).toBeLessThan(300)
    expect(
      (
        await q(
          `SELECT count(*)::int AS n FROM notifications WHERE template = 'cashbook.debt_voucher_changed'`,
        )
      )[0].n,
    ).toBe(n0 + 2)
    // Người CHỈ có quyền công nợ không sửa / hủy được phiếu sổ quỹ thuần có ghi tên khách.
    const plain = await cmd('POST', '/api/v1/cashbook/cash-docs', { ...body, amount: '70000' })
    expect(plain.status, JSON.stringify(plain.body)).toBe(201)
    const role2 = await T.api('POST', '/api/v1/platform/roles', {
      ...H(),
      body: {
        name: 'VT chỉ công nợ',
        permissions: [
          'cashbook.fund.view',
          'cashbook.receipt.create',
          'partners.customer.debt.pay',
          'partners.customer.debt.pay_update',
          'partners.customer.debt.pay_cancel',
        ],
      },
    })
    expect(role2.status, JSON.stringify(role2.body)).toBe(201)
    const u2 = await T.api('POST', '/api/v1/platform/users', {
      ...H(),
      body: {
        username: 'congno056',
        password: 'mat-khau-8',
        displayName: 'Chỉ công nợ',
        branchRoles: [{ branchId: T.ids.b1, roleId: role2.body.id }],
      },
    })
    expect(u2.status, JSON.stringify(u2.body)).toBe(201)
    const debtOnly = await T.token('congno056', 'mat-khau-8')
    const e1 = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${plain.body.docId}/replace`,
      { ...body, amount: '1' },
      { token: debtOnly },
    )
    expect(e1.status).toBe(403)
    const e2 = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${plain.body.docId}/cancel`,
      { reason: 'x' },
      { token: debtOnly },
    )
    expect(e2.status).toBe(403)
    await cmd('POST', `/api/v1/cashbook/cash-docs/${plain.body.docId}/cancel`, { reason: 'dọn' })
    expect(await debtOf(c.id)).toBe('300000')
    // Chủ cửa hàng (đủ quyền) vẫn sửa được.
    const byOwner = await cmd('POST', `/api/v1/cashbook/cash-docs/${pt.body.docId}/replace`, body)
    expect(byOwner.status, JSON.stringify(byOwner.body)).toBe(200)
    expect(await debtOf(c.id)).toBe('800000')
    await check()
  })

  it('nghiệm thu 5 (QĐ-13): không có hồ sơ "Khách lẻ" dùng chung; khách lẻ không có dòng công nợ / số dư', async () => {
    const r = await q(`SELECT count(*)::int AS n FROM customers WHERE lower(name) LIKE 'khách lẻ%'`)
    expect(r[0].n).toBe(0)
    const led = await q(
      `SELECT count(*)::int AS n FROM partner_ledger WHERE partner_type = 'CUSTOMER' AND partner_id IS NULL`,
    )
    expect(led[0].n).toBe(0)
  })

  it('nghiệm thu 8: tuổi nợ theo từng chứng từ — 50.000 ở nhóm > 90 ngày, 20 tr ở nhóm 0–30', async () => {
    const c = await customer({ name: 'Khách tuổi nợ' })
    const old = await invoice(c.id, '100000')
    await collect(c.id, '50000')
    await T.t.pool.query(
      `UPDATE open_debt_items SET doc_time = now() - interval '100 days' WHERE doc_id = $1`,
      [old],
    )
    await invoice(c.id, '20000000')
    const ag = (await T.api('GET', `/api/v1/partners/debt-aging?partnerType=CUSTOMER`, H())).body.items.find(
      (x: any) => x.partnerId === c.id,
    )
    expect(ag).toMatchObject({
      d0_30: '20000000',
      d31_60: '0',
      d61_90: '0',
      d90p: '50000',
      total: '20050000',
    })
  })

  it('nghiệm thu 9: trả thừa 200.000 → nợ −200.000; hóa đơn 500.000 dùng khoản có → còn 300.000; hủy hóa đơn → 200.000 trở lại chưa phân bổ', async () => {
    const c = await customer({ name: 'Khách trả trước' })
    const pt = await collect(c.id, '200000')
    expect(pt.status, JSON.stringify(pt.body)).toBe(201)
    let d = (await T.api('GET', `${C}/${c.id}/debt`, H())).body
    expect([d.debt, d.unallocatedCredit]).toEqual(['-200000', '200000'])
    const inv = await invoice(c.id, '500000')
    expect(await remaining(inv)).toBe('300000.00')
    d = (await T.api('GET', `${C}/${c.id}/debt`, H())).body
    expect([d.debt, d.unallocatedCredit]).toEqual(['300000', '0'])
    await engine.cancel('TEST_INV', inv, {
      clientUuid: randomUUID(),
      actorId: T.ids.admin,
      reason: 'Thử',
      cancelLinkedVouchers: true,
    })
    d = (await T.api('GET', `${C}/${c.id}/debt`, H())).body
    expect([d.debt, d.unallocatedCredit]).toEqual(['-200000', '200000'])
    await check()
  })

  it('nghiệm thu 10: hủy phiếu thu nợ → dòng đảo mang ngày hủy, nợ hóa đơn quay lại', async () => {
    const c = await customer({ name: 'Khách hủy phiếu thu' })
    const inv = await invoice(c.id, '700000')
    const pt = await collect(c.id, '700000')
    expect(await remaining(inv)).toBe('0.00')
    const x = await cmd('POST', `/api/v1/cashbook/cash-docs/${pt.body.docId}/cancel`, { reason: 'Thu nhầm' })
    expect(x.status, JSON.stringify(x.body)).toBe(200)
    expect(await remaining(inv)).toBe('700000.00')
    const h = (await T.api('GET', `${C}/${c.id}/history`, H())).body.items
    expect(h[0].isReversal).toBe(true)
    expect(h[0].balanceAfter).toBe('700000')
    await check()
  })
})

describe('S10 — nhóm khách', () => {
  it('nghiệm thu 7: nhóm VIP (tổng bán ≥ 20 tr, tự cập nhật) — khách vượt 20 tr vào nhóm; gỡ tay không tự quay lại', async () => {
    const a = await customer({ name: 'VIP A' })
    const b = await customer({ name: 'VIP B' })
    // Tổng bán do hóa đơn (S11) cập nhật — giả lập bằng số liệu.
    await T.t.pool.query(
      `INSERT INTO customer_stats(customer_id, branch_id, total_net, txid) VALUES ($1,$3,25000000, pg_current_xact_id()), ($2,$3,1000000, pg_current_xact_id())
       ON CONFLICT (customer_id) DO UPDATE SET total_net = EXCLUDED.total_net`,
      [a.id, b.id, T.ids.b1],
    )
    const pv = await T.api('POST', '/api/v1/partners/customer-groups/preview', {
      ...H(),
      body: { conditions: [{ field: 'totalNet', op: '>=', value: '20000000' }] },
    })
    expect(pv.body.count).toBeGreaterThanOrEqual(1)
    const g = await T.api('POST', '/api/v1/partners/customer-groups', {
      ...H(),
      body: {
        name: 'VIP',
        discountRatio: '5',
        autoUpdate: true,
        conditions: [{ field: 'totalNet', op: '>=', value: '20000000' }],
      },
    })
    expect(g.status, JSON.stringify(g.body)).toBe(201)
    let members = (await T.api('GET', `/api/v1/partners/customer-groups/${g.body.id}/members`, H())).body
      .items
    expect(members.map((m: any) => m.customerId)).toEqual([a.id])
    // B vượt 20 tr → sự kiện customer.purchase_recorded → vào nhóm
    await T.t.pool.query(`UPDATE customer_stats SET total_net = 21000000 WHERE customer_id = $1`, [b.id])
    await T.app.get(EventBus).dispatch({
      eventId: randomUUID(),
      type: 'customer.purchase_recorded',
      payload: { customerId: b.id },
      dedupeKey: null,
    })
    members = (await T.api('GET', `/api/v1/partners/customer-groups/${g.body.id}/members`, H())).body.items
    expect(members.map((m: any) => m.customerId).sort()).toEqual([a.id, b.id].sort())
    // gỡ tay A → chạy lại không thêm lại; A hiện trong danh sách "đã gỡ"
    await T.api('POST', `/api/v1/partners/customer-groups/${g.body.id}/members`, {
      ...H(),
      body: { remove: [a.id] },
    })
    await T.app.get(CustomerGroupsService).recomputeAll()
    members = (await T.api('GET', `/api/v1/partners/customer-groups/${g.body.id}/members`, H())).body.items
    expect(members.map((m: any) => m.customerId)).toEqual([b.id])
    const removed = (
      await T.api('GET', `/api/v1/partners/customer-groups/${g.body.id}/members?removed=true`, H())
    ).body.items
    expect(removed.map((m: any) => m.customerId)).toEqual([a.id])
    // khách tụt dưới điều kiện (AUTO) → bị gỡ
    await T.t.pool.query(`UPDATE customer_stats SET total_net = 0 WHERE customer_id = $1`, [b.id])
    await T.app.get(CustomerGroupsService).recomputeAll()
    expect(
      (await T.api('GET', `/api/v1/partners/customer-groups/${g.body.id}/members`, H())).body.items.length,
    ).toBe(0)
    // nhóm + giảm giá hiện ở thông tin khách khi bán
    await T.api('POST', `/api/v1/partners/customer-groups/${g.body.id}/members`, {
      ...H(),
      body: { add: [a.id] },
    })
    const fs = await CustomerQuery.getForSale(T.t.pool, a.id, T.ids.b1)
    expect(fs.groups.map((x) => [x.name, x.discountRatio])).toEqual([['VIP', '5']])
  })

  it('kiểm điều kiện: dòng điều kiện trống giá trị → lỗi; tự cập nhật không điều kiện → lỗi', async () => {
    const e1 = await T.api('POST', '/api/v1/partners/customer-groups', {
      ...H(),
      body: { name: 'Lỗi', conditions: [{ field: 'totalNet', op: '>=', value: '' }] },
    })
    expect(e1.body.code).toBe('VALIDATION_FAILED')
    const e2 = await T.api('POST', '/api/v1/partners/customer-groups', {
      ...H(),
      body: { name: 'Lỗi 2', autoUpdate: true },
    })
    expect(e2.body.code).toBe('VALIDATION_FAILED')
  })

  it('chế độ người phụ trách: quản lý chỉ thấy khách của mình / chưa có người phụ trách; tìm đúng SĐT vẫn ra', async () => {
    await customer({ name: 'Khách của admin', phone: '0944000001', ownerUserId: T.ids.admin })
    await customer({ name: 'Khách của quản lý', phone: '0944000002', ownerUserId: T.ids.manager })
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'owner_manager_mode', value: true }],
    })
    const mgr = await T.token('quanly')
    const list = (await T.api('GET', `${C}?q=09440000`, H({ token: mgr }))).body.items
    expect(list.map((x: any) => x.name)).toEqual(['Khách của quản lý'])
    const exact = (await T.api('GET', `${C}?q=0944000001`, H({ token: mgr }))).body.items
    expect(exact.map((x: any) => x.name)).toEqual(['Khách của admin'])
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'owner_manager_mode', value: false }],
    })
  })
})
