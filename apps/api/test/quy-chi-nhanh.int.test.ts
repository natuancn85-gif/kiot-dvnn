/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-041 — Sổ quỹ: tài khoản ngân hàng của công ty ("Toàn hệ thống", phân quyền từng tài khoản), chuyển tiền giữa chi nhánh
 * (gửi → đang chuyển → nhận vào tiền mặt chi nhánh nhận; hủy khi chưa nhận), lọc sổ quỹ theo nhiều chi nhánh / loại quỹ.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let cash1: string
let cash2: string
const types: Record<string, string> = {}
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const check = () => assertInvariants(T.t.pool)
const closing = async (branch: string, extra: Record<string, string> = {}) => {
  const qs = new URLSearchParams({ from: '2020-01-01', ...extra }).toString()
  const r = await T.api('GET', `/api/v1/cashbook/summary?${qs}`, H({ branch }))
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r.body.closing as string
}
const cashClosing = (branch: string, fundId: string) => closing(branch, { fundIds: fundId })

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  const f1 = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
  cash1 = f1.find((f: any) => f.type === 'CASH').id
  cash2 = (await T.api('GET', '/api/v1/cashbook/funds', H({ branch: T.ids.b2 }))).body.items.find(
    (f: any) => f.type === 'CASH',
  ).id
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    types[t.systemCode ?? t.name] = t.id
  for (const [branch, fundId] of [
    [T.ids.b1, cash1],
    [T.ids.b2, cash2],
  ] as const) {
    const r = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      { docType: 'PT', fundId, voucherTypeId: types.OPENING_BALANCE, amount: '10000000' },
      { branch },
    )
    expect(r.status, JSON.stringify(r.body)).toBe(201)
  }
}, 180_000)
afterAll(async () => T?.close())

describe('CR-041 — tài khoản ngân hàng của công ty', () => {
  it('"Toàn hệ thống": dùng ở mọi chi nhánh, chi nhánh tạo sau tự có', async () => {
    const r = await T.api('POST', '/api/v1/cashbook/funds', {
      ...H(),
      body: {
        type: 'BANK',
        name: 'TK công ty ACB',
        bankName: 'ACB',
        accountNumber: '999888777',
        accountName: 'CONG TY',
        branchIds: [],
        allBranches: true,
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body.allBranches).toBe(true)
    expect([...r.body.branchIds].sort()).toEqual([T.ids.b1, T.ids.b2].sort())
    const nb = await T.api('POST', '/api/v1/platform/branches', {
      ...H(),
      body: { code: 'CN9', name: 'Chi nhánh 9' },
    })
    expect(nb.status, JSON.stringify(nb.body)).toBe(201)
    const f = (await T.api('GET', '/api/v1/cashbook/funds', H({ branch: nb.body.id }))).body.items
    expect(f.map((x: any) => x.name)).toContain('TK công ty ACB')
    // Tiền mặt vẫn riêng từng chi nhánh: chi nhánh mới có quỹ tiền mặt của riêng nó, không thấy tiền mặt CN1
    expect(f.filter((x: any) => x.type === 'CASH').map((x: any) => x.id)).not.toContain(cash1)
  })

  it('phân quyền từng tài khoản: không có tên → không thấy, không lập phiếu được', async () => {
    const r = await T.api('POST', '/api/v1/cashbook/funds', {
      ...H(),
      body: {
        type: 'BANK',
        name: 'TK riêng giám đốc',
        branchIds: [T.ids.b1],
        restrictUsers: true,
        userIds: [],
      },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    const id = r.body.id as string
    expect(r.body.restrictUsers).toBe(true)
    const seen = (await T.api('GET', '/api/v1/cashbook/funds', H({ token: manager }))).body.items
    expect(seen.map((x: any) => x.id)).not.toContain(id)
    const pt = await cmd(
      'POST',
      '/api/v1/cashbook/cash-docs',
      { docType: 'PT', fundId: id, voucherTypeId: types.OPENING_BALANCE, amount: '1000' },
      { token: manager },
    )
    expect(pt.status).toBe(403)
    // lọc sổ quỹ theo tài khoản này: quản lý không thấy phiếu nào (quỹ bị bỏ khỏi phạm vi)
    await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: id,
      voucherTypeId: types.OPENING_BALANCE,
      amount: '5000',
    })
    const v = await T.api(
      'GET',
      `/api/v1/cashbook/vouchers?from=2020-01-01&fundIds=${id}`,
      H({ token: manager }),
    )
    expect(v.body.items.length).toBe(0)
    // CR-056: quản lý không được giao tài khoản này → không hủy được phiếu chuyển quỹ tiền mặt → tài khoản đó
    const ft = await cmd('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
      fromFundId: cash1,
      toFundId: id,
      amount: '20000',
    })
    expect(ft.status, JSON.stringify(ft.body)).toBe(201)
    const ftCancel = await cmd(
      'POST',
      `/api/v1/cashbook/cash-docs/${ft.body.docId}/cancel`,
      { reason: 'thử' },
      { token: manager },
    )
    expect(ftCancel.status).toBe(403)
    expect(
      (await cmd('POST', `/api/v1/cashbook/cash-docs/${ft.body.docId}/cancel`, { reason: 'dọn' })).status,
    ).toBeLessThan(300)
    // cấp quyền cho quản lý
    const u = await T.api('PUT', `/api/v1/cashbook/funds/${id}`, {
      ...H(),
      body: { name: 'TK riêng giám đốc', userIds: [T.ids.manager] },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    expect(u.body.userIds).toContain(T.ids.manager)
    const seen2 = (await T.api('GET', '/api/v1/cashbook/funds', H({ token: manager }))).body.items
    expect(seen2.map((x: any) => x.id)).toContain(id)
    const v2 = await T.api(
      'GET',
      `/api/v1/cashbook/vouchers?from=2020-01-01&fundIds=${id}`,
      H({ token: manager }),
    )
    expect(v2.body.items.length).toBe(3) // phiếu đầu kỳ + dòng thu của phiếu chuyển quỹ + dòng ghi đảo khi hủy
    const opts = await T.api('GET', '/api/v1/cashbook/funds/user-options', H())
    expect(opts.body.items.map((x: any) => x.id)).toContain(T.ids.cashier)
    await check()
  })
})

describe('CR-041 — chuyển tiền giữa chi nhánh', () => {
  it('gửi → đang chuyển (CN1 giảm, CN2 chưa đổi) → CN2 nhận vào tiền mặt; nhận lại không ghi 2 lần', async () => {
    const before1 = await cashClosing(T.ids.b1, cash1)
    const before2 = await cashClosing(T.ids.b2, cash2)
    const key = randomUUID()
    const s = await cmd(
      'POST',
      '/api/v1/cashbook/branch-transfers',
      { fromFundId: cash1, toBranchId: T.ids.b2, amount: '3000000', note: 'nộp tiền về CN2' },
      {},
      key,
    )
    expect(s.status, JSON.stringify(s.body)).toBe(201)
    expect(s.body.status).toBe('SENT')
    expect(s.body.code).toMatch(/^CTQ\d{6}$/)
    // gửi lại cùng khóa → kết quả cũ
    const again = await cmd(
      'POST',
      '/api/v1/cashbook/branch-transfers',
      { fromFundId: cash1, toBranchId: T.ids.b2, amount: '3000000' },
      {},
      key,
    )
    expect(again.body.id).toBe(s.body.id)
    expect(await cashClosing(T.ids.b1, cash1)).toBe(String(Number(before1) - 3_000_000))
    expect(await cashClosing(T.ids.b2, cash2)).toBe(before2)
    const in2 = await T.api('GET', '/api/v1/cashbook/branch-transfers?direction=IN', H({ branch: T.ids.b2 }))
    expect(in2.body.pendingIn).toBe(1)
    expect(in2.body.items[0].id).toBe(s.body.id)
    // nhận ở sai chi nhánh → chặn
    const wrong = await T.api('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/receive`, H())
    expect(wrong.status).toBe(403)
    const rc = await T.api(
      'POST',
      `/api/v1/cashbook/branch-transfers/${s.body.id}/receive`,
      H({ branch: T.ids.b2 }),
    )
    expect(rc.status, JSON.stringify(rc.body)).toBe(200)
    expect(rc.body.status).toBe('RECEIVED')
    expect(rc.body.receiveDocCode).toMatch(/^PT/)
    const rc2 = await T.api(
      'POST',
      `/api/v1/cashbook/branch-transfers/${s.body.id}/receive`,
      H({ branch: T.ids.b2 }),
    )
    expect(rc2.status).toBe(200)
    expect(await cashClosing(T.ids.b2, cash2)).toBe(String(Number(before2) + 3_000_000))
    // đã nhận → không hủy được; phiếu chi / thu của phiếu chuyển không hủy / sửa tay ở sổ quỹ
    const c = await cmd('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/cancel`, { reason: 'thử' })
    expect(c.status).toBe(400)
    const manual = await cmd('POST', `/api/v1/cashbook/cash-docs/${s.body.sendDocId}/cancel`, {
      reason: 'thử',
    })
    expect(manual.status).toBe(400)
    await check()
  })

  it('hủy khi đang chuyển → tiền về lại quỹ gửi; chi nhánh nhận không nhận được nữa', async () => {
    const before1 = await cashClosing(T.ids.b1, cash1)
    const s = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
      fromFundId: cash1,
      toBranchId: T.ids.b2,
      amount: '500000',
    })
    expect(s.status, JSON.stringify(s.body)).toBe(201)
    // CN2 hủy → chặn (chỉ chi nhánh gửi)
    const c2 = await cmd(
      'POST',
      `/api/v1/cashbook/branch-transfers/${s.body.id}/cancel`,
      { reason: 'x' },
      { branch: T.ids.b2 },
    )
    expect(c2.status).toBe(403)
    const c = await cmd('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/cancel`, {
      reason: 'chuyển nhầm',
    })
    expect(c.status, JSON.stringify(c.body)).toBe(200)
    expect(c.body.status).toBe('CANCELLED')
    expect(await cashClosing(T.ids.b1, cash1)).toBe(before1)
    // CR-056: tên người hủy bị trống (máy chủ dừng ngay sau khi hủy) → bấm hủy lại thì tự điền đúng người đã hủy.
    const by = async () =>
      (await T.t.pool.query(`SELECT cancelled_by FROM fund_branch_transfers WHERE id = $1`, [s.body.id]))
        .rows[0].cancelled_by
    expect(await by()).toBe(T.ids.admin)
    await T.t.pool.query(`UPDATE fund_branch_transfers SET cancelled_by = NULL WHERE id = $1`, [s.body.id])
    const cAgain = await cmd('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/cancel`, {
      reason: 'lại',
    })
    expect(cAgain.status).toBe(200)
    expect(await by()).toBe(T.ids.admin)
    // CR-056: chi nhánh khác gửi lại đúng khóa của phiếu này → không được trả nội dung phiếu.
    const peek = await cmd(
      'POST',
      '/api/v1/cashbook/branch-transfers',
      { fromFundId: cash2, toBranchId: T.ids.b1, amount: '1000' },
      { branch: T.ids.b2 },
      s.body.id,
    )
    expect(peek.status).toBe(403)
    const rc = await T.api(
      'POST',
      `/api/v1/cashbook/branch-transfers/${s.body.id}/receive`,
      H({ branch: T.ids.b2 }),
    )
    expect(rc.status).toBe(400)
    await check()
  })

  it('CR-056: vừa nhận vừa hủy cùng lúc → chỉ 1 lệnh thành; phiếu chuyển luôn khớp phiếu thu / chi', async () => {
    for (let i = 0; i < 6; i++) {
      const s = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
        fromFundId: cash1,
        toBranchId: T.ids.b2,
        amount: '100000',
      })
      expect(s.status, JSON.stringify(s.body)).toBe(201)
      const [rc, c] = await Promise.all([
        T.api('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/receive`, H({ branch: T.ids.b2 })),
        cmd('POST', `/api/v1/cashbook/branch-transfers/${s.body.id}/cancel`, { reason: 'đua lệnh' }),
      ])
      expect([rc.status, c.status].filter((x) => x === 200).length, `${rc.status}/${c.status}`).toBe(1)
      expect([rc.status, c.status].every((x) => x === 200 || x === 400 || x === 409)).toBe(true)
    }
    // Trạng thái phiếu chuyển phải khớp phiếu chi gửi + phiếu thu nhận (được cả hai hoặc không gì cả).
    const bad = await T.t.pool.query(
      `SELECT t.code, t.status, sd.status AS send_status, rd.status AS receive_status
       FROM fund_branch_transfers t LEFT JOIN cash_docs sd ON sd.id = t.send_doc_id LEFT JOIN cash_docs rd ON rd.id = t.receive_doc_id
       WHERE NOT ((t.status = 'SENT' AND sd.status = 'COMPLETED' AND rd.id IS NULL)
               OR (t.status = 'RECEIVED' AND sd.status = 'COMPLETED' AND rd.status = 'COMPLETED')
               OR (t.status = 'CANCELLED' AND sd.status = 'CANCELLED' AND rd.id IS NULL))`,
    )
    expect(bad.rows).toEqual([])
    const orphan = await T.t.pool.query(
      `SELECT d.code FROM cash_docs d WHERE d.related_doc_type = 'FUND_BRANCH_TRANSFER'
         AND NOT EXISTS (SELECT 1 FROM fund_branch_transfers t WHERE t.send_doc_id = d.id OR t.receive_doc_id = d.id)`,
    )
    expect(orphan.rows).toEqual([])
    await check()
  })

  it('CR-056: gửi vượt tồn quỹ bị chặn → không để lại phiếu chuyển lẻ', async () => {
    const n0 = (await T.t.pool.query(`SELECT count(*)::int AS n FROM fund_branch_transfers`)).rows[0].n
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'block_cash_overdraft', value: true }],
    })
    const s = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
      fromFundId: cash1,
      toBranchId: T.ids.b2,
      amount: '999000000000',
    })
    await T.api('PUT', '/api/v1/platform/settings', {
      ...H(),
      body: [{ scope: 'SYSTEM', key: 'block_cash_overdraft', value: false }],
    })
    expect(s.status).toBeGreaterThanOrEqual(400)
    expect((await T.t.pool.query(`SELECT count(*)::int AS n FROM fund_branch_transfers`)).rows[0].n).toBe(n0)
    await check()
  })

  it('gửi từ tài khoản ngân hàng, chặn gửi cho chính mình / quỹ không dùng ở chi nhánh', async () => {
    const bank = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find(
      (f: any) => f.name === 'TK công ty ACB',
    ).id
    await cmd('POST', '/api/v1/cashbook/cash-docs', {
      docType: 'PT',
      fundId: bank,
      voucherTypeId: types.OPENING_BALANCE,
      amount: '2000000',
    })
    const ok = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
      fromFundId: bank,
      toBranchId: T.ids.b2,
      amount: '1000000',
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    expect(ok.body.fromFundName).toBe('TK công ty ACB')
    const self = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
      fromFundId: cash1,
      toBranchId: T.ids.b1,
      amount: '1000',
    })
    expect(self.status).toBe(400)
    const other = await cmd('POST', '/api/v1/cashbook/branch-transfers', {
      fromFundId: cash2,
      toBranchId: T.ids.b2,
      amount: '1000',
    })
    expect(other.status).toBe(403) // tiền mặt CN2 không dùng ở CN1
    await check()
  })
})

describe('CR-041 — lọc sổ quỹ theo chi nhánh / loại quỹ', () => {
  it('branchIds=all gộp nhiều chi nhánh; fundType lọc loại quỹ; người 1 chi nhánh không chọn được chi nhánh khác', async () => {
    const all = await T.api('GET', '/api/v1/cashbook/vouchers?from=2020-01-01&branchIds=all&limit=200', H())
    expect(all.status, JSON.stringify(all.body)).toBe(200)
    const branches = new Set(all.body.items.map((v: any) => v.branchId))
    expect(branches.has(T.ids.b1) && branches.has(T.ids.b2)).toBe(true)
    const bankOnly = await T.api(
      'GET',
      '/api/v1/cashbook/vouchers?from=2020-01-01&branchIds=all&fundType=BANK&limit=200',
      H(),
    )
    const cashIds = new Set([cash1, cash2])
    expect(bankOnly.body.items.length).toBeGreaterThan(0)
    expect(bankOnly.body.items.every((v: any) => !cashIds.has(v.fundId))).toBe(true)
    // tổng 2 chi nhánh = tổng từng chi nhánh
    const c1 = await closing(T.ids.b1)
    const c2 = await closing(T.ids.b2)
    const both = await closing(T.ids.b1, { branchIds: `${T.ids.b1},${T.ids.b2}` })
    expect(Number(both)).toBe(Number(c1) + Number(c2))
    const denied = await T.api(
      'GET',
      `/api/v1/cashbook/vouchers?branchIds=${T.ids.b2}`,
      H({ token: manager }),
    )
    expect(denied.status).toBe(403)
    const mine = await T.api('GET', '/api/v1/cashbook/vouchers?branchIds=all', H({ token: manager }))
    expect(mine.status).toBe(200)
    expect(mine.body.items.every((v: any) => v.branchId === T.ids.b1)).toBe(true)
  })
})
