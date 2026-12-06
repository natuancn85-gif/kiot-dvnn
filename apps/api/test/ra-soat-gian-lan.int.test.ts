/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * CR-054 — rà soát gian lận (05/12/2026): mỗi `it` dựng lại 1 tình huống nhân viên từng lợi dụng được với cấu hình MẶC ĐỊNH và
 * vai trò mẫu, nay phải bị chặn / bị báo ngay cho Chủ cửa hàng.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { bootApp, invoiceAt, type TestApp } from './helpers'

let T: TestApp
let admin: string
let cashier: string
let kho: string
let productId: string
let catId: string
let w1: string
let cashFund: string
const PW = 'mat-khau-8'
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const cmd = (token: string, path: string, body: unknown) =>
  T.api('POST', path, { token, branch: T.ids.b1, body, headers: { 'idempotency-key': randomUUID() } })
const A = { branch: '' as string, token: '' as string }
const fundBalance = async () =>
  (
    await q(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'IN' THEN amount ELSE -amount END), 0)::text AS b
       FROM cash_vouchers WHERE fund_id = $1`,
      [cashFund],
    )
  )[0]?.b
const grant = (userId: string, key: string) =>
  q(
    `INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted) VALUES ($1,$2,$3,true)
     ON CONFLICT DO NOTHING`,
    [userId, T.ids.b1, key],
  )

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  cashier = await T.token('thungan')
  A.branch = T.ids.b1
  A.token = admin
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...A, body: { name: 'Nhóm RS' } })).body.id
  productId = (
    await T.api('POST', '/api/v1/catalog/products', {
      ...A,
      body: { name: 'Bia RS', categoryId: catId, unitName: 'Lon', basePrice: '10000' },
    })
  ).body.id
  w1 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  const funds = (await T.api('GET', '/api/v1/cashbook/funds', A)).body.items
  cashFund = funds.find((f: any) => f.type === 'CASH').id
  const r = await cmd(admin, '/api/v1/purchasing/purchase-receipts', {
    action: 'complete',
    warehouseId: w1,
    lines: [{ productId, qty: '1000', unitPrice: '6000' }],
  })
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  const s = await cmd(admin, '/api/v1/sales/invoices', {
    lines: [{ productId, qty: '500' }],
    payments: [{ method: 'CASH', amount: '5000000' }],
  })
  expect(s.status, JSON.stringify(s.body)).toBe(201)
  const username = `kho${randomUUID().slice(0, 6)}`
  const u = await T.api('POST', '/api/v1/platform/users', {
    ...A,
    body: {
      username,
      password: PW,
      displayName: 'NV kho',
      branchRoles: [{ branchId: T.ids.b1, roleId: T.ids.roles['Nhân viên kho'] }],
    },
  })
  expect(u.status, JSON.stringify(u.body)).toBe(201)
  const lg = await T.login(username, PW)
  expect(lg.status, JSON.stringify(lg.body)).toBe(200)
  kho = lg.body.accessToken
}, 180_000)
afterAll(async () => T?.close())

describe('CR-054 — chặn lỗ hổng gian lận', () => {
  it('[1] nhân viên kho không rút được tiền két qua phiếu nhập; giá nhập khác giá gần nhất bị chặn', async () => {
    const before = await fundBalance()
    const pay = await cmd(kho, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '6000' }],
      payment: { amount: '60000', fundId: cashFund },
    })
    expect(pay.status, JSON.stringify(pay.body)).toBe(403)
    const price = await cmd(kho, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '300000' }],
    })
    expect(price.status, JSON.stringify(price.body)).toBe(403)
    expect(await fundBalance()).toBe(before)
    // Đúng giá nhập gần nhất, không trả tiền → vẫn nhập được (việc kho không bị cản).
    const ok = await cmd(kho, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '6000' }],
    })
    expect(ok.status, JSON.stringify(ok.body)).toBe(201)
    // Phiếu tạm giá khác vẫn lưu được (người có quyền hoàn thành).
    const draft = await cmd(kho, '/api/v1/purchasing/purchase-receipts', {
      action: 'draft',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '6500' }],
    })
    expect(draft.status, JSON.stringify(draft.body)).toBe(201)
    // Chạy thử 05/12: đúng giá nhưng gõ "chi phí nhập hàng" tùy ý (cộng vào giá vốn + nợ NCC) → cũng bị chặn.
    const ct = (await T.api('GET', '/api/v1/purchasing/cost-types', A)).body.items[0]
    const cost = await cmd(kho, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '6000' }],
      costs: [{ costTypeId: ct.id, value: '5000000' }],
    })
    expect(cost.status, JSON.stringify(cost.body)).toBe(403)
    const ownerCost = await cmd(admin, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId, qty: '10', unitPrice: '6000' }],
      costs: [{ costTypeId: ct.id, value: '50000' }],
    })
    expect(ownerCost.status, JSON.stringify(ownerCost.body)).toBe(201)
  })

  it('[2] trả hàng hóa đơn quá hạn bị chặn (mặc định mới)', async () => {
    const old = await invoiceAt(T, {
      branchId: T.ids.b1,
      warehouseId: w1,
      productId,
      qty: '20',
      price: '10000',
      cashFund,
      at: new Date(Date.now() - 30 * 86_400_000),
    })
    const id = (old as any).docId
    const lines = (
      await T.api('GET', `/api/v1/sales/invoices/${id}/returnable`, { token: admin, branch: T.ids.b1 })
    ).body.lines
    const r = await cmd(cashier, '/api/v1/sales/returns', {
      invoiceId: id,
      lines: [{ invoiceLineId: lines[0].invoiceLineId, qty: '20' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400)
    expect(r.body.code).toBe('RETURN_PERIOD_EXPIRED')
  })

  it('[3] thu ngân không giảm giá quá mức cho phép (thiết lập 10%)', async () => {
    // CR-057: mặc định 0 (không quyền thì không giảm) — ở đây Chủ cửa hàng cho giảm tay tới 10%.
    const st = await T.api('PUT', '/api/v1/platform/settings', {
      ...A,
      body: [{ scope: 'SYSTEM', key: 'max_discount_ratio', value: 10 }],
    })
    expect([200, 204], JSON.stringify(st.body)).toContain(st.status)
    const r = await cmd(cashier, '/api/v1/sales/invoices', {
      lines: [{ productId, qty: '5' }],
      discountRatio: '100',
      payments: [{ method: 'CASH', amount: '0' }],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
    const ten = await cmd(cashier, '/api/v1/sales/invoices', {
      lines: [{ productId, qty: '5' }],
      discountRatio: '10',
      payments: [{ method: 'CASH', amount: '45000' }],
    })
    expect(ten.status, JSON.stringify(ten.body)).toBe(201)
    // Chạy thử 05/12: giảm dòng 10% rồi giảm hóa đơn 10% nữa (= 19%) → tính gộp, bị chặn; 5% + 5% vẫn được.
    const stacked = await cmd(cashier, '/api/v1/sales/invoices', {
      lines: [{ productId, qty: '5', lineDiscountRatio: '10' }],
      discountRatio: '10',
      payments: [{ method: 'CASH', amount: '40500' }],
    })
    expect(stacked.status, JSON.stringify(stacked.body)).toBe(403)
    const small = await cmd(cashier, '/api/v1/sales/invoices', {
      lines: [{ productId, qty: '5', lineDiscountRatio: '5' }],
      discountRatio: '5',
      payments: [{ method: 'CASH', amount: '45125' }],
    })
    expect(small.status, JSON.stringify(small.body)).toBe(201)
  })

  const posSession = async () => {
    const s = (
      await T.api('POST', '/api/v1/auth/pos-session', {
        token: cashier,
        body: { installId: randomUUID(), branchId: T.ids.b1 },
      })
    ).body
    cashier = await T.token('thungan')
    return s
  }
  const offlineItem = (code: string, seq: number, unit: string, base: string) => {
    const r = computeInvoice({
      lines: [{ qty: '10', unitPrice: unit, vatRate: '0' }],
      taxMode: 'NONE',
      cashRounding: 'NONE',
    })
    const now = new Date()
    return {
      clientUuid: randomUUID(),
      deviceSeq: seq,
      code: `HDO-${code}-${String(seq).padStart(6, '0')}`,
      deviceSoldAt: now.toISOString(),
      clockOffsetMs: 0,
      clockSampledAt: new Date(now.getTime() - 60_000).toISOString(),
      monotonicElapsedMs: 60_000,
      catalogTxid: '1',
      invoice: {
        customerId: null,
        lines: [{ productId, qty: '10', unitPrice: unit, basePrice: base, vatRate: '0' }],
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
  }
  const codes = (x: any) => (x.warnings ?? []).map((w: any) => w.code)
  const sender = (token: string) => (item: unknown) =>
    T.api('POST', '/api/v1/sync/offline-invoices', { token, branch: T.ids.b1, body: { items: [item] } })

  it('[4] hóa đơn offline khai "giá gốc" = giá đã hạ → vẫn bị coi là sửa giá + báo ngay chủ', async () => {
    const s = await posSession()
    const send = sender(s.accessToken)
    const forged = (await send(offlineItem(s.device.code, 1, '1000', '1000'))).body[0]
    expect(forged.status).toBe('ACCEPTED')
    // CR-057: giá gốc không khớp giá nào của hệ thống → BASE_PRICE_UNKNOWN (cũng là lý do báo ngay).
    expect(codes(forged)).toContain('BASE_PRICE_UNKNOWN')
    const n = await q(
      `SELECT 1 FROM notifications WHERE template = 'offline.risky' AND user_id = $1 AND data->>'code' = $2`,
      [T.ids.admin, forged.code],
    )
    expect(n.length).toBe(1)
    // Giá gốc là giá cũ thật (vừa đổi giá trong lúc máy offline) → chỉ "giá đã đổi", không bị coi là gian lận.
    const up = await T.api('PUT', `/api/v1/catalog/products/${productId}`, {
      ...A,
      body: { name: 'Bia RS', categoryId: catId, unitName: 'Lon', basePrice: '11000' },
    })
    expect(up.status, JSON.stringify(up.body)).toBe(200)
    const stale = (await send(offlineItem(s.device.code, 2, '10000', '10000'))).body[0]
    expect(codes(stale)).toContain('PRICE_CHANGED')
    expect(codes(stale)).not.toContain('PRICE_EDIT_NO_PERMISSION')
  })

  it('[5] số hóa đơn offline nhảy cóc (3 → 9) → ghi "thiếu số 4–8" + báo ngay chủ', async () => {
    const s = await posSession()
    const send = sender(s.accessToken)
    for (const n of [1, 2, 3]) {
      const x = (await send(offlineItem(s.device.code, n, '11000', '11000'))).body[0]
      expect(x.status).toBe('ACCEPTED')
      expect(codes(x)).not.toContain('SEQ_GAP')
    }
    const r = (await send(offlineItem(s.device.code, 9, '11000', '11000'))).body[0]
    expect(r.status).toBe('ACCEPTED')
    expect(codes(r)).toContain('SEQ_GAP')
    expect(r.warnings.find((w: any) => w.code === 'SEQ_GAP').message).toContain('4–8')
    const n = await q(
      `SELECT 1 FROM notifications WHERE template = 'offline.risky' AND user_id = $1 AND data->>'code' = $2`,
      [T.ids.admin, r.code],
    )
    expect(n.length).toBe(1)
  })

  it('[6] thu ngân không bán nợ (quyền mới "Bán nợ"); quản lý được', async () => {
    const c = await cmd(cashier, '/api/v1/partners/customers', { name: 'Anh Ba', phone: '0909000111' })
    expect(c.status, JSON.stringify(c.body)).toBe(201)
    const r = await cmd(cashier, '/api/v1/sales/invoices', {
      customerId: c.body.id,
      lines: [{ productId, qty: '3' }],
      payments: [],
    })
    expect(r.status, JSON.stringify(r.body)).toBe(403)
    const manager = await T.token('quanly')
    const m = await cmd(manager, '/api/v1/sales/invoices', {
      customerId: c.body.id,
      lines: [{ productId, qty: '3' }],
      payments: [],
    })
    expect(m.status, JSON.stringify(m.body)).toBe(201)
  })

  it('[7] hủy chứng từ: mặc định chỉ Chủ cửa hàng; được cấp quyền thì hủy được nhưng báo ngay chủ + người hủy', async () => {
    const sell = async () => {
      const r = await cmd(cashier, '/api/v1/sales/invoices', {
        lines: [{ productId, qty: '3' }],
        payments: [{ method: 'CASH', amount: '33000' }],
      })
      expect(r.status, JSON.stringify(r.body)).toBe(201)
      return r.body
    }
    const inv = await sell()
    const no = await cmd(cashier, `/api/v1/sales/invoices/${inv.docId}/cancel`, { reason: 'khách đổi ý' })
    expect(no.status, JSON.stringify(no.body)).toBe(403)
    // Quản lý (vai trò mẫu) cũng không còn quyền hủy.
    const manager = await T.token('quanly')
    const mgr = await cmd(manager, `/api/v1/sales/invoices/${inv.docId}/cancel`, { reason: 'thử' })
    expect(mgr.status, JSON.stringify(mgr.body)).toBe(403)
    // Chủ cấp "hủy của mình trong ca" → thu ngân hủy được, có cảnh báo cho chủ + chính thu ngân.
    await grant(T.ids.cashier, 'platform.doc_cancel.own_shift')
    cashier = await T.token('thungan')
    const ok = await cmd(cashier, `/api/v1/sales/invoices/${inv.docId}/cancel`, { reason: 'khách đổi ý' })
    expect(ok.status, JSON.stringify(ok.body)).toBe(200)
    const n = await q(
      `SELECT user_id, data FROM notifications WHERE template = 'doc.cancelled' AND data->>'docId' = $1`,
      [inv.docId],
    )
    expect(n.map((x) => x.user_id).sort()).toEqual([T.ids.admin, T.ids.cashier].sort())
    expect(n[0].data).toMatchObject({ code: inv.code, reason: 'khách đổi ý', action: 'CANCEL' })
    // "Đánh dấu đã đọc tất cả" không xóa cảnh báo hủy; bấm "Đã xem" từng cái mới hết.
    await T.api('POST', '/api/v1/platform/notifications/read-all', { token: admin })
    const unread = () =>
      T.api('GET', '/api/v1/platform/notifications?unread=true&template=doc.cancelled', { token: admin })
    const left = await unread()
    expect(left.body.items.length).toBe(1)
    await T.api('POST', `/api/v1/platform/notifications/${left.body.items[0].id}/read`, { token: admin })
    expect((await unread()).body.items.length).toBe(0)
    // Chủ bấm "Đã xem" → hết luôn cho người hủy (cùng sự kiện).
    const mine = await q(
      `SELECT read_at FROM notifications WHERE template = 'doc.cancelled' AND user_id = $1 AND data->>'docId' = $2`,
      [T.ids.cashier, inv.docId],
    )
    expect(mine[0].read_at).not.toBeNull()
    // Chủ cửa hàng hủy → không báo.
    const inv2 = await sell()
    const own = await cmd(admin, `/api/v1/sales/invoices/${inv2.docId}/cancel`, { reason: 'chủ hủy' })
    expect(own.status, JSON.stringify(own.body)).toBe(200)
    const n2 = await q(
      `SELECT 1 FROM notifications WHERE template = 'doc.cancelled' AND data->>'docId' = $1`,
      [inv2.docId],
    )
    expect(n2.length).toBe(0)
  })

  it('[8] trả hàng, xuất hủy, kiểm kho: báo Chủ cửa hàng; nhân viên không tự tắt; xuất hủy / cân bằng kho cần người duyệt', async () => {
    const alerts = (docId: string) =>
      q(
        `SELECT id, user_id, read_at, data FROM notifications WHERE template = 'doc.alert' AND data->>'docId' = $1`,
        [docId],
      )
    // Trả hàng theo hóa đơn (thu ngân) → hoàn đúng giá đã mua dù gửi giá khác; báo chủ + thu ngân.
    cashier = await T.token('thungan')
    const inv = await cmd(cashier, '/api/v1/sales/invoices', {
      lines: [{ productId, qty: '4' }],
      payments: [{ method: 'CASH', amount: '44000' }],
    })
    expect(inv.status, JSON.stringify(inv.body)).toBe(201)
    const rl = (
      await T.api('GET', `/api/v1/sales/invoices/${inv.body.docId}/returnable`, {
        token: cashier,
        branch: T.ids.b1,
      })
    ).body.lines
    const th = await cmd(cashier, '/api/v1/sales/returns', {
      invoiceId: inv.body.docId,
      lines: [{ invoiceLineId: rl[0].invoiceLineId, qty: '1', unitPrice: '999000' }],
    })
    expect(th.status, JSON.stringify(th.body)).toBe(201)
    const refund = await q(`SELECT refund_amount::text AS r FROM sales_returns WHERE id = $1`, [
      th.body.docId,
    ])
    expect(refund[0].r).toBe('11000.00')
    const a1 = await alerts(th.body.docId)
    expect(a1.map((x) => x.user_id).sort()).toEqual([T.ids.admin, T.ids.cashier].sort())
    expect(a1[0].data).toMatchObject({ kind: 'RETURN', code: th.body.code })
    // Thu ngân không tự tắt được; "đọc tất cả" cũng không; chủ bấm Đã xem → hết cho cả hai.
    const own = a1.find((x) => x.user_id === T.ids.cashier)!
    const self = await T.api('POST', `/api/v1/platform/notifications/${own.id}/read`, { token: cashier })
    expect(self.status).toBe(403)
    await T.api('POST', '/api/v1/platform/notifications/read-all', { token: cashier })
    expect((await alerts(th.body.docId)).every((x) => x.read_at === null)).toBe(true)
    const list = await T.api(
      'GET',
      '/api/v1/platform/notifications?unread=true&template=doc.cancelled,doc.alert',
      {
        token: admin,
      },
    )
    const mineId = list.body.items.find((x: any) => x.data.docId === th.body.docId).id
    const seen = await T.api('POST', `/api/v1/platform/notifications/${mineId}/read`, { token: admin })
    expect(seen.status).toBe(204)
    expect((await alerts(th.body.docId)).every((x) => x.read_at !== null)).toBe(true)

    // Xuất hủy: nhân viên kho chỉ lưu tạm; hoàn thành cần quyền duyệt. Quản lý duyệt → báo chủ + quản lý + người lập.
    const reasons = (await T.api('GET', '/api/v1/inventory/disposal-reasons', A)).body
    const reasonId = (reasons.items ?? reasons)[0].id
    const body = { warehouseId: w1, categoryId: reasonId, lines: [{ productId, qty: '7' }] }
    const direct = await cmd(kho, '/api/v1/inventory/disposals', { ...body, action: 'complete' })
    expect(direct.status, JSON.stringify(direct.body)).toBe(403)
    const draft = await cmd(kho, '/api/v1/inventory/disposals', { ...body, action: 'draft' })
    expect(draft.status, JSON.stringify(draft.body)).toBe(201)
    const selfDone = await cmd(kho, `/api/v1/inventory/disposals/${draft.body.docId}/complete`, {})
    expect(selfDone.status, JSON.stringify(selfDone.body)).toBe(403)
    const manager = await T.token('quanly')
    const done = await cmd(manager, `/api/v1/inventory/disposals/${draft.body.docId}/complete`, {})
    expect(done.status, JSON.stringify(done.body)).toBeLessThan(300)
    const a2 = await alerts(draft.body.docId)
    expect(a2.length).toBe(3)
    expect(a2[0].data).toMatchObject({ kind: 'DISPOSAL' })
    // Chủ tự xuất hủy → không báo.
    const ownerXh = await cmd(admin, '/api/v1/inventory/disposals', { ...body, action: 'complete' })
    expect(ownerXh.status, JSON.stringify(ownerXh.body)).toBe(201)
    expect((await alerts(ownerXh.body.docId)).length).toBe(0)

    // Kiểm kho: nhân viên kho không cân bằng được (vai trò mẫu bỏ quyền hoàn thành); quản lý cân bằng → báo chủ.
    const kk = { warehouseId: w1, lines: [{ productId, actualQty: '1' }] }
    const khoKk = await cmd(kho, '/api/v1/inventory/stocktakes', { ...kk, action: 'complete' })
    expect(khoKk.status, JSON.stringify(khoKk.body)).toBe(403)
    const mgrKk = await cmd(manager, '/api/v1/inventory/stocktakes', { ...kk, action: 'complete' })
    expect(mgrKk.status, JSON.stringify(mgrKk.body)).toBe(201)
    const a3 = await alerts(mgrKk.body.docId)
    expect(a3.map((x) => x.user_id).sort()).toEqual([T.ids.admin, T.ids.manager].sort())
    expect(a3[0].data.summary).toContain('lệch giảm')
  })
  it('[9] CR-062: hóa đơn offline gắn mã khuyến mại cho phần giảm giá tay → "cần xem" + báo ngay chủ', async () => {
    const promo = await T.api('POST', '/api/v1/promotions', {
      ...A,
      body: {
        name: `KM RS ${randomUUID().slice(0, 6)}`,
        kind: 'PRODUCT_DISCOUNT',
        branchIds: null,
        rules: { items: [{ productId, discountRatio: '10' }] },
      },
    })
    expect(promo.status, JSON.stringify(promo.body)).toBe(201)
    const s = await posSession()
    const send = sender(s.accessToken)
    const withPromo = (seq: number, ratio: string) => {
      const it = offlineItem(s.device.code, seq, '11000', '11000')
      const line = { ...it.invoice.lines[0]!, lineDiscountRatio: ratio, promotionId: promo.body.id }
      const r = computeInvoice({
        lines: [{ qty: '10', unitPrice: '11000', lineDiscountRatio: ratio, vatRate: '0' }],
        taxMode: 'NONE',
        cashRounding: 'NONE',
      })
      return {
        ...it,
        invoice: {
          ...it.invoice,
          lines: [line],
          payments: [{ method: 'CASH', amount: r.payable.toString() }],
          computed: {
            payable: r.payable.toString(),
            total: r.total.toString(),
            preTaxTotal: r.preTaxTotal.toString(),
            vatTotal: r.vatTotal.toString(),
          },
        },
      }
    }
    // Đúng mức chương trình (10%) → không bị gắn cờ.
    const fair = (await send(withPromo(1, '10'))).body[0]
    expect(fair.status, JSON.stringify(fair)).toBe('ACCEPTED')
    expect(codes(fair)).not.toContain('PROMOTION_NOT_MATCHED')
    expect(codes(fair)).not.toContain('DISCOUNT_OVER_LIMIT')
    // Gắn mã khuyến mại nhưng giảm 50% → báo ngay.
    const forged = (await send(withPromo(2, '50'))).body[0]
    expect(forged.status, JSON.stringify(forged)).toBe('ACCEPTED')
    expect(codes(forged)).toContain('PROMOTION_NOT_MATCHED')
    const n = await q(
      `SELECT 1 FROM notifications WHERE template = 'offline.risky' AND user_id = $1 AND data->>'code' = $2`,
      [T.ids.admin, forged.code],
    )
    expect(n.length).toBe(1)
    await T.api('DELETE', `/api/v1/promotions/${promo.body.id}`, A)
    await q(`UPDATE promotions SET status = 'INACTIVE' WHERE id = $1`, [promo.body.id]).catch(() => undefined)
  })

  it('[10] CR-062: giảm giá chốt trên phiếu đặt chỉ giữ theo phần giao — giao lẻ 1 cái không được giảm cả mức của phiếu', async () => {
    const p = (
      await T.api('POST', '/api/v1/catalog/products', {
        ...A,
        body: { name: 'Hàng đặt RS', categoryId: catId, unitName: 'Cái', basePrice: '10000' },
      })
    ).body.id
    const pn = await cmd(admin, '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w1,
      lines: [{ productId: p, qty: '20', unitPrice: '5000' }],
    })
    expect(pn.status, JSON.stringify(pn.body)).toBe(201)
    // Chủ lập phiếu đặt 10 cái, giảm dòng 30% (30.000đ cho cả 10 cái).
    const order = await cmd(admin, '/api/v1/sales/orders', {
      lines: [{ productId: p, qty: '10', lineDiscountRatio: '30' }],
    })
    expect(order.status, JSON.stringify(order.body)).toBe(201)
    // Thu ngân (không có quyền giảm giá quá 10%) giao 1 cái, giảm 10.000đ (100%) "theo phiếu đặt" → chặn.
    const all = await cmd(cashier, '/api/v1/sales/invoices', {
      orderId: order.body.docId,
      lines: [{ productId: p, qty: '1', lineDiscount: '10000' }],
      payments: [{ method: 'CASH', amount: '0' }],
    })
    expect(all.status, JSON.stringify(all.body)).toBe(403)
    // Giao 1 cái giảm đúng phần của nó (3.000đ) → được.
    const fair = await cmd(cashier, '/api/v1/sales/invoices', {
      orderId: order.body.docId,
      lines: [{ productId: p, qty: '1', lineDiscount: '3000' }],
      payments: [{ method: 'CASH', amount: '7000' }],
    })
    expect(fair.status, JSON.stringify(fair.body)).toBe(201)
  })
})
