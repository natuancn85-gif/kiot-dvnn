/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * NV1 (CR-038) — Nhân viên theo nghiệp vụ KiotViet: hồ sơ + thiết lập lương, ca, lịch, chấm công (muộn / làm thêm / nghỉ),
 * bảng hoa hồng (theo hàng + nhóm hàng), bảng lương (tạm tính → chốt → trả lương bằng phiếu chi sổ quỹ),
 * chặn tính trùng kỳ, khóa chấm công kỳ đã chốt, gửi lại cùng khóa không chi 2 lần, hủy phiếu chi → còn phải trả lại.
 * Bất biến sau mỗi kịch bản (phiếu chi lương đi qua bộ ghi sổ).
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let wh: string
let sup: string
let cash: string
let catId: string
let A: any
let B: any
let shift: any
let linh: any
let minh: any
let table: any
let days: string[] = []
const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const HR = '/api/v1/hr'

let pSeq = 0
const product = async (name: string, price: string) => {
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      categoryId: catId,
      unitName: 'Cái',
      barcode: `9977${String(++pSeq).padStart(8, '0')}`,
      name,
      basePrice: price,
    },
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  return r.body
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm hoa hồng' } }))
    .body.id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: 'NCC nhân viên' } })).body
    .id
  cash = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items.find((f: any) => f.type === 'CASH').id
  A = await product('Bia lon', '100000')
  B = await product('Nước ngọt', '50000')
  const r = await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: wh,
    supplierId: sup,
    lines: [
      { productId: A.id, qty: '20', unitPrice: '60000' },
      { productId: B.id, qty: '20', unitPrice: '30000' },
    ],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  // 3 ngày gần nhất theo giờ Việt Nam (hôm kia → hôm nay): hóa đơn online mang giờ hiện tại.
  days = (
    await q(
      `SELECT to_char((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - g, 'YYYY-MM-DD') AS d FROM generate_series(2, 0, -1) g`,
    )
  ).map((x) => x.d)
}, 180_000)
afterAll(async () => T?.close())

describe('NV1 — Nhân viên', () => {
  it('thu ngân không có quyền xem nhân viên; tạo ca, bảng hoa hồng, nhân viên + thiết lập lương', async () => {
    expect((await T.api('GET', `${HR}/employees`, H({ token: cashier }))).status).toBe(403)

    const s = await T.api('POST', `${HR}/shifts`, {
      ...H(),
      body: { name: 'Ca hành chính', startTime: '08:00', endTime: '17:00' },
    })
    expect(s.status, JSON.stringify(s.body)).toBe(201)
    expect(s.body.minutes).toBe(540)
    shift = s.body
    const bad = await T.api('POST', `${HR}/shifts`, {
      ...H(),
      body: { name: 'Sai', startTime: '8h', endTime: '17:00' },
    })
    expect(bad.status).toBe(400)

    const t = await T.api('POST', `${HR}/commission-tables`, {
      ...H(),
      body: {
        name: 'Hoa hồng bán lẻ',
        items: [
          { categoryId: catId, kind: 'PERCENT', value: '2' },
          { productId: B.id, kind: 'AMOUNT', value: '1000' },
        ],
      },
    })
    expect(t.status, JSON.stringify(t.body)).toBe(201)
    expect(t.body.items).toHaveLength(2)
    table = t.body
    const dupItem = await T.api('POST', `${HR}/commission-tables`, {
      ...H(),
      body: {
        name: 'Trùng',
        items: [
          { productId: B.id, kind: 'PERCENT', value: '1' },
          { productId: B.id, kind: 'AMOUNT', value: '1' },
        ],
      },
    })
    expect(dupItem.status).toBe(400)

    const e1 = await T.api('POST', `${HR}/employees`, {
      ...H(),
      body: {
        name: 'Nguyễn Thị Linh',
        phone: '0912000111',
        jobTitle: 'Thu ngân',
        userId: T.ids.admin,
        salary: {
          basis: 'SHIFT',
          baseRate: '300000',
          overtimePerHour: '30000',
          bonusTiers: [{ fromRevenue: '100000', kind: 'AMOUNT', value: '50000' }],
          allowances: [{ name: 'Ăn trưa', kind: 'PER_DAY', amount: '20000' }],
          deductions: [{ name: 'Đi muộn', kind: 'LATE', amount: '10000' }],
          commissionTableId: table.id,
        },
      },
    })
    expect(e1.status, JSON.stringify(e1.body)).toBe(201)
    expect(e1.body.code).toMatch(/^NV\d{6}$/)
    expect(e1.body.branchIds).toEqual([T.ids.b1])
    expect(e1.body.salary.commissionTableName).toBe('Hoa hồng bán lẻ')
    linh = e1.body
    // 1 tài khoản chỉ liên kết 1 nhân viên.
    const dupUser = await T.api('POST', `${HR}/employees`, {
      ...H(),
      body: { name: 'Trùng', userId: T.ids.admin },
    })
    expect(dupUser.status).toBe(422)
    const badPct = await T.api('POST', `${HR}/employees`, {
      ...H(),
      body: { name: 'Sai', salary: { bonusTiers: [{ fromRevenue: '0', kind: 'PERCENT', value: '150' }] } },
    })
    expect(badPct.status).toBe(400)
    const e2 = await T.api('POST', `${HR}/employees`, {
      ...H(),
      body: {
        name: 'Trần Văn Minh',
        salary: { basis: 'STANDARD_DAY', baseRate: '2600000', standardDays: 26 },
      },
    })
    expect(e2.status, JSON.stringify(e2.body)).toBe(201)
    minh = e2.body
    const list = await T.api('GET', `${HR}/employees?q=linh`, H())
    expect(list.body.items.map((x: any) => x.id)).toEqual([linh.id])
    // Chi nhánh 2 không thấy nhân viên chi nhánh 1.
    expect((await T.api('GET', `${HR}/employees`, H({ branch: T.ids.b2 }))).body.items).toHaveLength(0)
  })

  it('xếp lịch 3 ngày, chấm công: đi muộn + làm thêm, nghỉ có phép, nghỉ không phép, chấm nhanh', async () => {
    const s = await T.api('POST', `${HR}/schedules`, {
      ...H(),
      body: { employeeIds: [linh.id, minh.id], shiftIds: [shift.id], from: days[0], to: days[2] },
    })
    expect(s.status, JSON.stringify(s.body)).toBe(201)
    expect(s.body.added).toBe(6)
    const again = await T.api('POST', `${HR}/schedules`, {
      ...H(),
      body: { employeeIds: [linh.id], shiftIds: [shift.id], from: days[0], to: days[2] },
    })
    expect(again.body.added).toBe(0)
    const list = await T.api('GET', `${HR}/schedules?from=${days[0]}&to=${days[2]}`, H())
    expect(list.body.items).toHaveLength(6)

    const a1 = await T.api('PUT', `${HR}/attendances`, {
      ...H(),
      body: {
        employeeId: linh.id,
        shiftId: shift.id,
        workDate: days[0],
        status: 'WORKED',
        checkIn: '08:10',
        checkOut: '18:00',
      },
    })
    expect(a1.status, JSON.stringify(a1.body)).toBe(200)
    expect(a1.body).toMatchObject({
      lateMinutes: 10,
      earlyMinutes: 0,
      overtimeMinutes: 60,
      workedMinutes: 530,
    })
    for (const [d, st] of [
      [days[1], 'LEAVE_PAID'],
      [days[2], 'LEAVE_UNPAID'],
    ] as const) {
      const r = await T.api('PUT', `${HR}/attendances`, {
        ...H(),
        body: { employeeId: linh.id, shiftId: shift.id, workDate: d, status: st },
      })
      expect(r.status, JSON.stringify(r.body)).toBe(200)
    }
    const bulk = await T.api('POST', `${HR}/attendances/bulk`, {
      ...H(),
      body: {
        items: [days[0], days[1]].map((d) => ({
          employeeId: minh.id,
          shiftId: shift.id,
          workDate: d,
          status: 'WORKED',
        })),
      },
    })
    expect(bulk.status, JSON.stringify(bulk.body)).toBe(200)
    const att = await T.api('GET', `${HR}/attendances?from=${days[0]}&to=${days[2]}`, H())
    expect(att.body.items).toHaveLength(5)
  })

  it('bán hàng (người bán = tài khoản của Linh) → bảng lương tạm tính đúng từng khoản', async () => {
    const inv = await cmd('POST', '/api/v1/sales/invoices', {
      lines: [
        { productId: A.id, qty: '2' },
        { productId: B.id, qty: '3' },
      ],
      payments: [{ method: 'CASH', amount: '350000' }],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)

    const r = await T.api('POST', `${HR}/paysheets`, {
      ...H(),
      body: { periodStart: days[0], periodEnd: days[2] },
    })
    expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(r.body).toMatchObject({ status: 'DRAFT', employeeCount: 2 })
    expect(r.body.code).toMatch(/^BL\d{6}$/)
    const l = r.body.payslips.find((p: any) => p.employeeId === linh.id)
    expect(l).toMatchObject({
      workShifts: 2,
      workDays: 2,
      lateCount: 1,
      overtimeMinutes: 60,
      revenue: '350000',
      baseSalary: '600000', // 2 ca (đi làm + nghỉ có phép) × 300.000
      overtimePay: '30000',
      bonus: '50000',
      commission: '7000', // Bia: 2% × 200.000 (theo nhóm) + Nước ngọt: 1.000 × 3 (theo hàng)
      allowance: '40000',
      deduction: '10000',
      total: '717000',
      paid: '0',
      remaining: '717000',
    })
    const m = r.body.payslips.find((p: any) => p.employeeId === minh.id)
    expect(m).toMatchObject({ workDays: 2, baseSalary: '200000', revenue: '0', total: '200000' })
    expect(r.body.total).toBe('917000')

    // Cùng kỳ, cùng nhân viên → không tính 2 lần.
    const dup = await T.api('POST', `${HR}/paysheets`, {
      ...H(),
      body: { periodStart: days[1], periodEnd: days[2] },
    })
    expect(dup.status).toBe(400)

    // Thưởng khác giữ nguyên khi tải lại.
    const u = await T.api('PUT', `${HR}/payslips/${l.id}`, {
      ...H(),
      body: { extraBonus: '3000', note: 'Thưởng chuyên cần' },
    })
    expect(u.status, JSON.stringify(u.body)).toBe(200)
    expect(u.body.total).toBe('720000')
    // Thêm chấm công Linh ngày 3 → tải lại: thêm 1 ca.
    await T.api('PUT', `${HR}/attendances`, {
      ...H(),
      body: { employeeId: linh.id, shiftId: shift.id, workDate: days[2], status: 'WORKED' },
    })
    const re = await T.api('POST', `${HR}/paysheets/${r.body.id}/recalc`, H())
    expect(re.status, JSON.stringify(re.body)).toBe(200)
    const l2 = re.body.payslips.find((p: any) => p.employeeId === linh.id)
    expect(l2).toMatchObject({
      workShifts: 3,
      baseSalary: '900000',
      allowance: '60000',
      extraBonus: '3000',
      total: '1040000',
    })
    linh.slip = l2
    linh.sheet = re.body
    await check()
  })

  it('chốt lương → khóa chấm công kỳ đó; trả lương bằng phiếu chi, gửi lại không chi 2 lần, không trả vượt', async () => {
    const sheet = linh.sheet
    const early = await cmd('POST', `${HR}/paysheets/${sheet.id}/pay`, {
      fundId: cash,
      items: [{ payslipId: linh.slip.id, amount: '1000' }],
    })
    expect(early.status).toBe(422)
    const lk = await T.api('POST', `${HR}/paysheets/${sheet.id}/lock`, H())
    expect(lk.status, JSON.stringify(lk.body)).toBe(200)
    expect(lk.body.status).toBe('LOCKED')
    const edit = await T.api('PUT', `${HR}/attendances`, {
      ...H(),
      body: { employeeId: linh.id, shiftId: shift.id, workDate: days[0], status: 'LEAVE_UNPAID' },
    })
    expect(edit.status).toBe(422)
    expect((await T.api('POST', `${HR}/paysheets/${sheet.id}/recalc`, H())).status).toBe(422)

    const key = randomUUID()
    const body = { fundId: cash, items: [{ payslipId: linh.slip.id, amount: '500000' }] }
    const p1 = await cmd('POST', `${HR}/paysheets/${sheet.id}/pay`, body, {}, key)
    expect(p1.status, JSON.stringify(p1.body)).toBe(200)
    expect(p1.body.items[0].code).toMatch(/^PC/)
    const p2 = await cmd('POST', `${HR}/paysheets/${sheet.id}/pay`, body, {}, key)
    expect(p2.status, JSON.stringify(p2.body)).toBe(200)
    expect(p2.body.items[0].cashDocId).toBe(p1.body.items[0].cashDocId)
    const docs = await q(
      `SELECT doc_type, amount::text, related_doc_type, payer_payee_name FROM cash_docs WHERE related_doc_id = $1`,
      [linh.slip.id],
    )
    expect(docs).toEqual([
      {
        doc_type: 'PC',
        amount: '500000.00',
        related_doc_type: 'PAYSLIP',
        payer_payee_name: 'Nguyễn Thị Linh',
      },
    ])
    const over = await cmd('POST', `${HR}/paysheets/${sheet.id}/pay`, {
      fundId: cash,
      items: [{ payslipId: linh.slip.id, amount: '600000' }],
    })
    expect(over.status).toBe(400)
    const d = await T.api('GET', `${HR}/paysheets/${sheet.id}`, H())
    expect(d.body).toMatchObject({ paid: '500000', remaining: '740000' })
    const mine = await T.api('GET', `${HR}/employees/${linh.id}/payslips`, H())
    expect(mine.body.owed).toBe('540000')
    // Còn nợ lương → không xóa nhân viên được.
    expect((await T.api('DELETE', `${HR}/employees/${linh.id}`, H())).status).toBe(422)
    // Sửa phiếu chi lương ở sổ quỹ bị chặn (hủy rồi trả lại).
    const rep = await cmd('POST', `/api/v1/cashbook/cash-docs/${p1.body.items[0].cashDocId}/replace`, {
      docType: 'PC',
      fundId: cash,
      voucherTypeId: (await q(`SELECT id FROM cash_voucher_types WHERE system_code = 'SALARY'`))[0].id,
      amount: '1',
    })
    expect(rep.status).toBe(400)
    linh.pay = p1.body.items[0]
    await check()
  })

  it('hủy bảng lương: còn phiếu chi thì chặn; hủy phiếu chi ở sổ quỹ → còn phải trả lại → hủy được', async () => {
    const sheet = linh.sheet
    expect((await T.api('POST', `${HR}/paysheets/${sheet.id}/cancel`, H())).status).toBe(422)
    const c = await cmd('POST', `/api/v1/cashbook/cash-docs/${linh.pay.cashDocId}/cancel`, {
      reason: 'Chi nhầm',
    })
    expect(c.status, JSON.stringify(c.body)).toBeLessThan(300)
    const d = await T.api('GET', `${HR}/paysheets/${sheet.id}`, H())
    expect(d.body).toMatchObject({ paid: '0', remaining: '1240000' })
    const x = await T.api('POST', `${HR}/paysheets/${sheet.id}/cancel`, H())
    expect(x.status, JSON.stringify(x.body)).toBe(204)
    // Hủy rồi → kỳ đó tạo lại được; chấm công mở lại.
    const edit = await T.api('PUT', `${HR}/attendances`, {
      ...H(),
      body: { employeeId: linh.id, shiftId: shift.id, workDate: days[0], status: 'WORKED' },
    })
    expect(edit.status, JSON.stringify(edit.body)).toBe(200)
    expect((await T.api('GET', `${HR}/paysheets`, H())).body.items[0].status).toBe('CANCELLED')
    await check()
  })

  it('ca đã có chấm công không xóa được; bảng hoa hồng đang dùng không xóa được; xóa nhân viên hết nợ', async () => {
    expect((await T.api('DELETE', `${HR}/shifts/${shift.id}`, H())).status).toBe(422)
    expect((await T.api('DELETE', `${HR}/commission-tables/${table.id}`, H())).status).toBe(422)
    const del = await T.api('DELETE', `${HR}/employees/${minh.id}`, H())
    expect(del.status, JSON.stringify(del.body)).toBe(204)
    expect((await T.api('GET', `${HR}/employees`, H())).body.items.map((x: any) => x.id)).toEqual([linh.id])
  })
})
