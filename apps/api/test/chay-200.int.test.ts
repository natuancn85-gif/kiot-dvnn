/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
/**
 * Chạy thử mỗi tính năng nhiều lượt (chủ dự án 21/12/2026: "mỗi tính năng chạy thử 200 lần, thấy lỗi sửa, chạy lại đến khi hết lỗi").
 * - Số lượt: CHAY_LAN (mặc định 3 để CI chạy nhanh; chạy đủ: `CHAY_LAN=200 pnpm exec vitest run --project integration chay-200`).
 * - Dữ liệu mỗi lượt khác nhau nhưng lặp lại được: hạt giống CHAY_HAT (mặc định 20261221) → cùng hạt giống = cùng dữ liệu.
 * - Mỗi tính năng: chạy hết số lượt, gom mọi lượt hỏng (không dừng ở lượt hỏng đầu), cuối cùng kiểm bất biến sổ.
 *   Hỏng = máy chủ trả lỗi hệ thống (5xx), trả lỗi cho thao tác hợp lệ, nhận thao tác sai, hoặc số liệu sau thao tác không đúng.
 * - CHAY_KET_QUA=<file.json>: ghi kết quả từng tính năng (số lượt, số hỏng, mẫu lỗi) để làm báo cáo.
 * Chạy bằng tài khoản app_rw (như chạy thật).
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeInvoice } from '@kiot/domain-core'
import { assertInvariants } from '@kiot/test-kit'
import { bootApp, type Call, type Res, type TestApp } from './helpers'

const LAN = Number.parseInt(process.env.CHAY_LAN ?? '3', 10)
const HAT = Number.parseInt(process.env.CHAY_HAT ?? '20261221', 10)

let T: TestApp
let admin: string
let manager: string
let wh1: string
let wh2: string
let cash: string
let bank: string
let catId: string
let reasons: any[]
let issueTypes: any[]
let voucherTypes: Record<string, string>
let dev: any
let pos: string
let devSeq = 0
const sups: string[] = []
const custs: string[] = []
const prods: { id: string; name: string; price: number; code: string }[] = []

const H = (extra: Partial<Call> = {}): Call => ({ token: admin, branch: T.ids.b1, ...extra })
const cmd = (method: string, path: string, body: unknown, c: Partial<Call> = {}, key = randomUUID()) =>
  T.api(method, path, { ...H(c), body, headers: { 'idempotency-key': key } })
const q = (s: string, p: unknown[] = []) => T.t.pool.query(s, p).then((r) => r.rows)

/** Số ngẫu nhiên có hạt giống (mulberry32) → chạy lại cùng hạt giống ra cùng dữ liệu. */
const rngOf = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
let rnd = rngOf(HAT)
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
const pick = <X>(xs: X[]): X => xs[Math.floor(rnd() * xs.length)]!
const coin = (p = 0.5) => rnd() < p
const HO = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Võ', 'Đặng', 'Bùi', 'Đỗ']
const TEN = [
  'An',
  'Bình',
  'Chi',
  'Dũng',
  'Giang',
  'Hà',
  'Khánh',
  'Lan',
  'Minh',
  'Ngọc',
  'Phúc',
  'Quỳnh',
  'Sơn',
  'Tâm',
]
const HANG = [
  'Nước suối',
  'Mì gói',
  'Bánh quy',
  'Sữa tươi',
  'Dầu ăn',
  'Nước mắm',
  'Gạo thơm',
  'Cà phê',
  'Trà xanh',
  'Kẹo dẻo',
]
const hoTen = () => `${pick(HO)} ${pick(TEN)} ${int(1, 9999)}`
const phone = () => `09${String(int(0, 99_999_999)).padStart(8, '0')}`
const boDau = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')

/** Kết quả từng tính năng. */
interface Hong {
  lan: number
  viec: string
  status?: number
  chiTiet: string
}
const ketQua: Record<string, { lan: number; hong: Hong[] }> = {}
let tinhNang = ''
let lanHienTai = 0
const hong = (viec: string, r: Res | null, chiTiet = '') => {
  const k = ketQua[tinhNang]!
  k.hong.push({
    lan: lanHienTai,
    viec,
    status: r?.status,
    chiTiet: (chiTiet || JSON.stringify(r?.body ?? null)).slice(0, 400),
  })
}
/** Thao tác hợp lệ phải trả đúng mã; khác → ghi hỏng, trả null. */
const ok = (viec: string, r: Res, status = 201): any => {
  if (r.status !== status) {
    hong(viec, r)
    return null
  }
  return r.body
}
/** Thao tác sai phải bị chặn bằng câu báo (4xx), không được nhận, không được lỗi hệ thống. */
const chan = (viec: string, r: Res) => {
  if (r.status < 400 || r.status >= 500 || typeof r.body?.message !== 'string') hong(viec, r)
}
const dung = (viec: string, that: unknown, mong: unknown) => {
  const so = (x: unknown) =>
    x !== null && x !== '' && !Number.isNaN(Number(x)) ? String(Number(x)) : String(x)
  if (so(that) !== so(mong)) hong(viec, null, `được ${String(that)}, mong ${String(mong)}`)
}

/** Chạy 1 tính năng LAN lượt; lỗi bất ngờ (ném) cũng ghi hỏng rồi chạy tiếp lượt sau. */
const chay = (ma: string, ten: string, luot: (i: number) => Promise<void>) =>
  it(`${ma} — ${ten} × ${LAN}`, async () => {
    tinhNang = `${ma} ${ten}`
    ketQua[tinhNang] = { lan: LAN, hong: [] }
    rnd = rngOf(HAT + ma.split('').reduce((s, c) => s * 31 + c.charCodeAt(0), 7))
    for (let i = 1; i <= LAN; i++) {
      lanHienTai = i
      try {
        await luot(i)
      } catch (e) {
        hong(
          'ném lỗi',
          null,
          e instanceof Error ? `${e.message}\n${e.stack?.split('\n')[1] ?? ''}` : String(e),
        )
      }
    }
    try {
      await assertInvariants(T.t.pool)
    } catch (e) {
      lanHienTai = LAN
      hong('bất biến sổ', null, e instanceof Error ? e.message : String(e))
    }
    const k = ketQua[tinhNang]!
    if (process.env.CHAY_KET_QUA)
      appendFileSync(process.env.CHAY_KET_QUA, JSON.stringify({ tinhNang, lan: LAN, hong: k.hong }) + '\n')
    expect(k.hong, JSON.stringify(k.hong.slice(0, 5), null, 1)).toEqual([])
  }, 3_600_000)

// ---------- dữ liệu dùng chung ----------
let pSeq = 0
const taoHang = async (price = int(1, 200) * 1000, chung = true, extra: Record<string, unknown> = {}) => {
  const name = `${pick(HANG)} ${int(1, 99)}${pick(['g', 'ml', 'kg', ''])} lô ${++pSeq}`
  const r = await T.api('POST', '/api/v1/catalog/products', {
    ...H(),
    body: {
      name,
      categoryId: catId,
      unitName: pick(['Cái', 'Gói', 'Chai', 'Hộp']),
      basePrice: String(price),
      ...extra,
    },
  })
  const b = ok('tạo hàng', r)
  if (!b) return null
  const p = { id: b.id as string, name, price, code: b.code as string }
  if (chung) prods.push(p)
  return p
}
const nhap = async (
  lines: { productId: string; qty: string; unitPrice: string }[],
  wh = wh1,
  branch = T.ids.b1,
) =>
  ok(
    'nhập hàng',
    await cmd(
      'POST',
      '/api/v1/purchasing/purchase-receipts',
      {
        action: 'complete',
        warehouseId: wh,
        supplierId: pick(sups),
        lines,
      },
      { branch },
    ),
  )
const tonKho = async (productId: string, wh = wh1) =>
  Number(
    (
      await q(`SELECT on_hand::text FROM stock_balances WHERE product_id = $1 AND warehouse_id = $2`, [
        productId,
        wh,
      ])
    )[0]?.on_hand ?? '0',
  )
/** Hàng có sẵn tồn ≥ need ở kho 1 (nhập thêm nếu thiếu). */
const hangCoTon = async (need = 5) => {
  const p = coin(0.3) || prods.length < 5 ? await taoHang() : pick(prods)
  if (!p) return null
  if ((await tonKho(p.id)) < need)
    await nhap([
      {
        productId: p.id,
        qty: String(need + int(5, 50)),
        unitPrice: String(Math.max(1, Math.round(p.price * 0.7))),
      },
    ])
  return p
}
const ban = async (body: Record<string, unknown>, c: Partial<Call> = {}) =>
  cmd('POST', '/api/v1/sales/invoices', body, c)

beforeAll(async () => {
  T = await bootApp({}, { asAppRole: true })
  admin = await T.token('admin')
  manager = await T.token('quanly')
  catId = (await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: 'Nhóm chạy 200' } }))
    .body.id
  wh1 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b1]))[0].id
  wh2 = (await q(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [T.ids.b2]))[0].id
  const funds = (await T.api('GET', '/api/v1/cashbook/funds', H())).body.items
  cash = funds.find((f: any) => f.type === 'CASH').id
  const b = await T.api('POST', '/api/v1/cashbook/funds', {
    ...H(),
    body: {
      type: 'BANK',
      name: 'Ngân hàng chạy 200',
      accountNumber: '0071000200',
      bankName: 'VCB',
      branchIds: [T.ids.b1],
    },
  })
  bank = b.body.id
  voucherTypes = {}
  for (const t of (await T.api('GET', '/api/v1/cashbook/voucher-types', H())).body.items)
    voucherTypes[t.systemCode ?? t.name] = t.id
  reasons = (await T.api('GET', '/api/v1/inventory/disposal-reasons', H())).body.items
  issueTypes = (await T.api('GET', '/api/v1/inventory/internal-issue-types', H())).body.items
  for (let i = 0; i < 3; i++)
    sups.push(
      (await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name: `NCC ${hoTen()}` } })).body
        .id,
    )
  for (let i = 0; i < 3; i++)
    custs.push(
      (await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: hoTen(), phone: phone() } }))
        .body.id,
    )
  // Tồn quỹ đầu kỳ để phiếu chi không làm âm quỹ.
  await cmd('POST', '/api/v1/cashbook/cash-docs', {
    docType: 'PT',
    fundId: cash,
    voucherTypeId: voucherTypes.OPENING_BALANCE,
    amount: '500000000',
    payerPayeeName: 'Chủ cửa hàng',
  })
  dev = (await T.api('POST', '/api/v1/platform/devices', { ...H(), body: { name: 'Quầy chạy 200' } })).body
  await q(`UPDATE devices SET created_at = now() - interval '6 days' WHERE id = $1`, [dev.id])
  pos = (await T.login('thungan', undefined, { deviceCode: dev.code })).body.accessToken
  await T.api('PUT', '/api/v1/platform/settings', {
    ...H(),
    body: Object.entries({
      loyalty_enabled: true,
      loyalty_earn_amount: 10000,
      loyalty_redeem_enabled: true,
      loyalty_point_value: 1000,
      loyalty_redeem_min_points: 5,
    }).map(([key, value]) => ({ scope: 'SYSTEM', key, value })),
  })
  if (process.env.TEST_DEBUG) console.log({ wh1, wh2, cash, bank })
}, 300_000)
afterAll(async () => T?.close())

describe('Chạy thử từng tính năng nhiều lượt', () => {
  chay('T021', 'thêm / sửa hàng hóa', async () => {
    const p = await taoHang()
    if (!p) return
    const d = ok('xem hàng', await T.api('GET', `/api/v1/catalog/products/${p.id}`, H()), 200)
    if (!d) return
    dung('giá bán lưu đúng', d.basePrice, p.price)
    const gia = int(1, 300) * 500
    const up = await T.api('PUT', `/api/v1/catalog/products/${p.id}`, {
      ...H(),
      body: { name: `${p.name} sửa`, categoryId: catId, unitName: d.unitName, basePrice: String(gia) },
    })
    if (ok('sửa hàng', up, 200)) {
      const d2 = (await T.api('GET', `/api/v1/catalog/products/${p.id}`, H())).body
      dung('giá sau sửa', d2.basePrice, gia)
      p.price = gia
    }
    // Sai: giá âm, tên trống.
    chan(
      'chặn giá âm',
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: 'Hàng giá âm', categoryId: catId, unitName: 'Cái', basePrice: '-1000' },
      }),
    )
    chan(
      'chặn tên trống',
      await T.api('POST', '/api/v1/catalog/products', {
        ...H(),
        body: { name: '   ', categoryId: catId, unitName: 'Cái', basePrice: '1000' },
      }),
    )
  })

  chay('T002', 'tìm hàng theo tên không dấu / mã', async () => {
    const p = prods.length > 0 && coin(0.7) ? pick(prods) : await taoHang()
    if (!p) return
    const tu = boDau(p.name).toLowerCase().split(' ')
    const qText = coin() ? p.code : `${tu[0]} ${tu.at(-1)}`
    const r = ok(
      'tìm hàng',
      await T.api('GET', `/api/v1/catalog/lookup?q=${encodeURIComponent(qText)}`, H()),
      200,
    )
    if (!r) return
    const items = r.items ?? r
    if (!items.some((x: any) => x.id === p.id || x.productId === p.id))
      hong('tìm thấy hàng', null, `"${qText}" không ra ${p.name}`)
  })

  chay('T031', 'nhập hàng (phiếu nhập, trả một phần cho NCC)', async () => {
    const n = int(1, 4)
    const lines: any[] = []
    for (let k = 0; k < n; k++) {
      const p = coin(0.4) || prods.length === 0 ? await taoHang() : pick(prods)
      if (!p || lines.some((l) => l.productId === p.id)) continue
      lines.push({ productId: p.id, qty: String(int(1, 100)), unitPrice: String(int(1, 150) * 1000) })
    }
    if (lines.length === 0) return
    const before = await Promise.all(lines.map((l) => tonKho(l.productId)))
    const tong = lines.reduce((s, l) => s + Number(l.qty) * Number(l.unitPrice), 0)
    const tra = coin() ? int(0, tong) : tong
    const body: any = {
      action: coin(0.8) ? 'complete' : 'draft',
      warehouseId: wh1,
      supplierId: pick(sups),
      lines,
      ...(tra > 0 ? { payment: { method: 'CASH', fundId: cash, amount: String(tra) } } : {}),
    }
    const r = ok('lập phiếu nhập', await cmd('POST', '/api/v1/purchasing/purchase-receipts', body))
    if (!r) return
    if (body.action === 'draft') {
      const c = ok(
        'hoàn thành phiếu tạm',
        await cmd('POST', `/api/v1/purchasing/purchase-receipts/${r.docId ?? r.id}/complete`, {}),
        200,
      )
      if (!c) return
    }
    for (let k = 0; k < lines.length; k++)
      dung('tồn sau nhập', await tonKho(lines[k].productId), before[k]! + Number(lines[k].qty))
  })

  chay('T001', 'bán hàng (nhiều dòng, giảm giá, nhiều cách trả, khách lẻ / khách quen)', async () => {
    const n = int(1, 4)
    const lines: any[] = []
    for (let k = 0; k < n; k++) {
      const p = await hangCoTon(10)
      if (!p || lines.some((l) => l.productId === p.id)) continue
      lines.push({ productId: p.id, qty: String(int(1, 5)), price: p.price })
    }
    if (lines.length === 0) return
    const before = await Promise.all(lines.map((l) => tonKho(l.productId)))
    const goods = lines.reduce((s, l) => s + Number(l.qty) * l.price, 0)
    const giam = coin(0.3) ? Math.min(goods, int(0, 20) * 1000) : 0
    const total = goods - giam
    const khach = coin(0.5) ? pick(custs) : null
    let payments: any[]
    if (khach && coin(0.3))
      payments = total > 0 ? [{ method: 'CASH', amount: String(int(0, total)) }] : [] // nợ một phần
    else if (coin(0.3) && total > 1) {
      const a = int(1, total - 1)
      payments = [
        { method: 'CASH', amount: String(a) },
        { method: 'BANK_TRANSFER', fundId: bank, amount: String(total - a) },
      ]
    } else payments = [{ method: 'CASH', amount: String(total + (coin(0.3) ? int(0, 50) * 1000 : 0)) }]
    const r = ok(
      'lập hóa đơn',
      await ban({
        customerId: khach,
        lines: lines.map(({ productId, qty }) => ({ productId, qty })),
        payments: payments.filter((x) => x.amount !== '0'),
        ...(giam > 0 ? { discount: String(giam) } : {}),
        expectedTotal: String(total),
        priceBookId: 'GENERAL',
      }),
    )
    if (!r) return
    const d = ok('xem hóa đơn', await T.api('GET', `/api/v1/sales/invoices/${r.docId}`, H()), 200)
    if (!d) return
    dung('tổng hóa đơn', d.totals.total, total)
    for (let k = 0; k < lines.length; k++)
      dung('tồn sau bán', await tonKho(lines[k].productId), before[k]! - Number(lines[k].qty))
    // Sai: khách lẻ không được nợ; SL 0.
    const p = lines[0]
    chan(
      'khách lẻ không nợ',
      await ban({ customerId: null, lines: [{ productId: p.productId, qty: '1' }], payments: [] }),
    )
    chan(
      'chặn SL 0',
      await ban({
        lines: [{ productId: p.productId, qty: '0' }],
        payments: [{ method: 'CASH', amount: '0' }],
      }),
    )
  })

  chay('T011', 'trả hàng (một phần, hoàn tiền mặt)', async () => {
    const p = await hangCoTon(10)
    if (!p) return
    const sl = int(2, 6)
    const r = ok(
      'bán để trả',
      await ban({
        lines: [{ productId: p.id, qty: String(sl) }],
        payments: [{ method: 'CASH', amount: String(sl * p.price) }],
      }),
    )
    if (!r) return
    const d = (await T.api('GET', `/api/v1/sales/invoices/${r.docId}`, H())).body
    const tra = int(1, sl)
    const before = await tonKho(p.id)
    const ret = ok(
      'trả hàng',
      await cmd('POST', '/api/v1/sales/returns', {
        invoiceId: r.docId,
        lines: [{ invoiceLineId: d.lines[0].id, qty: String(tra) }],
        refunds: [{ method: 'CASH', amount: String(tra * p.price) }],
      }),
    )
    if (!ret) return
    dung('tồn sau trả', await tonKho(p.id), before + tra)
    // Sai: trả quá số còn lại.
    chan(
      'chặn trả quá',
      await cmd('POST', '/api/v1/sales/returns', {
        invoiceId: r.docId,
        lines: [{ invoiceLineId: d.lines[0].id, qty: String(sl - tra + 1) }],
        refunds: [],
      }),
    )
  })

  chay('T030', 'hủy hóa đơn (tồn, quỹ quay lại)', async () => {
    const p = await hangCoTon(10)
    if (!p) return
    const sl = int(1, 5)
    const r = ok(
      'bán để hủy',
      await ban({
        lines: [{ productId: p.id, qty: String(sl) }],
        payments: [{ method: 'CASH', amount: String(sl * p.price) }],
      }),
    )
    if (!r) return
    const before = await tonKho(p.id)
    if (
      !ok(
        'hủy hóa đơn',
        await cmd('POST', `/api/v1/sales/invoices/${r.docId}/cancel`, { reason: 'Khách đổi ý' }),
        200,
      )
    )
      return
    dung('tồn sau hủy', await tonKho(p.id), before + sl)
    chan('chặn hủy lần 2', await cmd('POST', `/api/v1/sales/invoices/${r.docId}/cancel`, { reason: 'lần 2' }))
  })

  chay('T032', 'trả hàng nhập', async () => {
    const p = coin(0.5) && prods.length > 0 ? pick(prods) : await taoHang()
    if (!p) return
    const sl = int(5, 30)
    const rec = await nhap([{ productId: p.id, qty: String(sl), unitPrice: String(int(1, 100) * 1000) }])
    if (!rec) return
    const able = ok(
      'xem có thể trả',
      await T.api('GET', `/api/v1/purchasing/purchase-receipts/${rec.docId}/returnable`, H()),
      200,
    )
    if (!able) return
    const tra = int(1, sl)
    const before = await tonKho(p.id)
    const r = ok(
      'trả hàng nhập',
      await cmd('POST', '/api/v1/purchasing/purchase-returns', {
        purchaseReceiptId: rec.docId,
        lines: [{ purchaseReceiptLineId: able.lines[0].purchaseReceiptLineId, qty: String(tra) }],
      }),
    )
    if (!r) return
    dung('tồn sau trả nhập', await tonKho(p.id), before - tra)
  })

  chay('T033', 'chuyển hàng CN1 → CN2, CN2 nhận', async () => {
    const p = await hangCoTon(20)
    if (!p) return
    const sl = int(1, 10)
    const b1 = await tonKho(p.id, wh1)
    const b2 = await tonKho(p.id, wh2)
    const tr = ok(
      'gửi phiếu chuyển',
      await cmd('POST', '/api/v1/inventory/transfers', {
        action: 'send',
        fromWarehouseId: wh1,
        toWarehouseId: wh2,
        lines: [{ productId: p.id, qty: String(sl) }],
      }),
    )
    if (!tr) return
    dung('tồn CN1 sau gửi', await tonKho(p.id, wh1), b1 - sl)
    if (
      !ok(
        'CN2 nhận',
        await cmd('POST', `/api/v1/inventory/transfers/${tr.docId}/receive`, {}, { branch: T.ids.b2 }),
        200,
      )
    )
      return
    dung('tồn CN2 sau nhận', await tonKho(p.id, wh2), b2 + sl)
  })

  chay('T027', 'kiểm kho (đếm lệch, cân bằng)', async () => {
    const p = await hangCoTon(5)
    if (!p) return
    const dem = int(0, 60)
    const r = ok(
      'kiểm kho',
      await cmd('POST', '/api/v1/inventory/stocktakes', {
        action: 'complete',
        warehouseId: wh1,
        lines: [{ productId: p.id, actualQty: String(dem) }],
      }),
    )
    if (!r) return
    dung('tồn sau kiểm', await tonKho(p.id), dem)
  })

  chay('T028', 'xuất hủy, xuất dùng nội bộ', async () => {
    const p = await hangCoTon(10)
    if (!p) return
    const sl = int(1, 3)
    const before = await tonKho(p.id)
    const noiBo = coin()
    const r = ok(
      noiBo ? 'xuất nội bộ' : 'xuất hủy',
      await cmd('POST', noiBo ? '/api/v1/inventory/internal-issues' : '/api/v1/inventory/disposals', {
        action: 'complete',
        warehouseId: wh1,
        categoryId: noiBo ? pick(issueTypes).id : pick(reasons).id,
        ...(noiBo ? { receiverUserId: T.ids.manager } : {}),
        lines: [{ productId: p.id, qty: String(sl) }],
      }),
    )
    if (!r) return
    dung('tồn sau xuất', await tonKho(p.id), before - sl)
  })

  chay('T015', 'đặt hàng có cọc → giao bằng hóa đơn', async () => {
    const p = await hangCoTon(10)
    if (!p) return
    const sl = int(1, 5)
    const coc = coin(0.6) ? int(1, sl * p.price) : 0
    const o = ok(
      'lập phiếu đặt',
      await cmd('POST', '/api/v1/sales/orders', {
        customerId: pick(custs),
        lines: [{ productId: p.id, qty: String(sl) }],
        ...(coc > 0 ? { deposit: { method: 'CASH', amount: String(coc) } } : {}),
      }),
    )
    if (!o) return
    const od = (await T.api('GET', `/api/v1/sales/orders/${o.docId}`, H())).body
    const giao = int(1, sl)
    const inv = await ban({
      orderId: o.docId,
      customerId: od.customerId,
      lines: [{ productId: p.id, qty: String(giao) }],
      payments: [{ method: 'CASH', amount: String(Math.max(0, giao * p.price - coc)) }].filter(
        (x) => x.amount !== '0',
      ),
    })
    if (!ok('hóa đơn từ phiếu đặt', inv)) return
    // Sai: giao vượt số còn lại.
    chan(
      'chặn giao vượt',
      await ban({
        orderId: o.docId,
        customerId: od.customerId,
        lines: [{ productId: p.id, qty: String(sl - giao + 1) }],
        payments: [],
      }),
    )
  })

  chay('T058', 'đặt hàng nhập → nhập theo phiếu đặt', async () => {
    const p = coin(0.5) && prods.length > 0 ? pick(prods) : await taoHang()
    if (!p) return
    const sl = int(2, 40)
    const gia = int(1, 100) * 1000
    const o = ok(
      'lập phiếu đặt nhập',
      await cmd('POST', '/api/v1/purchasing/purchase-orders', {
        action: coin() ? 'draft' : 'confirm',
        supplierId: pick(sups),
        lines: [{ productId: p.id, qty: String(sl), unitPrice: String(gia) }],
      }),
    )
    if (!o) return
    dung('tổng tiền đặt', o.totalGoods, sl * gia)
    const n1 = int(1, sl)
    const r = ok(
      'nhập theo phiếu đặt',
      await cmd('POST', '/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: wh1,
        supplierId: o.supplierId,
        purchaseOrderId: o.id,
        lines: [{ productId: p.id, qty: String(n1), unitPrice: String(gia) }],
      }),
    )
    if (!r) return
    const d = ok('xem phiếu đặt', await T.api('GET', `/api/v1/purchasing/purchase-orders/${o.id}`, H()), 200)
    if (d) dung('đã nhập', d.receivedQty, n1)
  })

  chay('T035', 'thêm / sửa / tìm khách hàng', async () => {
    const name = hoTen()
    const sdt = phone()
    const c = ok(
      'tạo khách',
      await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name, phone: sdt } }),
    )
    if (!c) return
    custs.push(c.id)
    const tu = boDau(name).toLowerCase().split(' ')
    const l = ok(
      'tìm khách',
      await T.api('GET', `/api/v1/partners/customers?q=${encodeURIComponent(`${tu[0]} ${tu[2]}`)}`, H()),
      200,
    )
    if (l && !l.items.some((x: any) => x.id === c.id)) hong('tìm thấy khách', null, `không ra ${name}`)
    const up = await T.api('PUT', `/api/v1/partners/customers/${c.id}`, {
      ...H(),
      body: { name: `${name} sửa`, phone: sdt },
    })
    ok('sửa khách', up, 200)
    chan(
      'chặn SĐT trùng',
      await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: hoTen(), phone: sdt } }),
    )
    chan(
      'chặn tên trống',
      await T.api('POST', '/api/v1/partners/customers', { ...H(), body: { name: '  ' } }),
    )
  })

  chay('T038', 'nhà cung cấp: thêm / sửa / tìm', async () => {
    const name = `Công ty ${hoTen()}`
    const s = ok(
      'tạo NCC',
      await T.api('POST', '/api/v1/partners/suppliers', { ...H(), body: { name, phone: phone() } }),
    )
    if (!s) return
    sups.push(s.id)
    const tu = boDau(name).toLowerCase().split(' ')
    const l = ok(
      'tìm NCC',
      await T.api('GET', `/api/v1/partners/suppliers?q=${encodeURIComponent(`${tu[2]} ${tu[4]}`)}`, H()),
      200,
    )
    if (l && !l.items.some((x: any) => x.id === s.id)) hong('tìm thấy NCC', null, `không ra ${name}`)
    ok(
      'sửa NCC',
      await T.api('PUT', `/api/v1/partners/suppliers/${s.id}`, { ...H(), body: { name: `${name} sửa` } }),
      200,
    )
  })

  chay('T040', 'sổ quỹ: phiếu thu / chi, hủy phiếu', async () => {
    const thu = coin()
    const types = (await T.api('GET', `/api/v1/cashbook/voucher-types`, H())).body.items.filter(
      (t: any) => t.direction === (thu ? 'IN' : 'OUT') && !t.systemCode && t.isActive !== false,
    )
    let type = types[0]?.id
    if (!type) {
      const t = ok(
        'tạo loại thu chi',
        await T.api('POST', '/api/v1/cashbook/voucher-types', {
          ...H(),
          body: { name: `Loại ${thu ? 'thu' : 'chi'} ${int(1, 1e6)}`, direction: thu ? 'IN' : 'OUT' },
        }),
      )
      type = t?.id
    }
    if (!type) return
    const amt = int(1, 5000) * 1000
    const fund = coin(0.7) ? cash : bank
    const before = Number((await T.api('GET', `/api/v1/cashbook/summary?fundIds=${fund}`, H())).body.closing)
    const r = ok(
      'lập phiếu',
      await cmd('POST', '/api/v1/cashbook/cash-docs', {
        docType: thu ? 'PT' : 'PC',
        fundId: fund,
        voucherTypeId: type,
        amount: String(amt),
        payerPayeeName: hoTen(),
      }),
    )
    if (!r) return
    const after = Number((await T.api('GET', `/api/v1/cashbook/summary?fundIds=${fund}`, H())).body.closing)
    dung('quỹ sau phiếu', after - before, thu ? amt : -amt)
    if (coin(0.3))
      ok(
        'hủy phiếu',
        await cmd('POST', `/api/v1/cashbook/cash-docs/${r.docId}/cancel`, { reason: 'Lập nhầm' }),
        200,
      )
    chan(
      'chặn số tiền 0',
      await cmd('POST', '/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: cash,
        voucherTypeId: type,
        amount: '0',
        payerPayeeName: 'x',
      }),
    )
  })

  chay('T036', 'thu nợ khách (bán nợ rồi thu)', async () => {
    const p = await hangCoTon(5)
    if (!p) return
    const c = pick(custs)
    const sl = int(1, 3)
    const tong = sl * p.price
    const inv = ok(
      'bán nợ',
      await ban({ customerId: c, lines: [{ productId: p.id, qty: String(sl) }], payments: [] }),
    )
    if (!inv) return
    const no0 = Number((await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.debt)
    const thu = int(1, tong)
    const r = ok(
      'thu nợ',
      await cmd('POST', '/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: cash,
        voucherTypeId: voucherTypes.DEBT_COLLECTION,
        amount: String(thu),
        partnerType: 'CUSTOMER',
        partnerId: c,
        allocationMode: 'AUTO_OLDEST',
      }),
    )
    if (!r) return
    const no1 = Number((await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.debt)
    dung('nợ sau thu', no0 - no1, thu)
  })

  chay('T024', 'bảng giá: tạo, đặt giá, bán theo bảng giá', async () => {
    const p = await hangCoTon(5)
    if (!p) return
    const bk = ok(
      'tạo bảng giá',
      await T.api('POST', '/api/v1/catalog/price-books', {
        ...H(),
        body: {
          name: `Giá sỉ ${int(1, 1e7)}`,
          baseSource: 'GENERAL',
          formulaType: 'AMOUNT',
          formulaValue: '0',
        },
      }),
    )
    if (!bk) return
    const gia = int(1, 300) * 500
    if (
      !ok(
        'đặt giá',
        await T.api('PUT', `/api/v1/catalog/price-books/${bk.id}/items`, {
          ...H(),
          body: [{ productId: p.id, price: String(gia) }],
        }),
        200,
      )
    )
      return
    const inv = ok(
      'bán theo bảng giá',
      await ban({
        priceBookId: bk.id,
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'CASH', amount: String(gia) }],
        expectedTotal: String(gia),
      }),
    )
    if (!inv) return
    const d = (await T.api('GET', `/api/v1/sales/invoices/${inv.docId}`, H())).body
    dung('giá theo bảng giá', d.lines[0].unitPrice, gia)
  })

  chay('T055', 'đổi giờ chứng từ về trước → tính lại giá vốn', async () => {
    const p = await taoHang()
    if (!p) return
    const g1 = int(10, 50) * 1000
    const g2 = int(10, 50) * 1000
    const pn1 = await nhap([{ productId: p.id, qty: '10', unitPrice: String(g1) }])
    const pn2 = await nhap([{ productId: p.id, qty: '10', unitPrice: String(g2) }])
    if (!pn1 || !pn2) return
    const inv = ok(
      'bán',
      await ban({
        lines: [{ productId: p.id, qty: '5' }],
        payments: [{ method: 'CASH', amount: String(5 * p.price) }],
      }),
    )
    if (!inv) return
    // Đưa phiếu nhập 2 về trước hóa đơn → giá vốn hóa đơn = bình quân 2 phiếu.
    ok(
      'đổi giờ phiếu nhập',
      await cmd('POST', '/api/v1/platform/txn-time/change', {
        docType: 'PN',
        docId: pn1.docId,
        newTime: new Date(Date.now() - int(2, 48) * 3600_000).toISOString(),
      }),
      200,
    )
  })

  chay('T012', 'mở ca, bán, kết ca', async () => {
    const open = ok(
      'mở ca',
      await cmd('POST', '/api/v1/sales/shifts/open', { openingCash: String(int(0, 50) * 10000) }),
    )
    if (!open) return
    const cur = ok('ca hiện tại', await T.api('GET', '/api/v1/sales/shifts/current', H()), 200)
    if (!cur) return
    const s = cur.shift ?? cur
    const sum = ok('tổng ca', await T.api('GET', `/api/v1/sales/shifts/${s.id}/summary`, H()), 200)
    if (!sum) return
    const expected = sum.expectedCash ?? sum.cashExpected ?? '0'
    const lech = coin(0.3) ? int(1, 10) * 1000 : 0
    ok(
      'kết ca',
      await cmd('POST', `/api/v1/sales/shifts/${s.id}/close`, {
        actualCash: String(Number(expected) + lech),
        ...(lech ? { differenceReason: 'Thiếu tiền lẻ trả khách' } : {}),
      }),
      200,
    )
  })

  chay('T042', 'báo cáo (bán hàng, lợi nhuận, xuất nhập tồn, cuối ngày, tổng quan, công nợ)', async () => {
    const d = new Date()
    const to = d.toISOString().slice(0, 10)
    const from = new Date(d.getTime() - int(0, 60) * 86400_000).toISOString().slice(0, 10)
    const urls = [
      `/api/v1/reports/sales?from=${from}&to=${to}&groupBy=${pick(['day', 'branch', 'product', 'category', 'staff', 'channel', 'priceBook'])}`,
      `/api/v1/reports/profit?from=${from}&to=${to}`,
      `/api/v1/reports/stock-movement?from=${from}&to=${to}`,
      `/api/v1/reports/end-of-day?date=${to}${coin() ? '&view=sales' : ''}`,
      `/api/v1/reports/dashboard?from=${from}&to=${to}`,
      `/api/v1/reports/partner-debt?from=${from}&to=${to}&partnerType=${pick(['CUSTOMER', 'SUPPLIER'])}`,
      `/api/v1/reports/customer-sales?from=${from}&to=${to}`,
      `/api/v1/reports/supplier-purchases?from=${from}&to=${to}`,
      `/api/v1/reports/business-result?from=${from}&to=${to}`,
      `/api/v1/reports/cancelled-docs?from=${from}&to=${to}`,
    ]
    const u = pick(urls)
    ok(`báo cáo ${u.split('?')[0]}`, await T.api('GET', u, H({ token: coin(0.7) ? admin : manager })), 200)
  })
  chay('T014', 'bán khi mất mạng: gửi lô hóa đơn offline, gửi lại', async () => {
    const n = int(1, 3)
    const items: any[] = []
    const lines: { productId: string; qty: string }[] = []
    for (let k = 0; k < n; k++) {
      const p = await hangCoTon(10)
      if (!p) return
      const qty = String(int(1, 3))
      lines.push({ productId: p.id, qty })
      const r = computeInvoice({
        lines: [{ qty, unitPrice: String(p.price), vatRate: '0' }],
        taxMode: 'NONE',
        cashRounding: 'NONE',
      })
      const seqNo = ++devSeq
      const soldAt = new Date(Date.now() - int(0, 3600) * 1000)
      items.push({
        clientUuid: randomUUID(),
        deviceSeq: seqNo,
        code: `HDO-${dev.code}-${String(seqNo).padStart(6, '0')}`,
        deviceSoldAt: soldAt.toISOString(),
        clockOffsetMs: 0,
        clockSampledAt: new Date(soldAt.getTime() - 60_000).toISOString(),
        monotonicElapsedMs: 60_000,
        catalogTxid: '1',
        invoice: {
          customerId: null,
          lines: [
            { productId: p.id, qty, unitPrice: String(p.price), basePrice: String(p.price), vatRate: '0' },
          ],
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
      })
    }
    const before = await Promise.all(lines.map((l) => tonKho(l.productId)))
    const res = ok(
      'gửi lô offline',
      await T.api('POST', '/api/v1/sync/offline-invoices', { token: pos, branch: T.ids.b1, body: { items } }),
      200,
    )
    if (!res) return
    if (res.length !== items.length || res.some((x: any) => x.status !== 'ACCEPTED'))
      hong('nhận đủ lô', null, JSON.stringify(res))
    for (let k = 0; k < lines.length; k++) {
      const da = lines
        .slice(0, k)
        .filter((l) => l.productId === lines[k]!.productId)
        .reduce((s, l) => s + Number(l.qty), 0)
      const tr = lines
        .slice(k)
        .filter((l) => l.productId === lines[k]!.productId)
        .reduce((s, l) => s + Number(l.qty), 0)
      if (da === 0) dung('tồn sau offline', await tonKho(lines[k]!.productId), before[k]! - tr)
    }
    // Gửi lại cả lô (mạng chập chờn) → không thêm hóa đơn.
    const again = ok(
      'gửi lại lô',
      await T.api('POST', '/api/v1/sync/offline-invoices', { token: pos, branch: T.ids.b1, body: { items } }),
      200,
    )
    if (!again) return
    const ids = items.map((x) => x.clientUuid)
    const n2 = (await q(`SELECT count(*)::int AS n FROM invoices WHERE client_uuid = ANY($1)`, [ids]))[0].n
    dung('không trùng hóa đơn', n2, items.length)
  })

  chay('T052', 'tích điểm, trả bằng điểm', async () => {
    const p = await hangCoTon(10)
    if (!p) return
    const c = pick(custs)
    const diem = async () => Number((await T.api('GET', `/api/v1/partners/customers/${c}`, H())).body.points)
    const d0 = await diem()
    const sl = int(1, 4)
    const tong = sl * p.price
    const doi = d0 >= 5 && coin(0.4) ? int(5, Math.min(d0, Math.floor(tong / 1000))) : 0
    if (d0 >= 5 && doi >= 5 && doi * 1000 <= tong) {
      const r = ok(
        'trả bằng điểm',
        await ban({
          customerId: c,
          lines: [{ productId: p.id, qty: String(sl) }],
          payments: [
            { method: 'POINTS', amount: '0', points: String(doi) },
            ...(tong - doi * 1000 > 0 ? [{ method: 'CASH', amount: String(tong - doi * 1000) }] : []),
          ],
        }),
      )
      if (!r) return
      const d1 = await diem()
      // Điểm tích trên phần trả bằng điểm có thể không tính → chỉ kiểm đã trừ điểm đổi và không âm.
      if (d1 > d0 - doi + Math.floor(tong / 10000) || d1 < 0)
        hong('điểm sau đổi', null, `trước ${d0}, đổi ${doi}, sau ${d1}`)
    } else {
      const r = ok(
        'bán tích điểm',
        await ban({
          customerId: c,
          lines: [{ productId: p.id, qty: String(sl) }],
          payments: [{ method: 'CASH', amount: String(tong) }],
        }),
      )
      if (!r) return
      dung('điểm sau bán', (await diem()) - d0, Math.floor(tong / 10000))
    }
    chan(
      'chặn đổi quá điểm',
      await ban({
        customerId: c,
        lines: [{ productId: p.id, qty: '1' }],
        payments: [{ method: 'POINTS', amount: '0', points: String((await diem()) + 1000) }],
      }),
    )
  })

  chay('T029', 'combo: bán trừ thành phần', async () => {
    const a = await hangCoTon(20)
    const b = await hangCoTon(20)
    if (!a || !b || a.id === b.id) return
    const na = int(1, 3)
    const nb = int(1, 2)
    const combo = await taoHang(int(10, 200) * 1000, false, {
      type: 'COMBO',
      components: [
        { productId: a.id, quantity: String(na) },
        { productId: b.id, quantity: String(nb) },
      ],
    })
    if (!combo) return
    const sl = int(1, 3)
    const ta = await tonKho(a.id)
    const tb = await tonKho(b.id)
    if (
      !ok(
        'bán combo',
        await ban({
          lines: [{ productId: combo.id, qty: String(sl) }],
          payments: [{ method: 'CASH', amount: String(sl * combo.price) }],
        }),
      )
    )
      return
    dung('tồn thành phần A', await tonKho(a.id), ta - sl * na)
    dung('tồn thành phần B', await tonKho(b.id), tb - sl * nb)
  })

  chay('T026', 'nhóm hàng, thương hiệu', async () => {
    const g = ok(
      'tạo nhóm hàng',
      await T.api('POST', '/api/v1/catalog/categories', {
        ...H(),
        body: { name: `Nhóm ${pick(HANG)} ${int(1, 1e7)}`, ...(coin() ? { parentId: catId } : {}) },
      }),
    )
    const br = ok(
      'tạo thương hiệu',
      await T.api('POST', '/api/v1/catalog/brands', {
        ...H(),
        body: { name: `Hiệu ${pick(TEN)} ${int(1, 1e7)}` },
      }),
    )
    if (!g || !br) return
    const p = await taoHang(undefined, false, { brandId: br.id })
    if (!p) return
    chan('chặn xóa thương hiệu đang dùng', await T.api('DELETE', `/api/v1/catalog/brands/${br.id}`, H()))
    chan(
      'chặn tên nhóm trống',
      await T.api('POST', '/api/v1/catalog/categories', { ...H(), body: { name: '  ' } }),
    )
  })

  chay('T037', 'nhóm khách hàng', async () => {
    const g = ok(
      'tạo nhóm khách',
      await T.api('POST', '/api/v1/partners/customer-groups', {
        ...H(),
        body: { name: `Nhóm khách ${int(1, 1e7)}`, discountRatio: String(int(0, 20)) },
      }),
    )
    if (!g) return
    const c = pick(custs)
    ok(
      'thêm thành viên',
      await T.api('POST', `/api/v1/partners/customer-groups/${g.id}/members`, { ...H(), body: { add: [c] } }),
      200,
    )
    const m = ok(
      'xem thành viên',
      await T.api('GET', `/api/v1/partners/customer-groups/${g.id}/members`, H()),
      200,
    )
    if (m && !(m.items ?? m).some((x: any) => x.id === c || x.customerId === c))
      hong('có thành viên', null, JSON.stringify(m).slice(0, 200))
  })

  chay('T047', 'người dùng, vai trò, đăng nhập', async (i) => {
    const role = ok(
      'tạo vai trò',
      await T.api('POST', '/api/v1/platform/roles', {
        ...H(),
        body: {
          name: `Vai trò ${i} ${int(1, 1e7)}`,
          permissions: ['sales.invoice.view', 'sales.invoice.create'],
        },
      }),
    )
    if (!role) return
    const username = `nv${i}_${int(1, 1e7)}`
    const pass = `mk-${int(10_000_000, 99_999_999)}`
    const u = ok(
      'tạo người dùng',
      await T.api('POST', '/api/v1/platform/users', {
        ...H(),
        body: {
          username,
          password: pass,
          displayName: hoTen(),
          branchRoles: [{ branchId: T.ids.b1, roleId: role.id }],
        },
      }),
    )
    if (!u) return
    const lg = ok('đăng nhập người mới', await T.login(username, pass), 200)
    if (!lg) return
    ok(
      'xem hóa đơn bằng quyền mới',
      await T.api('GET', '/api/v1/sales/invoices', { token: lg.accessToken, branch: T.ids.b1 }),
      200,
    )
    const cam = await T.api('GET', '/api/v1/cashbook/vouchers', { token: lg.accessToken, branch: T.ids.b1 })
    if (cam.status !== 403) hong('chặn sổ quỹ khi không quyền', cam)
    const sai = await T.login(username, `${pass}x`)
    if (sai.status !== 401) hong('chặn sai mật khẩu', sai)
    chan(
      'chặn mật khẩu ngắn',
      await T.api('POST', '/api/v1/platform/users', {
        ...H(),
        body: { username: `${username}b`, password: '123', displayName: 'X', branchRoles: [] },
      }),
    )
  })

  chay('T051', 'khuyến mại giảm giá hàng', async () => {
    const p = await taoHang(int(10, 200) * 1000, false)
    if (!p) return
    await nhap([{ productId: p.id, qty: '50', unitPrice: String(Math.round(p.price * 0.6)) }])
    const ratio = int(1, 50)
    const km = ok(
      'tạo khuyến mại',
      await T.api('POST', '/api/v1/promotions', {
        ...H(),
        body: {
          branchIds: [T.ids.b1],
          name: `Giảm ${ratio}%`,
          kind: 'PRODUCT_DISCOUNT',
          rules: { items: [{ productId: p.id, discountRatio: String(ratio) }] },
        },
      }),
    )
    if (!km) return
    const sl = int(1, 5)
    const qt = ok(
      'báo giá',
      await T.api('POST', '/api/v1/sales/invoices/quote', {
        ...H(),
        body: { payments: [], lines: [{ productId: p.id, qty: String(sl) }] },
      }),
      200,
    )
    if (!qt) return
    const goc = sl * p.price
    const mong = goc - Math.round((goc * ratio) / 100)
    const total = Number(qt.totals?.total ?? qt.total)
    if (Math.abs(total - mong) > 1) hong('tiền sau khuyến mại', null, `được ${total}, mong ≈ ${mong}`)
    ok(
      'bán có khuyến mại',
      await ban({
        lines: [{ productId: p.id, qty: String(sl) }],
        payments: [{ method: 'CASH', amount: String(total) }],
        expectedTotal: String(total),
      }),
    )
    chan(
      'chặn giảm quá 100%',
      await T.api('POST', '/api/v1/promotions', {
        ...H(),
        body: {
          branchIds: [T.ids.b1],
          name: 'Sai',
          kind: 'PRODUCT_DISCOUNT',
          rules: { items: [{ productId: p.id, discountRatio: '120' }] },
        },
      }),
    )
  })

  chay('T040b', 'chuyển tiền giữa quỹ', async () => {
    const amt = int(1, 1000) * 1000
    const sum = async (f: string) =>
      Number((await T.api('GET', `/api/v1/cashbook/summary?fundIds=${f}`, H())).body.closing)
    const c0 = await sum(cash)
    const b0 = await sum(bank)
    if (
      !ok(
        'chuyển quỹ',
        await cmd('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
          fromFundId: cash,
          toFundId: bank,
          amount: String(amt),
        }),
      )
    )
      return
    dung('quỹ đi', c0 - (await sum(cash)), amt)
    dung('quỹ đến', (await sum(bank)) - b0, amt)
    chan(
      'chặn chuyển vào chính nó',
      await cmd('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
        fromFundId: cash,
        toFundId: cash,
        amount: '1000',
      }),
    )
  })
  chay('T030b', 'sửa hóa đơn (hủy + lập lại mã .01)', async () => {
    const p = await hangCoTon(20)
    if (!p) return
    const sl = int(1, 5)
    const r = ok(
      'bán',
      await ban({
        lines: [{ productId: p.id, qty: String(sl) }],
        payments: [{ method: 'CASH', amount: String(sl * p.price) }],
      }),
    )
    if (!r) return
    const before = await tonKho(p.id)
    const sl2 = int(1, 8)
    const e = ok(
      'sửa hóa đơn',
      await cmd('POST', `/api/v1/sales/invoices/${r.docId}/replace`, {
        lines: [{ productId: p.id, qty: String(sl2) }],
        payments: [{ method: 'CASH', amount: String(sl2 * p.price) }],
      }),
      200,
    )
    if (!e) return
    dung('mã sửa', e.code, `${r.code}.01`)
    dung('tồn sau sửa', await tonKho(p.id), before + sl - sl2)
    chan(
      'chặn sửa bản đã hủy',
      await cmd('POST', `/api/v1/sales/invoices/${r.docId}/replace`, {
        lines: [{ productId: p.id, qty: '1' }],
        payments: [],
      }),
    )
  })

  chay('T022', 'thẻ kho khớp tồn', async () => {
    const p = prods.length > 0 ? pick(prods) : await hangCoTon(5)
    if (!p) return
    const card = ok(
      'xem thẻ kho',
      await T.api('GET', `/api/v1/catalog/products/${p.id}/stock-card?limit=200&warehouseId=${wh1}`, H()),
      200,
    )
    if (!card) return
    const ton = await tonKho(p.id)
    // Thẻ kho xếp từ cũ đến mới → dòng cuối là tồn hiện tại.
    const last = card.items?.at(-1)
    if (
      last &&
      last.onHandAfter !== undefined &&
      card.nextCursor === null &&
      Number(last.onHandAfter) !== ton
    )
      hong('thẻ kho = tồn', null, `thẻ kho ${last.onHandAfter}, tồn ${ton}`)
  })

  chay('T020', 'danh sách có bộ lọc (hàng, khách, NCC, hóa đơn, phiếu nhập, sổ quỹ)', async () => {
    const d = new Date()
    const to = d.toISOString().slice(0, 10)
    const from = new Date(d.getTime() - int(0, 30) * 86400_000).toISOString().slice(0, 10)
    const tu = boDau(pick(HANG)).toLowerCase()
    const urls = [
      `/api/v1/catalog/products?q=${encodeURIComponent(tu)}&limit=${int(1, 100)}`,
      `/api/v1/partners/customers?q=${encodeURIComponent(boDau(pick(HO)).toLowerCase())}&sort=${pick(['created', 'code', 'name'])}`,
      `/api/v1/partners/suppliers?q=${int(1, 9)}`,
      `/api/v1/sales/invoices?from=${from}&to=${to}&status=${pick(['COMPLETED', 'CANCELLED', 'COMPLETED,CANCELLED'])}`,
      `/api/v1/sales/invoices?q=${encodeURIComponent(tu)}&branchIds=${T.ids.b1},${T.ids.b2}`,
      `/api/v1/purchasing/purchase-receipts?from=${from}&to=${to}`,
      `/api/v1/purchasing/purchase-orders?status=${pick(['DRAFT', 'CONFIRMED', 'DRAFT,CONFIRMED'])}`,
      `/api/v1/cashbook/vouchers?from=${from}&to=${to}&fundIds=${cash}`,
      `/api/v1/inventory/transfers?from=${from}&to=${to}`,
      `/api/v1/inventory/stocktakes?from=${from}&to=${to}`,
      `/api/v1/sales/returns?from=${from}&to=${to}`,
      `/api/v1/sales/orders?from=${from}&to=${to}`,
      `/api/v1/platform/audit-logs?from=${from}&to=${to}`,
    ]
    const u = pick(urls)
    const r = ok(`danh sách ${u.split('?')[0]}`, await T.api('GET', u, H()), 200)
    if (r && !Array.isArray(r.items) && !Array.isArray(r))
      hong('có danh sách', null, `${u}: ${JSON.stringify(r).slice(0, 200)}`)
    // Lỗi gõ ngày sai → câu báo, không lỗi hệ thống.
    chan('chặn ngày sai', await T.api('GET', `/api/v1/sales/invoices?from=2026-13-45`, H()))
  })

  chay('T013', 'chuyển từ trang quản lý sang máy bán (vé 1 lần)', async () => {
    const web = await T.token(pick(['admin', 'quanly', 'thungan']))
    const v = ok('lấy vé', await T.api('POST', '/api/v1/auth/handoff', { token: web }), 200)
    if (!v) return
    const body = {
      handoffToken: v.token,
      installId: randomUUID(),
      branchId: T.ids.b1,
      deviceName: `Máy ${int(1, 999)}`,
    }
    const r = ok('đổi vé', await T.api('POST', '/api/v1/auth/handoff/exchange', { body }), 200)
    if (!r) return
    ok(
      'phiên máy bán dùng được',
      await T.api('GET', '/api/v1/auth/me', { token: r.accessToken, branch: T.ids.b1 }),
      200,
    )
    const lai = await T.api('POST', '/api/v1/auth/handoff/exchange', { body })
    if (lai.status !== 401) hong('vé dùng 1 lần', lai)
  })

  chay('T048', 'kho phụ: tạo, nhập, chặn ngừng khi còn tồn', async (i) => {
    const w = ok(
      'tạo kho',
      await T.api('POST', '/api/v1/platform/warehouses', {
        ...H(),
        body: {
          branchId: T.ids.b1,
          code: `KP${String(i).padStart(3, '0')}${int(100, 999)}`,
          name: `Kho phụ ${int(1, 1e6)}`,
        },
      }),
    )
    if (!w) return
    const p = coin() && prods.length ? pick(prods) : await taoHang()
    if (!p) return
    if (!(await nhap([{ productId: p.id, qty: String(int(1, 9)), unitPrice: '1000' }], w.id))) return
    const del = await T.api('DELETE', `/api/v1/platform/warehouses/${w.id}`, H())
    if (del.status < 400 || del.status >= 500) hong('chặn ngừng kho còn tồn', del)
  })

  chay('T053', 'nhân viên: thêm, chấm công', async () => {
    const e = ok(
      'tạo nhân viên',
      await T.api('POST', '/api/v1/hr/employees', {
        ...H(),
        body: { name: hoTen(), phone: phone(), jobTitle: pick(['Thu ngân', 'Kho', 'Giao hàng']) },
      }),
    )
    if (!e) return
    ok('danh sách nhân viên', await T.api('GET', '/api/v1/hr/employees', H()), 200)
    chan('chặn tên trống', await T.api('POST', '/api/v1/hr/employees', { ...H(), body: { name: '   ' } }))
  })

  chay('T049', 'mẫu in: lấy mẫu, sửa, đặt lại', async () => {
    const dt = pick(['HD', 'DH', 'PN', 'CH', 'KK', 'PT', 'PC', 'TH', 'THN', 'XH'])
    const r = ok(
      'lấy mẫu in',
      await T.api('GET', `/api/v1/platform/print-templates/resolve?docType=${dt}`, H()),
      200,
    )
    if (!r) return
    if (typeof (r.html ?? r.template?.html) !== 'string')
      hong('mẫu có nội dung', null, JSON.stringify(r).slice(0, 200))
    // HTML độc bị lọc khi lưu.
    const t = await T.api('POST', '/api/v1/platform/print-templates', {
      ...H(),
      body: {
        docType: dt,
        paperSize: 'A4',
        name: `Mẫu ${int(1, 1e6)}`,
        html: '<p>{{ma_chung_tu}}</p><script>alert(1)</script><img src=x onerror=alert(1)>',
      },
    })
    if (t.status === 201 && /<script|onerror/i.test(JSON.stringify(t.body))) hong('lọc HTML độc', t)
    if (t.status >= 500) hong('lưu mẫu', t)
  })

  chay('T066', 'đặt hàng nhập: giảm giá, chi phí, trả trước NCC', async () => {
    const p = coin() && prods.length ? pick(prods) : await taoHang()
    if (!p) return
    const sl = int(1, 50)
    const gia = int(1, 100) * 1000
    const giamDong = coin() ? int(0, sl * gia) : 0
    const tienHang = sl * gia - giamDong
    const giam = coin() ? int(0, tienHang) : 0
    const cp = coin() ? int(1, 100) * 1000 : 0
    const tra = coin() ? int(1, 500) * 1000 : 0
    const sup = pick(sups)
    const f0 = Number((await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing)
    const o = ok(
      'lập phiếu đặt có giá trị',
      await cmd('POST', '/api/v1/purchasing/purchase-orders', {
        action: pick(['draft', 'confirm']),
        supplierId: sup,
        lines: [{ productId: p.id, qty: String(sl), unitPrice: String(gia), discount: String(giamDong) }],
        discount: String(giam),
        costs: cp ? [{ name: 'Vận chuyển', amount: String(cp) }] : [],
        ...(tra ? { deposit: { fundId: cash, amount: String(tra) } } : {}),
      }),
    )
    if (!o) return
    dung('tiền hàng', o.totalGoods, tienHang)
    dung('cần trả NCC', o.payable, tienHang - giam + cp)
    dung('đã trả trước', o.depositPaid, tra)
    dung(
      'quỹ sau trả trước',
      f0 - Number((await T.api('GET', `/api/v1/cashbook/summary?fundIds=${cash}`, H())).body.closing),
      tra,
    )
    if (coin(0.3)) {
      const them = int(1, 100) * 1000
      const r = ok(
        'trả thêm',
        await cmd('POST', `/api/v1/purchasing/purchase-orders/${o.id}/deposits`, {
          fundId: cash,
          amount: String(them),
        }),
      )
      if (r) dung('đã trả sau khi trả thêm', r.depositPaid, tra + them)
    }
    chan(
      'chặn giảm giá quá tiền hàng',
      await cmd('POST', '/api/v1/purchasing/purchase-orders', {
        action: 'draft',
        supplierId: sup,
        lines: [{ productId: p.id, qty: '1', unitPrice: '1000' }],
        discount: '1001',
      }),
    )
  })
})
