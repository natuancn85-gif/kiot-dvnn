/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S20 — thử sự cố (không viết tính năng mới):
 *  1. thân lệnh lớn (phiếu 2.000 dòng) — trước S20 máy chủ từ chối thân > 100 KB và báo "Lỗi hệ thống";
 *  2. máy chủ sập giữa lúc thanh toán (giao dịch đang mở) → bật lại → máy bán gửi lại cùng khóa → đúng 1 hóa đơn;
 *  3. mạng chập chờn: máy bán bỏ chờ rồi gửi lại, gửi trùng song song; lô hóa đơn offline gửi trùng song song;
 *  4. 2 người cùng thao tác 1 chứng từ: sửa / hủy hóa đơn, hoàn thành phiếu nhập tạm, cùng đếm 1 phiếu kiểm kho, cùng lưu phiếu tạm.
 * Bất biến sau mỗi kịch bản.
 */
import type { INestApplication } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { StockQuery } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let pos: string // thu ngân trên máy bán (có ca)
let dev: { id: string; code: string }
let wh: string
let sup: string
let catId: string
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const M = (): Call => ({ token: manager, branch: T.ids.b1 })
const P = (): Call => ({ token: pos, branch: T.ids.b1 })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const INV = '/api/v1/sales/invoices'
const PN = '/api/v1/purchasing/purchase-receipts'
const KK = '/api/v1/inventory/stocktakes'

/** Gọi API ở địa chỉ bất kỳ (app thứ hai sau khi "khởi động lại"). */
const apiAt = async (base: string, method: string, path: string, c: Call & { key?: string } = {}) => {
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (c.token) h.authorization = `Bearer ${c.token}`
  if (c.branch) h['x-branch-id'] = c.branch
  if (c.key) h['idempotency-key'] = c.key
  const r = await fetch(base + path, {
    method,
    headers: h,
    body: c.body === undefined ? undefined : JSON.stringify(c.body),
  })
  const text = await r.text()
  return { status: r.status, body: text ? JSON.parse(text) : null }
}
let base: string
const cmd = (method: string, path: string, body: unknown, c: Call = A(), key = randomUUID()) =>
  apiAt(base, method, path, { ...c, body, key })

let pSeq = 0
const product = async (name: string, price: string) =>
  ok(
    await apiAt(base, 'POST', '/api/v1/catalog/products', {
      ...A(),
      body: {
        name,
        categoryId: catId,
        unitName: 'Cái',
        basePrice: price,
        barcode: `5520${String(++pSeq).padStart(8, '0')}`,
      },
    }),
  ).id as string
const receive = async (productId: string, qty: string, unitPrice: string) =>
  ok(
    await cmd('POST', PN, {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: [{ productId, qty, unitPrice }],
    }),
  )
const onHand = async (productId: string) =>
  (await StockQuery.onHand(T.t.pool, { warehouseId: wh, productIds: [productId] }))[0]?.onHand.toString() ??
  '0'
const sale = (productId: string, qty: string, amount: string) => ({
  warehouseId: wh,
  lines: [{ productId, qty }],
  payments: [{ method: 'CASH', amount }],
})
const invoicesOf = (key: string) => q(`SELECT id, code, status FROM invoices WHERE client_uuid = $1`, [key])

let app2: INestApplication | null = null

beforeAll(async () => {
  T = await bootApp()
  base = T.base
  admin = await T.token('admin')
  manager = await T.token('quanly')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm S20' } })).id
  wh = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  sup = ok(await T.api('POST', '/api/v1/partners/suppliers', { ...A(), body: { name: 'NCC S20' } })).id
  dev = ok(await T.api('POST', '/api/v1/platform/devices', { ...A(), body: { name: 'S20 máy 1' } }))
  pos = ok(await T.login('thungan', undefined, { deviceCode: dev.code }), 200).accessToken
  ok(await cmd('POST', '/api/v1/sales/shifts/open', { openingCash: '0' }, P()))
}, 180_000)
afterAll(async () => {
  // App đầu có thể đã bị "tắt" trong kịch bản khởi động lại → đóng từng cái, rồi xóa CSDL.
  if (app2) await app2.close()
  else await T.app.close()
  await T.t.drop()
})

describe('S20 — thân lệnh lớn', () => {
  it('lô 20 hóa đơn offline × 60 dòng (> 100 KB) được nhận (trước S20: "Lỗi hệ thống" → máy bán kẹt hàng đợi); phiếu nhập 1.000 dòng; JSON hỏng → 400; quá 10 MB → 413', async () => {
    const ids: string[] = []
    for (let i = 0; i < 1000; i += 100)
      ids.push(
        ...(await Promise.all(Array.from({ length: 100 }, (_, k) => product(`Hàng lớn ${i + k}`, '10000')))),
      )
    const pn = {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup,
      lines: ids.map((productId) => ({ productId, qty: '100', unitPrice: '6000' })),
    }
    const r = ok(await cmd('POST', PN, pn))
    expect(r.code).toMatch(/^PN/)
    expect(await onHand(ids[999]!)).toBe('100')
    // Quá 1.000 dòng / phiếu → lỗi rõ ràng (giới hạn của hợp đồng API, không phải lỗi hệ thống).
    const over = await cmd('POST', PN, {
      ...pn,
      lines: [...pn.lines, { productId: ids[0], qty: '1', unitPrice: '1' }],
    })
    expect(over.status).toBe(400)
    expect(over.body.code).toBe('VALIDATION_FAILED')

    // Máy bán mất mạng cả buổi: lô 20 hóa đơn, mỗi hóa đơn 60 món.
    const d2 = ok(
      await T.api('POST', '/api/v1/platform/devices', { ...A(), body: { name: 'S20 máy lô lớn' } }),
    )
    const t2 = ok(await T.login('thungan', undefined, { deviceCode: d2.code }), 200).accessToken
    const lines = ids
      .slice(0, 60)
      .map((productId) => ({ productId, qty: '1', unitPrice: '10000', basePrice: '10000', vatRate: '0' }))
    const c = computeInvoice({
      lines: lines.map(() => ({ qty: '1', unitPrice: '10000', vatRate: '0' })),
      taxMode: 'NONE',
      cashRounding: 'NONE',
    })
    const items = Array.from({ length: 20 }, (_, i) => {
      const soldAt = new Date(Date.now() - (30 - i) * 60_000)
      return {
        clientUuid: randomUUID(),
        deviceSeq: i + 1,
        code: `HDO-${d2.code}-${String(i + 1).padStart(6, '0')}`,
        deviceSoldAt: soldAt.toISOString(),
        clockOffsetMs: 0,
        clockSampledAt: new Date(soldAt.getTime() - 60_000).toISOString(),
        monotonicElapsedMs: 60_000,
        catalogTxid: '1',
        cashierId: T.ids.cashier,
        invoice: {
          customerId: null,
          lines,
          payments: [{ method: 'CASH', amount: c.payable.toString() }],
          taxMode: 'NONE',
          cashRounding: 'NONE',
          computed: {
            payable: c.payable.toString(),
            total: c.total.toString(),
            preTaxTotal: c.preTaxTotal.toString(),
            vatTotal: c.vatTotal.toString(),
          },
        },
      }
    })
    expect(JSON.stringify({ items }).length).toBeGreaterThan(100 * 1024)
    const res = ok(
      await apiAt(base, 'POST', '/api/v1/sync/offline-invoices', {
        token: t2,
        branch: T.ids.b1,
        body: { items },
      }),
      200,
    ) as any[]
    expect(res.map((x) => x.status)).toEqual(items.map(() => 'ACCEPTED'))
    expect(await onHand(ids[0]!)).toBe('80')

    const bad = await fetch(base + PN, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin}`,
        'x-branch-id': T.ids.b1,
      },
      body: '{"action": "complete", ',
    })
    expect(bad.status).toBe(400)
    expect((await bad.json()).code).toBe('VALIDATION_FAILED')

    const huge = await fetch(base + PN, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin}`,
        'x-branch-id': T.ids.b1,
      },
      body: JSON.stringify({ note: 'x'.repeat(11 * 1024 * 1024) }),
    })
    expect(huge.status).toBe(413)
    expect(await huge.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: expect.stringContaining('quá lớn'),
    })
    await check()
  }, 240_000)
})

describe('S20 — mạng chập chờn', () => {
  it('máy bán bỏ chờ rồi gửi lại cùng khóa, cộng 5 lệnh trùng song song → đúng 1 hóa đơn, mọi phản hồi cùng mã', async () => {
    const p = await product('Mì gói S20', '5000')
    await receive(p, '50', '3000')
    const key = randomUUID()
    const body = sale(p, '2', '10000')
    // Lần 1: máy bán bỏ chờ sau 1 ms (mạng đứt) — máy chủ vẫn có thể đã ghi.
    await fetch(base + INV, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${pos}`,
        'x-branch-id': T.ids.b1,
        'idempotency-key': key,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(1),
    }).catch(() => null)
    const rs = await Promise.all(Array.from({ length: 5 }, () => cmd('POST', INV, body, P(), key)))
    const again = await cmd('POST', INV, body, P(), key)
    for (const r of [...rs, again]) expect(r.status, JSON.stringify(r.body)).toBe(201)
    expect(new Set([...rs, again].map((r) => r.body.docId)).size).toBe(1)
    expect(await invoicesOf(key)).toHaveLength(1)
    expect(await onHand(p)).toBe('48')
    await check()
  })

  it('lô hóa đơn offline gửi 3 lần song song (mạng chập chờn) → mỗi hóa đơn vào đúng 1 lần, đúng thứ tự máy', async () => {
    const p = await product('Bánh S20', '7000')
    await receive(p, '20', '4000')
    const items = [1, 2, 3, 4].map((n) => {
      const r = computeInvoice({
        lines: [{ qty: '1', unitPrice: '7000', vatRate: '0' }],
        taxMode: 'NONE',
        cashRounding: 'NONE',
      })
      const soldAt = new Date(Date.now() - (10 - n) * 60_000)
      return {
        clientUuid: randomUUID(),
        deviceSeq: n,
        code: `HDO-${dev.code}-${String(n).padStart(6, '0')}`,
        deviceSoldAt: soldAt.toISOString(),
        clockOffsetMs: 0,
        clockSampledAt: new Date(soldAt.getTime() - 60_000).toISOString(),
        monotonicElapsedMs: 60_000,
        catalogTxid: '1',
        cashierId: T.ids.cashier,
        invoice: {
          customerId: null,
          lines: [{ productId: p, qty: '1', unitPrice: '7000', basePrice: '7000', vatRate: '0' }],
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
    })
    const send = () => apiAt(base, 'POST', '/api/v1/sync/offline-invoices', { ...P(), body: { items } })
    const rs = await Promise.all([send(), send(), send()])
    // Lệnh trùng đang xử lý có thể nhận "đang xử lý" (máy bán gửi lại sau) — gửi lại lần cuối thì phải đủ.
    for (const r of rs) expect([200, 409]).toContain(r.status)
    const last = ok(await send(), 200) as any[]
    expect(last).toHaveLength(4)
    for (const x of last) expect(x.status).not.toBe('ERROR')
    const rows = await q(
      `SELECT code FROM invoices WHERE device_id = $1 AND code LIKE 'HDO-%' ORDER BY device_seq`,
      [dev.id],
    )
    expect(rows.map((x) => x.code)).toEqual(items.map((x) => x.code))
    expect(await onHand(p)).toBe('16')
    await check()
  })
})

describe('S20 — 2 người cùng thao tác 1 chứng từ', () => {
  it('2 người cùng sửa 1 hóa đơn → đúng 1 bản .01, người kia nhận lỗi rõ ràng; cùng hủy → hủy 1 lần', async () => {
    const p = await product('Dầu ăn S20', '40000')
    await receive(p, '20', '30000')
    const inv = ok(await cmd('POST', INV, sale(p, '2', '80000')))
    const [e1, e2] = await Promise.all([
      cmd('POST', `${INV}/${inv.docId}/replace`, sale(p, '3', '120000'), A()),
      cmd('POST', `${INV}/${inv.docId}/replace`, sale(p, '4', '160000'), M()),
    ])
    const okOnes = [e1, e2].filter((r) => r.status === 200)
    const bad = [e1, e2].filter((r) => r.status !== 200)
    expect(okOnes, JSON.stringify([e1.body, e2.body])).toHaveLength(1)
    expect(bad[0]!.status).toBeGreaterThanOrEqual(400)
    expect(bad[0]!.status).toBeLessThan(500)
    expect(bad[0]!.body.message).toBeTruthy()
    expect(okOnes[0]!.body.code).toBe(`${inv.code}.01`)
    const sold = okOnes[0] === e1 ? '3' : '4'
    expect(await onHand(p)).toBe(String(20 - Number.parseInt(sold, 10)))

    const [c1, c2] = await Promise.all([
      cmd('POST', `${INV}/${okOnes[0]!.body.docId}/cancel`, { reason: 'người 1' }, A()),
      cmd('POST', `${INV}/${okOnes[0]!.body.docId}/cancel`, { reason: 'người 2' }, M()),
    ])
    expect([c1.status, c2.status].filter((s) => s === 200)).toHaveLength(1)
    expect(Math.max(c1.status, c2.status)).toBeLessThan(500)
    expect(await onHand(p)).toBe('20')
    await check()
  })

  it('2 người cùng hoàn thành 1 phiếu nhập tạm → nhập 1 lần', async () => {
    const p = await product('Đường S20', '20000')
    const d = ok(
      await cmd('POST', PN, {
        action: 'draft',
        warehouseId: wh,
        supplierId: sup,
        lines: [{ productId: p, qty: '10', unitPrice: '15000' }],
      }),
    )
    const rs = await Promise.all([
      cmd('POST', `${PN}/${d.docId}/complete`, {}, A()),
      cmd('POST', `${PN}/${d.docId}/complete`, {}, M()),
    ])
    expect(rs.filter((r) => r.status === 200 || r.status === 201)).toHaveLength(1)
    expect(Math.max(...rs.map((r) => r.status))).toBeLessThan(500)
    expect(await onHand(p)).toBe('10')
    await check()
  })

  it('2 người cùng đếm (cộng thêm) 1 phiếu kiểm kho, 10 lượt mỗi người → không mất số đếm nào', async () => {
    const p = await product('Sữa S20', '30000')
    await receive(p, '100', '20000')
    const d = ok(await cmd('POST', KK, { action: 'draft', warehouseId: wh, lines: [{ productId: p }] }))
    const countBy = (c: Call) =>
      apiAt(base, 'PUT', `${KK}/${d.docId}/lines`, {
        ...c,
        body: [{ productId: p, actualQty: '1', mode: 'ADD' }],
      })
    for (let i = 0; i < 10; i++) {
      const rs = await Promise.all([countBy(A()), countBy(M())])
      for (const r of rs) expect(r.status, JSON.stringify(r.body)).toBe(200)
    }
    const x = ok(await apiAt(base, 'GET', `${KK}/${d.docId}`, A()), 200)
    expect(x.lines.find((l: any) => l.productId === p).actualQty).toBe('20')
    ok(await cmd('POST', `${KK}/${d.docId}/complete`, {}), 200)
    expect(await onHand(p)).toBe('20')
    await check()
  })

  it('2 người cùng lưu 1 phiếu nhập tạm → người lưu sau ghi đè (không lỗi, không ghi sổ) — ghi nhận cho đề xuất S20', async () => {
    const p = await product('Muối S20', '5000')
    const d = ok(
      await cmd('POST', PN, {
        action: 'draft',
        warehouseId: wh,
        supplierId: sup,
        lines: [{ productId: p, qty: '1', unitPrice: '3000' }],
      }),
    )
    const put = (qty: string, c: Call) =>
      apiAt(base, 'PUT', `${PN}/${d.docId}`, {
        ...c,
        key: randomUUID(),
        body: { warehouseId: wh, supplierId: sup, lines: [{ productId: p, qty, unitPrice: '3000' }] },
      })
    ok(await put('5', A()), 200)
    ok(await put('7', M()), 200)
    const x = ok(await apiAt(base, 'GET', `${PN}/${d.docId}`, A()), 200)
    expect(x.lines[0].qty).toBe('7')
    expect(await onHand(p)).toBe('0')
    await check()
  })
})

describe('S20 — máy chủ sập giữa lúc thanh toán', () => {
  it('giao dịch đang mở thì mất kết nối CSDL + tắt app → bật app mới → gửi lại cùng khóa → đúng 1 hóa đơn, tồn trừ 1 lần', async () => {
    const p = await product('Nước suối S20', '6000')
    await receive(p, '30', '4000')
    const key = randomUUID()
    const body = sale(p, '3', '18000')
    // Giữ khóa dòng tồn kho → lệnh thanh toán dừng giữa giao dịch (đã chèn khóa chống trùng, chưa commit).
    const holder = await T.t.pool.connect()
    await holder.query('BEGIN')
    await holder.query(
      `SELECT 1 FROM stock_balances WHERE warehouse_id = $1 AND product_id = $2 FOR UPDATE`,
      [wh, p],
    )
    const first = cmd('POST', INV, body, P(), key)
    let pid: number | undefined
    for (let i = 0; i < 100 && !pid; i++) {
      const w = await q(
        `SELECT pid FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE '%stock_balances%' AND pid <> pg_backend_pid()`,
      )
      pid = w[0]?.pid
      if (!pid) await new Promise((r) => setTimeout(r, 20))
    }
    expect(pid).toBeTruthy()
    // "Sập": kết nối CSDL của tiến trình API bị cắt giữa giao dịch, rồi tắt app.
    await q(`SELECT pg_terminate_backend($1)`, [pid])
    const r1 = await first
    expect(r1.status).toBeGreaterThanOrEqual(500)
    await T.app.close()
    await holder.query('ROLLBACK')
    holder.release()
    expect(await invoicesOf(key)).toHaveLength(0)
    expect(
      (await q(`SELECT count(*)::int AS n FROM processed_client_events WHERE client_uuid = $1`, [key]))[0].n,
    ).toBe(0)

    // Bật lại (app mới, cùng CSDL) — máy bán gửi lại đúng lệnh cũ.
    const { createApp } = await import('../src/bootstrap')
    app2 = (await createApp()).app
    await app2.listen(0)
    base = (await app2.getUrl()).replace('[::1]', 'localhost')
    const r2 = await cmd('POST', INV, body, P(), key)
    expect(r2.status, JSON.stringify(r2.body)).toBe(201)
    const r3 = await cmd('POST', INV, body, P(), key)
    expect(r3.body.docId).toBe(r2.body.docId)
    expect(await invoicesOf(key)).toHaveLength(1)
    expect(await onHand(p)).toBe('27')
    await check()
  }, 60_000)
})
