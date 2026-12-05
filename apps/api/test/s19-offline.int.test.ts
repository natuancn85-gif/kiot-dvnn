/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * S19 — bán offline: máy chủ nhận hóa đơn offline (chống trùng, giờ bán, giữ nguyên tiền, cần xem / lỗi, khách tạm),
 * cảnh báo bán âm kho (Mới → Đã bù tồn → Đã xử lý), hóa đơn đến muộn → tính lại giá vốn.
 */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { OutboxDispatcher } from '@kiot/posting-engine'
import { assertInvariants } from '@kiot/test-kit'
import { CustomersService } from '../src/modules/partners'
import { EventBus } from '../src/modules/platform'
import { bootApp, type Call, type TestApp } from './helpers'

let T: TestApp
let admin: string
let manager: string
let pos: string
let dev: { id: string; code: string }
let w11: string
let catId: string
let seq = 0
const A = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const P = (): Call => ({ token: pos, branch: T.ids.b1 })
const M = (): Call => ({ token: manager, branch: T.ids.b1 })
const cmd = (method: string, path: string, body: unknown, c: Call = A(), key = randomUUID()) =>
  T.api(method, path, { ...c, body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)
const check = () => assertInvariants(T.t.pool)
const ok = (r: { status: number; body: any }, status = 201) => {
  expect(r.status, JSON.stringify(r.body)).toBe(status)
  return r.body
}
const OI = '/api/v1/sync/offline-invoices'
const NA = '/api/v1/inventory/negative-alerts'
const ISS = '/api/v1/sync/offline-issues'

let pSeq = 0
const product = async (price = '50000') =>
  ok(
    await T.api('POST', '/api/v1/catalog/products', {
      ...A(),
      body: { name: `Hàng S19 ${++pSeq}`, categoryId: catId, unitName: 'Cái', basePrice: price },
    }),
  ).id as string
const receive = async (productId: string, qty: string, unitPrice: string) =>
  ok(
    await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
      action: 'complete',
      warehouseId: w11,
      lines: [{ productId, qty, unitPrice }],
    }),
  )
const onHand = async (productId: string) =>
  (
    await q(`SELECT on_hand::text FROM stock_balances WHERE product_id = $1 AND warehouse_id = $2`, [
      productId,
      w11,
    ])
  )[0]?.on_hand as string
/** Gửi sự kiện outbox đang chờ tới bên nhận (thay worker BullMQ trong test). */
const pump = async () => {
  const bus = T.app.get(EventBus)
  const d = new OutboxDispatcher({
    pool: T.t.pool,
    sink: {
      send: (m) => bus.dispatch({ eventId: m.id, type: m.type, payload: m.payload, dedupeKey: m.dedupeKey }),
    },
  })
  while ((await d.runOnce()).sent > 0);
}

interface Line {
  productId: string
  qty: string
  price: string
  basePrice?: string
}
/** Hóa đơn offline như máy bán gửi: tiền tính bằng CÙNG hàm computeInvoice. */
const item = (
  lines: Line[],
  o: {
    pay?: string
    customerId?: string | null
    tempCustomer?: { clientUuid: string; name: string; phone?: string }
    soldAt?: Date
    offsetMs?: number | null
    sampledAt?: Date | null
    monoMs?: number | null
    seq?: number
    clientUuid?: string
  } = {},
) => {
  const r = computeInvoice({
    lines: lines.map((l) => ({ qty: l.qty, unitPrice: l.price, vatRate: '0' })),
    taxMode: 'NONE',
    cashRounding: 'NONE',
  })
  const n = o.seq ?? ++seq
  const soldAt = o.soldAt ?? new Date()
  return {
    clientUuid: o.clientUuid ?? randomUUID(),
    deviceSeq: n,
    code: `HDO-${dev.code}-${String(n).padStart(6, '0')}`,
    deviceSoldAt: soldAt.toISOString(),
    clockOffsetMs: o.offsetMs === undefined ? 0 : o.offsetMs,
    clockSampledAt:
      o.sampledAt === undefined
        ? new Date(soldAt.getTime() - 60_000).toISOString()
        : (o.sampledAt?.toISOString() ?? null),
    monotonicElapsedMs: o.monoMs === undefined ? 60_000 : o.monoMs,
    catalogTxid: '1',
    ...(o.tempCustomer ? { tempCustomer: o.tempCustomer } : {}),
    invoice: {
      customerId: o.customerId ?? null,
      lines: lines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        unitPrice: l.price,
        basePrice: l.basePrice ?? l.price,
        vatRate: '0',
      })),
      payments: [{ method: 'CASH', amount: o.pay ?? r.payable.toString() }],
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
/** Máy bán mới (số thứ tự riêng) — kịch bản giờ bán không lẫn với hóa đơn của máy khác. */
const newDevice = async (name: string) => {
  dev = ok(await T.api('POST', '/api/v1/platform/devices', { ...A(), body: { name } }))
  // Rà bảo mật 04/12/2026: giờ bán trước lúc máy được đăng ký → nghi sai giờ. Kịch bản ở đây bán "từ hôm trước" → máy có từ trước.
  await q(`UPDATE devices SET created_at = now() - interval '6 days' WHERE id = $1`, [dev.id])
  pos = ok(await T.login('thungan', undefined, { deviceCode: dev.code }), 200).accessToken
  seq = 0
}
const send = async (...items: unknown[]) =>
  ok(await T.api('POST', OI, { ...P(), body: { items } }), 200) as any[]

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  manager = await T.token('quanly')
  catId = ok(await T.api('POST', '/api/v1/catalog/categories', { ...A(), body: { name: 'Nhóm S19' } })).id
  w11 = (await q(`SELECT id FROM warehouses WHERE is_default AND branch_id = $1`, [T.ids.b1]))[0].id
  await newDevice('Quầy offline')
}, 180_000)
afterAll(async () => T?.close())

describe('S19 — nhận hóa đơn offline', () => {
  it('nghiệm thu 00 §11: tồn 2, máy offline bán 3 → nhận, tồn −1, cảnh báo Mới → nhập 5 → Đã bù tồn → xác nhận → Đã xử lý', async () => {
    const p = await product()
    await receive(p, '2', '20000')
    const [r] = await send(item([{ productId: p, qty: '3', price: '50000' }]))
    expect(r.status).toBe('ACCEPTED')
    expect(r.code).toMatch(new RegExp(`^HDO-${dev.code}-`))
    expect(r.warnings.map((w: any) => w.code)).toContain('NEGATIVE_STOCK')
    expect(await onHand(p)).toBe('-1.0000')
    const inv = (
      await q(`SELECT doc_type, total::text, synced_at, device_seq FROM invoices WHERE id = $1`, [
        r.invoiceId,
      ])
    )[0]
    expect(inv).toMatchObject({ doc_type: 'HDO', total: '150000.00' })
    expect(inv.synced_at).not.toBeNull()
    await pump()
    let list = ok(await T.api('GET', `${NA}?status=NEW`, M()), 200)
    const al = list.items.find((x: any) => x.productId === p)
    expect(al).toMatchObject({
      status: 'NEW',
      qtySold: '3.0000',
      onhandBefore: '2.0000',
      onhandAfter: '-1.0000',
    })
    expect(al.code).toMatch(/^CB/)
    expect(list.counts.NEW).toBeGreaterThanOrEqual(1)
    // Quản lý nhận thông báo.
    const no = await q(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND template = 'NEG_STOCK' AND data->>'code' = $2`,
      [T.ids.manager, al.code],
    )
    expect(no.length).toBe(1)
    // Gửi lại sự kiện (ít nhất một lần) → không thêm cảnh báo.
    await T.app.get(EventBus).dispatch({
      eventId: randomUUID(),
      type: 'stock.negative_after_sync',
      payload: {
        invoiceId: r.invoiceId,
        lineId: (await q(`SELECT id FROM invoice_lines WHERE invoice_id = $1`, [r.invoiceId]))[0].id,
        warehouseId: w11,
        productId: p,
        onhandBefore: '2',
        onhandAfter: '-1',
      },
      dedupeKey: null,
    })
    expect(
      (await q(`SELECT count(*)::int AS n FROM negative_stock_alerts WHERE product_id = $1`, [p]))[0].n,
    ).toBe(1)

    await receive(p, '5', '20000')
    await pump()
    list = ok(await T.api('GET', NA, M()), 200)
    expect(list.items.find((x: any) => x.id === al.id)).toMatchObject({ status: 'RECOVERED', onHandNow: '4' })
    const res = ok(
      await T.api('POST', `${NA}/${al.id}/resolve`, { ...M(), body: { note: 'Đã kiểm, nhập bổ sung' } }),
      200,
    )
    expect(res.status).toBe('RESOLVED')
    list = ok(await T.api('GET', `${NA}?status=RESOLVED`, M()), 200)
    expect(list.items.find((x: any) => x.id === al.id)).toMatchObject({
      resolutionNote: 'Đã kiểm, nhập bổ sung',
    })
    // Xử lý lần 2 → báo đã xử lý.
    expect((await T.api('POST', `${NA}/${al.id}/resolve`, { ...M(), body: { note: 'x' } })).status).toBe(422)
    // Thu ngân không có quyền xem cảnh báo.
    expect((await T.api('GET', NA, P())).status).toBe(403)
    await check()
  })

  it('gửi lại cùng hóa đơn 3 lần → 1 hóa đơn (DUPLICATE trả mã cũ)', async () => {
    const p = await product()
    await receive(p, '10', '20000')
    const it1 = item([{ productId: p, qty: '1', price: '50000' }])
    const [a] = await send(it1)
    const [b, c] = await send(it1, it1)
    expect(a.status).toBe('ACCEPTED')
    expect([b.status, c.status]).toEqual(['DUPLICATE', 'DUPLICATE'])
    expect(b).toMatchObject({ invoiceId: a.invoiceId, code: a.code })
    expect(
      (await q(`SELECT count(*)::int AS n FROM invoices WHERE client_uuid = $1`, [it1.clientUuid]))[0].n,
    ).toBe(1)
    expect(await onHand(p)).toBe('9.0000')
    // Máy ghi nhận số thứ tự đã nhận → máy bị xóa dữ liệu vẫn đánh số tiếp.
    const s = ok(await T.api('POST', '/api/v1/sync/sessions', { ...P(), body: {} }))
    expect(s.deviceCode).toBe(dev.code)
    expect(s.lastDeviceSeq).toBeGreaterThanOrEqual(it1.deviceSeq)
    await check()
  })

  it('1 hóa đơn hỏng giữa hàng đợi → hóa đơn sau vẫn vào; hỏng → "Hóa đơn offline lỗi"', async () => {
    const p = await product()
    await receive(p, '10', '20000')
    const a = item([{ productId: p, qty: '1', price: '50000' }])
    const bad = item([{ productId: p, qty: '1', price: '50000' }])
    bad.invoice.computed.payable = '45000' // số tiền không khớp cách tính → dữ liệu hỏng
    const broken = { clientUuid: randomUUID(), deviceSeq: ++seq, code: 'rác' } // sai hình dạng
    const c = item([{ productId: p, qty: '2', price: '50000' }])
    const r = await send(a, bad, broken, c)
    expect(r.map((x) => x.status)).toEqual(['ACCEPTED', 'ERROR', 'ERROR', 'ACCEPTED'])
    expect(r[1].error.code).toBe('VALIDATION_FAILED')
    expect(await onHand(p)).toBe('7.0000')
    const errs = ok(await T.api('GET', `${ISS}?kind=ERROR&status=OPEN`, M()), 200).items
    const e1 = errs.find((x: any) => x.clientUuid === bad.clientUuid)
    expect(e1.reasons[0]).toMatch(/không khớp/)
    expect(e1.code).toBe(bad.code)
    expect(e1.payable).toBe('45000')
    expect(errs.some((x: any) => x.clientUuid === broken.clientUuid)).toBe(true)
    // Gửi lại hóa đơn hỏng → vẫn 1 dòng lỗi (không nhân bản).
    await send(bad)
    expect(
      (
        await q(`SELECT count(*)::int AS n FROM offline_invoice_issues WHERE client_uuid = $1`, [
          bad.clientUuid,
        ])
      )[0].n,
    ).toBe(1)
    // Quản lý đánh dấu đã xử lý.
    ok(
      await T.api('POST', `${ISS}/${e1.id}/resolve`, {
        ...M(),
        body: { note: 'Đã thu lại tiền mặt, lập hóa đơn tay' },
      }),
      200,
    )
    expect((await T.api('GET', ISS, P())).status).toBe(403)
    // Mã sai máy (QĐ-08) → lỗi.
    const other = item([{ productId: p, qty: '1', price: '50000' }])
    other.code = 'HDO-M999-000001'
    expect((await send(other))[0]).toMatchObject({ status: 'ERROR' })
    // Phiên không gắn máy bán → không gửi được.
    expect((await T.api('POST', OI, { ...A(), body: { items: [] } })).status).toBe(400)
    await check()
  })

  it('giờ máy lệch 2 giờ / chỉnh giờ khi offline → giờ đồng bộ + cờ; bán 2 giờ trước rồi mới có mạng → giữ giờ bán', async () => {
    await newDevice('Quầy giờ')
    const p = await product()
    await receive(p, '10', '20000')
    const now = Date.now()
    // Máy chạy chậm 2 giờ (độ lệch đo được +2 giờ).
    const skew = item([{ productId: p, qty: '1', price: '50000' }], {
      soldAt: new Date(now - 2 * 3600_000),
      offsetMs: 2 * 3600_000,
    })
    // Đồng hồ máy bị chỉnh lùi 3 giờ sau lần đo (đồng hồ đơn điệu chỉ chạy 10 phút).
    const jumped = item([{ productId: p, qty: '1', price: '50000' }], {
      soldAt: new Date(now - 3 * 3600_000),
      sampledAt: new Date(now - 10 * 60_000),
      monoMs: 10 * 60_000,
    })
    // Bán thật lúc 2 giờ trước, máy đúng giờ, có mạng lại mới gửi.
    const late = item([{ productId: p, qty: '1', price: '50000' }], {
      soldAt: new Date(now - 2 * 3600_000),
      sampledAt: new Date(now - 2.5 * 3600_000),
      monoMs: 30 * 60_000,
    })
    const [a, b] = await send(skew, jumped)
    const [c] = await send(late)
    for (const x of [a, b]) {
      expect(x.status).toBe('ACCEPTED')
      expect(x.clockSuspect).toBe(true)
      expect(Math.abs(new Date(x.txnTime).getTime() - Date.now())).toBeLessThan(60_000)
    }
    expect(c.clockSuspect).toBe(false)
    expect(new Date(c.txnTime).toISOString()).toBe(new Date(now - 2 * 3600_000).toISOString())
    const flags = await q(
      `SELECT i.clock_suspect, x.kind, x.reasons FROM invoices i JOIN offline_invoice_issues x ON x.invoice_id = i.id
       WHERE i.id = ANY($1::uuid[])`,
      [[a.invoiceId, b.invoiceId]],
    )
    expect(flags.map((f) => f.kind)).toEqual(['CLOCK_SUSPECT', 'CLOCK_SUSPECT'])
    expect(flags.map((f) => f.reasons[0]).join('|')).toMatch(/lệch 120 phút/)
    expect(flags.map((f) => f.reasons.join(';')).join('|')).toMatch(/bị chỉnh/)
    const dv = (
      await q(`SELECT last_clock_offset_ms::text, last_seen_at FROM devices WHERE id = $1`, [dev.id])
    )[0]
    expect(dv.last_seen_at).not.toBeNull()
    await check()
  })

  it('đổi giá trong lúc máy offline → giữ giá cũ, cờ "cần xem", không sửa tiền', async () => {
    const p = await product('50000')
    await receive(p, '10', '20000')
    ok(
      await T.api('PUT', `/api/v1/catalog/products/${p}`, {
        ...A(),
        body: { name: `Hàng S19 ${pSeq} đổi giá`, categoryId: catId, unitName: 'Cái', basePrice: '60000' },
      }),
      200,
    )
    const it1 = item([{ productId: p, qty: '2', price: '50000' }])
    const [r] = await send(it1)
    expect(r.status).toBe('ACCEPTED')
    expect(r.warnings.map((w: any) => w.code)).toContain('PRICE_CHANGED')
    const inv = (await q(`SELECT total::text, paid::text FROM invoices WHERE id = $1`, [r.invoiceId]))[0]
    expect(inv).toEqual({ total: '100000.00', paid: '100000.00' })
    const ln = (await q(`SELECT unit_price::text FROM invoice_lines WHERE invoice_id = $1`, [r.invoiceId]))[0]
    expect(ln.unit_price).toBe('50000.0000')
    const rv = ok(await T.api('GET', `${ISS}?kind=REVIEW`, M()), 200).items.find(
      (x: any) => x.invoiceId === r.invoiceId,
    )
    expect(rv.reasons[0]).toMatch(/giá đã đổi 50000 → 60000/)
    expect(rv.payload.codes).toContain('PRICE_CHANGED')
    await check()
  })

  it('hóa đơn bán từ sáng đồng bộ chiều → giá vốn các dòng sau được tính lại', async () => {
    await newDevice('Quầy giá vốn')
    const p = await product()
    const now = Date.now()
    const pn1 = await receive(p, '10', '20000')
    ok(
      await cmd('POST', '/api/v1/platform/txn-time/change', {
        docType: 'PN',
        docId: pn1.docId,
        newTime: new Date(now - 6 * 3600_000).toISOString(),
      }),
      200,
    )
    const pn2 = await receive(p, '10', '40000')
    ok(
      await cmd('POST', '/api/v1/platform/txn-time/change', {
        docType: 'PN',
        docId: pn2.docId,
        newTime: new Date(now - 1 * 3600_000).toISOString(),
      }),
      200,
    )
    // Bán online lúc này 5 cái: bình quân (200k + 400k) / 20 = 30.000 → giá vốn 150.000.
    const on = ok(
      await cmd('POST', '/api/v1/sales/invoices', {
        lines: [{ productId: p, qty: '5', unitPrice: '50000' }],
        payments: [{ method: 'CASH', amount: '250000' }],
      }),
    )
    const outValue = async (docId: string) =>
      (await q(`SELECT SUM(-value_change)::text AS v FROM stock_movements WHERE doc_id = $1`, [docId]))[0]
        .v as string
    expect(await outValue(on.docId)).toBe('150000.0000')
    // Máy offline bán 5 cái lúc 3 giờ trước (giữa 2 phiếu nhập) → giá vốn 20.000.
    const [r] = await send(
      item([{ productId: p, qty: '5', price: '50000' }], {
        soldAt: new Date(now - 3 * 3600_000),
        sampledAt: new Date(now - 4 * 3600_000),
        monoMs: 3600_000,
      }),
    )
    expect(r.status).toBe('ACCEPTED')
    expect(await outValue(r.invoiceId)).toBe('100000.0000')
    // Hóa đơn online sau đó: (100k + 400k) / 15 × 5 ≈ 166.667.
    const v = await outValue(on.docId)
    expect(Number.parseFloat(v)).toBeGreaterThan(166_000)
    expect(Number.parseFloat(v)).toBeLessThan(167_000)
    await check()
  })

  it('khách tạm: tạo mới với id của máy / gộp theo SĐT; ghi nợ offline được, vượt hạn mức → cần xem; khách lẻ trả thiếu → lỗi', async () => {
    const p = await product()
    await receive(p, '20', '20000')
    // Khách mới tạo trên máy lúc mất mạng.
    const tmp = { clientUuid: randomUUID(), name: 'Chị Lan (tạm)', phone: '0909111222' }
    const [a] = await send(
      item([{ productId: p, qty: '1', price: '50000' }], { tempCustomer: tmp, customerId: tmp.clientUuid }),
    )
    expect(a.status).toBe('ACCEPTED')
    const ca = (await q(`SELECT id, name, phone FROM customers WHERE id = $1`, [tmp.clientUuid]))[0]
    expect(ca).toMatchObject({ name: 'Chị Lan (tạm)', phone: '0909111222' })
    expect((await q(`SELECT customer_id FROM invoices WHERE id = $1`, [a.invoiceId]))[0].customer_id).toBe(
      tmp.clientUuid,
    )
    // Máy khác (hoặc máy này sau khi đồng bộ) cũng tạo khách tạm cùng SĐT → gộp vào khách đã có.
    const old = ok(
      await T.api('POST', '/api/v1/partners/customers', {
        ...A(),
        body: { name: 'Anh Minh', phone: '0909333444', debtLimit: '30000' },
      }),
    )
    const tmp2 = { clientUuid: randomUUID(), name: 'Minh', phone: '0909 333 444' }
    const [b] = await send(
      item([{ productId: p, qty: '1', price: '50000' }], {
        tempCustomer: tmp2,
        customerId: tmp2.clientUuid,
        pay: '0',
      }),
    )
    expect(b.status).toBe('ACCEPTED')
    expect(b.warnings.map((w: any) => w.code)).toEqual(
      expect.arrayContaining(['CUSTOMER_MERGED', 'DEBT_LIMIT_EXCEEDED']),
    )
    const inv = (await q(`SELECT customer_id, debt::text FROM invoices WHERE id = $1`, [b.invoiceId]))[0]
    expect(inv).toEqual({ customer_id: old.id, debt: '50000.00' })
    expect((await q(`SELECT 1 FROM customers WHERE id = $1`, [tmp2.clientUuid])).length).toBe(0)
    const kinds = (
      await q(`SELECT kind FROM offline_invoice_issues WHERE invoice_id = $1 ORDER BY kind`, [b.invoiceId])
    ).map((x) => x.kind)
    expect(kinds).toEqual(['CUSTOMER_MERGED', 'REVIEW'])
    // Khách lẻ trả thiếu (QĐ-13) → dữ liệu hỏng.
    const [c] = await send(item([{ productId: p, qty: '1', price: '50000' }], { pay: '10000' }))
    expect(c).toMatchObject({ status: 'ERROR', error: { code: 'WALKIN_DEBT_NOT_ALLOWED' } })
    await check()
  })

  it('lỗi hệ thống ở 1 hóa đơn (tạo khách tạm lỗi) → không làm hỏng cả lô; hóa đơn đó gửi lại sau được', async () => {
    const p = await product()
    await receive(p, '20', '20000')
    const svc = T.app.get(CustomersService)
    const spy = vi
      .spyOn(svc, 'create')
      .mockRejectedValueOnce(new Error('permission denied for sequence seq_code_kh'))
    const tmp = { clientUuid: randomUUID(), name: 'Khách tạm lỗi', phone: '0909555666' }
    const i1 = item([{ productId: p, qty: '1', price: '50000' }])
    const i2 = item([{ productId: p, qty: '1', price: '50000' }], {
      tempCustomer: tmp,
      customerId: tmp.clientUuid,
    })
    const i3 = item([{ productId: p, qty: '1', price: '50000' }])
    const res = await send(i1, i2, i3)
    spy.mockRestore()
    // Hóa đơn lỗi hệ thống không có kết quả → máy giữ lại gửi sau; 2 hóa đơn còn lại được nhận.
    expect(res.map((x: any) => [x.clientUuid, x.status])).toEqual([
      [i1.clientUuid, 'ACCEPTED'],
      [i3.clientUuid, 'ACCEPTED'],
    ])
    expect((await q(`SELECT 1 FROM customers WHERE id = $1`, [tmp.clientUuid])).length).toBe(0)
    const [again] = await send(i2)
    expect(again).toMatchObject({ clientUuid: i2.clientUuid, status: 'ACCEPTED' })
    expect(
      (await q(`SELECT customer_id FROM invoices WHERE id = $1`, [again.invoiceId]))[0].customer_id,
    ).toBe(tmp.clientUuid)
    await check()
  })

  it('ngày bán đã khóa sổ → ghi vào lúc đồng bộ + cần xem', async () => {
    await newDevice('Quầy khóa sổ')
    const p = await product()
    await receive(p, '10', '20000')
    const y = new Date(Date.now() - 26 * 3600_000)
    await q(
      `UPDATE branches SET lock_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 1 WHERE id = $1`,
      [T.ids.b1],
    )
    try {
      const [r] = await send(
        item([{ productId: p, qty: '1', price: '50000' }], {
          soldAt: y,
          sampledAt: new Date(y.getTime() - 60_000),
          monoMs: 60_000,
        }),
      )
      expect(r.status).toBe('ACCEPTED')
      expect(Math.abs(new Date(r.txnTime).getTime() - Date.now())).toBeLessThan(60_000)
      expect(r.warnings.map((w: any) => w.code)).toContain('PERIOD_LOCKED')
    } finally {
      await q(`UPDATE branches SET lock_date = NULL WHERE id = $1`, [T.ids.b1])
    }
    await check()
  })

  it('TM1 — nhập file dự phòng của máy hỏng: nhận như máy tự gửi, trùng → DUPLICATE, sai chi nhánh / quyền → chặn', async () => {
    await newDevice('Quầy hỏng')
    const p = await product()
    await receive(p, '10', '20000')
    const a1 = item([{ productId: p, qty: '1', price: '50000' }])
    // Máy bán ghi thu ngân trong hóa đơn (như Sell.tsx).
    const a2 = { ...item([{ productId: p, qty: '2', price: '50000' }]), cashierId: T.ids.cashier }
    // Máy kịp gửi a1 rồi hỏng; file dự phòng có cả a1, a2.
    expect((await send(a1))[0].status).toBe('ACCEPTED')
    const R = `${OI}/rescue`
    // Thu ngân không có quyền xử lý hóa đơn offline.
    expect((await T.api('POST', R, { ...P(), body: { deviceId: dev.id, items: [a2] } })).status).toBe(403)
    // Máy bị thu hồi (hỏng) vẫn nhập được.
    await q(`UPDATE devices SET status = 'REVOKED' WHERE id = $1`, [dev.id])
    // Đang làm ở chi nhánh khác máy → chặn.
    const other = await T.api('POST', R, {
      ...A({ branch: T.ids.b2 }),
      body: { deviceId: dev.id, items: [a1, a2] },
    })
    expect(other.status).toBe(403)
    expect((await T.api('POST', R, { ...A(), body: { deviceId: randomUUID(), items: [a2] } })).status).toBe(
      404,
    )
    const res = ok(
      await T.api('POST', R, { ...A(), body: { deviceId: dev.id, items: [a2, a1] } }),
      200,
    ) as any[]
    expect(Object.fromEntries(res.map((x) => [x.code, x.status]))).toEqual({
      [a1.code]: 'DUPLICATE',
      [a2.code]: 'ACCEPTED',
    })
    expect(await onHand(p)).toBe('7.0000')
    // Hóa đơn ghi đúng thu ngân của máy (đã đăng nhập trên máy đó).
    const inv = (await q(`SELECT cashier_id FROM invoices WHERE code = $1`, [a2.code]))[0]
    expect(inv.cashier_id).toBe(T.ids.cashier)
    const au = await q(
      `SELECT entity_code FROM audit_logs WHERE entity_type = 'offline_backup' AND entity_id = $1`,
      [dev.id],
    )
    expect(au.map((x) => x.entity_code)).toEqual([dev.code])
    await check()
  })
})
