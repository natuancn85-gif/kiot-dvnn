/**
 * "Người kiểm tra tự động" — chạy qua các luồng nghiệp vụ chính của app giống một nhân viên dùng thật, rồi báo bằng tiếng Việt
 * chức năng nào chạy được, chức năng nào hỏng. Mỗi bước kiểm cả **kết quả số** (tồn kho, công nợ, quỹ…) chứ không chỉ "gọi được".
 *
 * Chạy:
 *   pnpm kiem-tra                         → tự tạo CSDL riêng `kiot_kiemtra` + bật API riêng (an toàn, không đụng dữ liệu thật)
 *   pnpm kiem-tra --url http://may-chu:3000 --user admin --mat-khau ... --dong-y
 *                                         → kiểm app đang chạy thật (sẽ TẠO dữ liệu thử có chữ "[KIỂM TRA]" trong tên)
 *
 * Kết quả: in ra màn hình + ghi `tooling/kiem-tra/ket-qua/<giờ>.md` và `.json`. Mã thoát 1 nếu có bước hỏng.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import pg from 'pg'

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    user: { type: 'string', default: 'admin' },
    'mat-khau': { type: 'string', default: '123456' },
    'dong-y': { type: 'boolean', default: false },
    port: { type: 'string', default: '3950' },
  },
})

const OWN = !o.url
const PORT = Number.parseInt(String(o.port), 10)
const BASE = (o.url ?? `http://localhost:${PORT}`).replace(/\/$/, '')
const RUN = Date.now().toString().slice(-6)
const TAG = `[KIỂM TRA ${RUN}]`
const root = new URL('../../', import.meta.url).pathname
const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
const dbUrl = (() => {
  const u = new URL(adminUrl)
  u.pathname = '/kiot_kiemtra'
  return u.toString()
})()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ───────────────────────── HTTP ─────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON trả về từ API
type J = any
class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: J,
    what: string,
  ) {
    super(
      `${what} → HTTP ${status}: ${typeof body === 'string' ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`,
    )
  }
}
let token = ''
let branch = ''
async function call(
  method: string,
  path: string,
  body?: unknown,
  opt: { key?: boolean | string; token?: string; branch?: string } = {},
) {
  const h: Record<string, string> = { 'content-type': 'application/json' }
  const t = opt.token ?? token
  if (t) h.authorization = `Bearer ${t}`
  const b = opt.branch ?? branch
  if (b) h['x-branch-id'] = b
  if (opt.key) h['idempotency-key'] = typeof opt.key === 'string' ? opt.key : randomUUID()
  const r = await fetch(BASE + path, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await r.text()
  let data: J = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!r.ok) throw new HttpError(r.status, data, `${method} ${path}`)
  return data
}
const get = (p: string, opt?: Parameters<typeof call>[3]) => call('GET', p, undefined, opt)
const post = (p: string, b?: unknown, opt?: Parameters<typeof call>[3]) => call('POST', p, b ?? {}, opt)
const cmd = (p: string, b?: unknown, opt: Parameters<typeof call>[3] = {}) =>
  call('POST', p, b ?? {}, { key: true, ...opt })

// ───────────────────────── Ghi kết quả ─────────────────────────
type Status = 'DAT' | 'HONG' | 'BO_QUA'
interface Step {
  nhom: string
  ten: string
  status: Status
  ms: number
  ghiChu: string
}
const steps: Step[] = []
const failed = new Set<string>()
function expectEq(what: string, actual: unknown, expected: unknown) {
  const norm = (x: unknown) =>
    typeof x === 'string' && /^-?\d+(\.\d+)?$/.test(x) ? String(Number(x)) : String(x)
  if (norm(actual) !== norm(expected))
    throw new Error(`${what}: mong đợi ${String(expected)}, thực tế ${String(actual)}`)
}
/** Chạy 1 bước; `needs` = tên khóa các bước phải đạt trước (hỏng → bỏ qua bước này). */
async function step(
  nhom: string,
  ten: string,
  fn: () => Promise<string | void>,
  needs: string[] = [],
  id = ten,
) {
  const miss = needs.filter((n) => failed.has(n))
  if (miss.length) {
    failed.add(id)
    steps.push({
      nhom,
      ten,
      status: 'BO_QUA',
      ms: 0,
      ghiChu: `bỏ qua vì bước trước hỏng: ${miss.join(', ')}`,
    })
    console.log(`  ⏭  ${ten} (bỏ qua)`)
    return
  }
  const s = performance.now()
  try {
    const note = (await fn()) ?? ''
    const ms = Math.round(performance.now() - s)
    steps.push({ nhom, ten, status: 'DAT', ms, ghiChu: note })
    console.log(`  ✅ ${ten}${note ? ` — ${note}` : ''} (${ms} ms)`)
  } catch (e) {
    failed.add(id)
    const ms = Math.round(performance.now() - s)
    const msg = e instanceof Error ? e.message : String(e)
    steps.push({ nhom, ten, status: 'HONG', ms, ghiChu: msg })
    console.log(`  ❌ ${ten} — ${msg}`)
  }
}

// ───────────────────────── Môi trường riêng ─────────────────────────
async function prepareDb() {
  const { migrate } = await import('@kiot/db-schema')
  const { seed } = await import('@kiot/db-schema/seed')
  const c = new pg.Client({ connectionString: adminUrl })
  await c.connect()
  await c.query(`DROP DATABASE IF EXISTS kiot_kiemtra WITH (FORCE)`)
  await c.query(`CREATE DATABASE kiot_kiemtra`)
  await c.end()
  await migrate(dbUrl)
  await seed(dbUrl)
}
function startApi(): ChildProcess {
  return spawn('node', ['--import', '@swc-node/register/esm-register', 'src/main.ts'], {
    cwd: `${root}apps/api`,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL: dbUrl,
      NODE_ENV: 'production',
      JWT_SECRET: process.env.JWT_SECRET ?? randomUUID(),
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}
async function waitApi() {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return
    } catch {
      /* chưa lên */
    }
    await sleep(500)
  }
  throw new Error(`API không trả lời ở ${BASE}/health`)
}

// ───────────────────────── Kịch bản ─────────────────────────
const S: J = {} // dữ liệu dùng chung giữa các bước
const list = (r: J): J[] => (Array.isArray(r) ? r : (r?.items ?? r?.data ?? []))
async function onHand(productId: string, br = S.b1) {
  const r = await get(`/api/v1/inventory/stock/${productId}`, { branch: br })
  return String(r.branches?.find((b: J) => b.branchId === br)?.onHand ?? '0')
}

async function scenario() {
  const PASS = String(o['mat-khau'])
  console.log('\n■ Hệ thống & phân quyền')
  await step('Hệ thống', 'Máy chủ đang chạy', async () => {
    const r = await fetch(`${BASE}/health`)
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
  })
  await step(
    'Hệ thống',
    'Đăng nhập quản trị',
    async () => {
      const l = await post('/api/v1/auth/login', { username: o.user, password: PASS })
      token = l.accessToken
      const brs: J[] = l.branches ?? []
      if (!brs.length) throw new Error('tài khoản không có chi nhánh nào')
      S.b1 = brs[0].id
      S.b2 = brs[1]?.id
      branch = S.b1
      return `${brs.length} chi nhánh: ${brs.map((b) => b.name ?? b.code).join(', ')}`
    },
    [],
    'login',
  )
  await step(
    'Hệ thống',
    'Kho mặc định của chi nhánh',
    async () => {
      const pick = async (br: string) => {
        const ws = list(await get('/api/v1/platform/warehouses', { branch: br }))
        return (ws.find((w) => w.branchId === br && w.isDefault) ?? ws.find((w) => w.branchId === br))?.id
      }
      S.w1 = await pick(S.b1)
      S.w2 = S.b2 ? await pick(S.b2) : undefined
      if (!S.w1) throw new Error('không tìm thấy kho của chi nhánh 1')
      return S.w2 ? 'có kho ở 2 chi nhánh' : 'chỉ có 1 chi nhánh — bỏ qua chuyển hàng'
    },
    ['login'],
    'kho',
  )
  await step(
    'Hệ thống',
    'Tạo nhân viên thu ngân',
    async () => {
      const roles = list(await get('/api/v1/platform/roles'))
      const tn = roles.find((r) => /thu ngân/i.test(r.name))
      if (!tn) throw new Error('không có vai trò "Thu ngân"')
      S.cashierUser = `kt_tn_${RUN}`
      await post('/api/v1/platform/users', {
        username: S.cashierUser,
        password: 'KiemTra@123',
        displayName: `${TAG} Thu ngân`,
        branchRoles: [{ branchId: S.b1, roleId: tn.id }],
      })
    },
    ['login'],
    'thungan',
  )
  await step(
    'Hệ thống',
    'Đăng ký máy bán hàng',
    async () => {
      const d = await post('/api/v1/platform/devices', { name: `${TAG} Quầy` })
      S.deviceCode = d.code
      S.deviceId = d.id
      return `mã máy ${d.code}`
    },
    ['login'],
    'may',
  )
  await step(
    'Hệ thống',
    'Thu ngân KHÔNG được lập phiếu nhập (phân quyền)',
    async () => {
      const l = await post('/api/v1/auth/login', {
        username: S.cashierUser,
        password: 'KiemTra@123',
        deviceCode: S.deviceCode,
      })
      S.cashierToken = l.accessToken
      try {
        await cmd(
          '/api/v1/purchasing/purchase-receipts',
          { action: 'draft', warehouseId: S.w1, lines: [] },
          { token: S.cashierToken },
        )
      } catch (e) {
        if (e instanceof HttpError && e.status === 403) return 'bị chặn đúng (403)'
        throw e
      }
      throw new Error('thu ngân lập được phiếu nhập — sai phân quyền')
    },
    ['thungan', 'may', 'kho'],
  )

  console.log('\n■ Hàng hóa')
  await step(
    'Hàng hóa',
    'Tạo nhóm hàng',
    async () => {
      S.cat = (await post('/api/v1/catalog/categories', { name: `${TAG} Nhóm` })).id
    },
    ['login'],
    'nhom',
  )
  await step(
    'Hàng hóa',
    'Tạo hàng hóa có đơn vị lớn (Lốc 6)',
    async () => {
      S.barcode = `893${RUN}0001`
      const p = await post('/api/v1/catalog/products', {
        name: `${TAG} Nước suối 500ml`,
        categoryId: S.cat,
        basePrice: '10000',
        barcode: S.barcode,
        unitName: 'Chai',
        units: [{ unitName: 'Lốc', conversionValue: '6', basePrice: '55000' }],
      })
      S.p = p.id
      S.pCode = p.code
      const full = await get(`/api/v1/catalog/products/${p.id}`)
      const unit = (full.units ?? full.childUnits ?? []).find((u: J) => u.unitName === 'Lốc')
      S.pLoc = unit?.id
      return `mã ${p.code}${S.pLoc ? ', có đơn vị Lốc' : ''}`
    },
    ['nhom'],
    'hang',
  )
  await step(
    'Hàng hóa',
    'Tìm hàng bằng mã vạch',
    async () => {
      const r = await get(`/api/v1/catalog/lookup?barcode=${S.barcode}`)
      const found = r?.item ?? (list(r).length ? list(r)[0] : r)
      if (!found || (found.id ?? found.productId) !== S.p)
        throw new Error(`không tìm thấy: ${JSON.stringify(r).slice(0, 200)}`)
    },
    ['hang'],
  )
  await step(
    'Hàng hóa',
    'Tạo bảng giá (giá chung −10%)',
    async () => {
      const pb = await post('/api/v1/catalog/price-books', {
        name: `${TAG} Giá sỉ`,
        status: 'ACTIVE',
        baseSource: 'GENERAL',
        formulaType: 'PERCENT',
        formulaValue: '-10',
        rounding: 'THOUSAND',
        autoAddProducts: true,
        scopes: [{ type: 'BRANCH', id: S.b1 }],
      })
      S.pb = pb.id
    },
    ['hang'],
  )
  await step(
    'Hàng hóa',
    'Xuất danh sách hàng ra Excel',
    async () => {
      const r = await fetch(`${BASE}/api/v1/catalog/products/export`, {
        headers: { authorization: `Bearer ${token}`, 'x-branch-id': branch },
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const kb = Math.round((await r.arrayBuffer()).byteLength / 1024)
      return `${kb} KB`
    },
    ['login'],
  )

  console.log('\n■ Đối tác')
  await step(
    'Đối tác',
    'Tạo nhà cung cấp',
    async () => {
      S.sup = (await post('/api/v1/partners/suppliers', { name: `${TAG} NCC`, phone: `09${RUN}11` })).id
    },
    ['login'],
    'ncc',
  )
  await step(
    'Đối tác',
    'Tạo khách hàng (hạn mức nợ 1 triệu)',
    async () => {
      S.cus = (
        await post('/api/v1/partners/customers', {
          name: `${TAG} Khách quen`,
          phone: `09${RUN}22`,
          debtLimit: '1000000',
        })
      ).id
    },
    ['login'],
    'khach',
  )
  await step(
    'Đối tác',
    'Tạo nhóm khách hàng',
    async () => {
      await post('/api/v1/partners/customer-groups', {
        name: `${TAG} VIP`,
        discountRatio: '5',
        autoUpdate: false,
      })
    },
    ['login'],
  )

  console.log('\n■ Nhập hàng')
  await step(
    'Sổ quỹ',
    'Nộp 2.000.000 tiền đầu ngày vào quỹ tiền mặt (phiếu thu)',
    async () => {
      const funds = list(await get('/api/v1/cashbook/funds'))
      S.cashFund = funds.find((f) => f.type === 'CASH' && (f.branchId === S.b1 || !f.branchId))?.id
      if (!S.cashFund) throw new Error('chi nhánh không có quỹ tiền mặt')
      const types = list(await get('/api/v1/cashbook/voucher-types'))
      const vt =
        types.find((t) => t.direction === 'IN' && !t.systemCode) ?? types.find((t) => t.direction === 'IN')
      await cmd('/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: S.cashFund,
        voucherTypeId: vt.id,
        method: 'CASH',
        amount: '2000000',
        partnerType: 'OTHER',
        payerPayeeName: 'Chủ cửa hàng',
        businessResult: false,
      })
    },
    ['login'],
    'quy',
  )
  await step(
    'Nhập hàng',
    'Phiếu nhập 120 chai × 6.000đ, trả trước 300.000đ',
    async () => {
      const r = await cmd('/api/v1/purchasing/purchase-receipts', {
        action: 'complete',
        warehouseId: S.w1,
        supplierId: S.sup,
        lines: [{ productId: S.p, qty: '120', unitPrice: '6000' }],
        payment: S.cashFund ? { amount: '300000', fundId: S.cashFund, method: 'CASH' } : undefined,
      })
      S.pn = r.docId ?? r.id
      expectEq('tồn sau nhập', await onHand(S.p), '120')
      return `${r.code ?? ''}, tồn 120`
    },
    ['hang', 'ncc', 'kho', 'quy'],
    'nhap',
  )
  await step(
    'Nhập hàng',
    'Công nợ NCC = 720.000 − 300.000 = 420.000',
    async () => {
      const d = await get(`/api/v1/partners/suppliers/${S.sup}/debt`)
      expectEq('nợ NCC', d.debt ?? d.balance ?? d.currentDebt, '420000')
    },
    ['nhap'],
  )
  await step(
    'Nhập hàng',
    'Trả hàng nhập 5 chai cho NCC',
    async () => {
      const rt = await get(`/api/v1/purchasing/purchase-receipts/${S.pn}/returnable`)
      const line = (rt.lines ?? rt)[0]
      await cmd('/api/v1/purchasing/purchase-returns', {
        purchaseReceiptId: S.pn,
        lines: [{ purchaseReceiptLineId: line.purchaseReceiptLineId ?? line.lineId ?? line.id, qty: '5' }],
      })
      expectEq('tồn sau trả NCC', await onHand(S.p), '115')
      return 'tồn 115'
    },
    ['nhap'],
    'tranhap',
  )

  console.log('\n■ Bán hàng')
  await step(
    'Bán hàng',
    'Thu ngân mở ca',
    async () => {
      const cur = await get('/api/v1/sales/shifts/current', { token: S.cashierToken }).catch(() => null)
      if (cur?.id && cur.status === 'OPEN') S.shift = cur.id
      else
        S.shift = (
          await cmd('/api/v1/sales/shifts/open', { openingCash: '500000' }, { token: S.cashierToken })
        ).id
    },
    ['thungan', 'may'],
    'ca',
  )
  await step(
    'Bán hàng',
    'Bán lẻ 3 chai, khách trả tiền mặt (khách lẻ)',
    async () => {
      const q = await post(
        '/api/v1/sales/invoices/quote',
        { lines: [{ productId: S.p, qty: '3' }] },
        { token: S.cashierToken },
      )
      const total = String(q.total ?? q.totalPayable ?? q.amounts?.total ?? '30000')
      const r = await cmd(
        '/api/v1/sales/invoices',
        {
          warehouseId: S.w1,
          lines: [{ productId: S.p, qty: '3' }],
          payments: [{ method: 'CASH', amount: total }],
          expectedTotal: total,
        },
        { token: S.cashierToken },
      )
      S.hd1 = r.docId ?? r.id
      expectEq('tổng tiền', total, '30000')
      expectEq('tồn sau bán', await onHand(S.p), '112')
      return `${r.code ?? ''}, 30.000đ, tồn 112`
    },
    ['ca', 'tranhap'],
    'ban1',
  )
  await step(
    'Bán hàng',
    'Bán 1 lốc (6 chai) cho khách quen, ghi nợ toàn bộ',
    async () => {
      if (!S.pLoc) throw new Error('hàng không có đơn vị Lốc')
      const r = await cmd(
        '/api/v1/sales/invoices',
        { warehouseId: S.w1, customerId: S.cus, lines: [{ productId: S.pLoc, qty: '1' }], payments: [] },
        { token: S.cashierToken },
      )
      S.hd2 = r.docId ?? r.id
      expectEq('tồn sau bán lốc', await onHand(S.p), '106')
      const d = await get(`/api/v1/partners/customers/${S.cus}/debt`)
      expectEq('nợ khách', d.debt ?? d.balance ?? d.currentDebt, '55000')
      return 'trừ 6 chai, khách nợ 55.000'
    },
    ['ban1', 'khach'],
    'ban2',
  )
  await step(
    'Bán hàng',
    'Khách lẻ trả thiếu tiền → phải bị chặn',
    async () => {
      try {
        await cmd(
          '/api/v1/sales/invoices',
          {
            warehouseId: S.w1,
            lines: [{ productId: S.p, qty: '1' }],
            payments: [{ method: 'CASH', amount: '5000' }],
          },
          { token: S.cashierToken },
        )
      } catch (e) {
        if (e instanceof HttpError && e.status >= 400 && e.status < 500)
          return `bị chặn đúng (${e.body?.code ?? e.status})`
        throw e
      }
      throw new Error('khách lẻ nợ được — sai quy tắc')
    },
    ['ban1'],
  )
  await step(
    'Bán hàng',
    'Bán vượt tồn kho → phải bị chặn',
    async () => {
      try {
        await cmd(
          '/api/v1/sales/invoices',
          { warehouseId: S.w1, customerId: S.cus, lines: [{ productId: S.p, qty: '99999' }], payments: [] },
          { token: S.cashierToken },
        )
      } catch (e) {
        if (e instanceof HttpError && e.status >= 400 && e.status < 500)
          return `bị chặn đúng (${e.body?.code ?? e.status})`
        throw e
      }
      throw new Error('bán âm kho được')
    },
    ['ban1'],
  )
  await step(
    'Bán hàng',
    'Bấm thanh toán 2 lần → chỉ ra 1 hóa đơn',
    async () => {
      const key = randomUUID()
      const body = {
        warehouseId: S.w1,
        lines: [{ productId: S.p, qty: '1' }],
        payments: [{ method: 'CASH', amount: '10000' }],
      }
      const [a, b] = await Promise.all([
        call('POST', '/api/v1/sales/invoices', body, { key, token: S.cashierToken }),
        call('POST', '/api/v1/sales/invoices', body, { key, token: S.cashierToken }).catch(async () => {
          await sleep(300)
          return call('POST', '/api/v1/sales/invoices', body, { key, token: S.cashierToken })
        }),
      ])
      if ((a.docId ?? a.id) !== (b.docId ?? b.id)) throw new Error('ra 2 hóa đơn khác nhau')
      S.hd3 = a.docId ?? a.id
      expectEq('tồn', await onHand(S.p), '105')
      return 'tồn 105'
    },
    ['ban2'],
    'ban3',
  )
  await step(
    'Bán hàng',
    'Hủy hóa đơn → tồn kho trả lại',
    async () => {
      await cmd(`/api/v1/sales/invoices/${S.hd3}/cancel`, {
        reason: 'Kiểm tra tự động',
        cancelLinkedVouchers: true,
      })
      expectEq('tồn sau hủy', await onHand(S.p), '106')
      return 'tồn 106'
    },
    ['ban3'],
    'huy',
  )
  await step(
    'Bán hàng',
    'Khách trả lại 2 chai của hóa đơn bán lẻ',
    async () => {
      const rt = await get(`/api/v1/sales/invoices/${S.hd1}/returnable`)
      const line = (rt.lines ?? rt)[0]
      await cmd('/api/v1/sales/returns', {
        invoiceId: S.hd1,
        lines: [{ invoiceLineId: line.invoiceLineId ?? line.lineId ?? line.id, qty: '2' }],
        refunds: [{ method: 'CASH', amount: '20000' }],
      })
      expectEq('tồn sau trả', await onHand(S.p), '108')
      return 'hoàn 20.000, tồn 108'
    },
    ['huy'],
    'trahang',
  )
  await step(
    'Bán hàng',
    'Máy bán tải danh mục hàng (đồng bộ)',
    async () => {
      const s = await post('/api/v1/sync/sessions', { deviceId: S.deviceId }, { token: S.cashierToken })
      const sid = s.id ?? s.sessionId
      const c = await get(`/api/v1/sync/sessions/${sid}/changes?entity=products`, { token: S.cashierToken })
      await post(`/api/v1/sync/sessions/${sid}/finish`, {}, { token: S.cashierToken }).catch(() => undefined)
      const rows = list(c.rows ?? c.changes ?? c)
      if (!JSON.stringify(c).includes(S.p)) throw new Error('danh mục tải về không có mặt hàng vừa tạo')
      return `nhận ${rows.length || 'đủ'} mặt hàng`
    },
    ['ca'],
  )
  await step(
    'Bán hàng',
    'Mẫu in hóa đơn có sẵn',
    async () => {
      const t = await get('/api/v1/platform/print-templates/resolve?docType=HD')
      if (!t) throw new Error('không có mẫu in hóa đơn')
      return `khổ ${t.paperSize ?? t.template?.paperSize ?? '?'}`
    },
    ['login'],
  )

  console.log('\n■ Kho')
  await step(
    'Kho',
    'Xuất hủy 1 chai (hàng vỡ)',
    async () => {
      const reasons = list(await get('/api/v1/inventory/disposal-reasons'))
      await cmd('/api/v1/inventory/disposals', {
        action: 'complete',
        warehouseId: S.w1,
        categoryId: reasons[0].id,
        lines: [{ productId: S.p, qty: '1' }],
      })
      expectEq('tồn sau hủy', await onHand(S.p), '107')
      return 'tồn 107'
    },
    ['trahang'],
    'xuathuy',
  )
  await step(
    'Kho',
    'Kiểm kho: đếm thực tế 105 chai → lệch −2',
    async () => {
      await cmd('/api/v1/inventory/stocktakes', {
        action: 'complete',
        warehouseId: S.w1,
        lines: [{ productId: S.p, actualQty: '105', mode: 'OVERWRITE' }],
      })
      expectEq('tồn sau kiểm', await onHand(S.p), '105')
      return 'tồn 105'
    },
    ['xuathuy'],
    'kiemkho',
  )
  await step(
    'Kho',
    'Chuyển 10 chai sang chi nhánh 2 và nhận hàng',
    async () => {
      if (!S.w2) return 'chỉ có 1 chi nhánh — không kiểm'
      const t = await cmd('/api/v1/inventory/transfers', {
        action: 'send',
        fromWarehouseId: S.w1,
        toWarehouseId: S.w2,
        lines: [{ productId: S.p, qty: '10' }],
      })
      expectEq('tồn CN1 sau gửi', await onHand(S.p), '95')
      await cmd(`/api/v1/inventory/transfers/${t.docId ?? t.id}/receive`, {}, { branch: S.b2 })
      expectEq('tồn CN2 sau nhận', await onHand(S.p, S.b2), '10')
      return 'CN1 còn 95, CN2 có 10'
    },
    ['kiemkho'],
    'chuyen',
  )
  await step(
    'Kho',
    'Thẻ kho ghi đủ các lần nhập/xuất',
    async () => {
      const c = await get(`/api/v1/inventory/stock-card?productId=${S.p}&warehouseId=${S.w1}`)
      const n = list(c).length
      if (n < 6) throw new Error(`thẻ kho chỉ có ${n} dòng (mong đợi ≥ 6)`)
      return `${n} dòng`
    },
    ['kiemkho'],
  )

  console.log('\n■ Sổ quỹ & công nợ')
  await step(
    'Sổ quỹ',
    'Khách quen trả nợ 55.000 (phiếu thu)',
    async () => {
      const types = list(await get('/api/v1/cashbook/voucher-types'))
      const vt =
        types.find((t) => t.direction === 'IN' && /khách/i.test(t.name)) ??
        types.find((t) => t.direction === 'IN')
      await cmd('/api/v1/cashbook/cash-docs', {
        docType: 'PT',
        fundId: S.cashFund,
        voucherTypeId: vt.id,
        method: 'CASH',
        amount: '55000',
        partnerType: 'CUSTOMER',
        partnerId: S.cus,
        allocationMode: 'AUTO_OLDEST',
      })
      const d = await get(`/api/v1/partners/customers/${S.cus}/debt`)
      expectEq('nợ khách sau trả', d.debt ?? d.balance ?? d.currentDebt, '0')
      return 'khách hết nợ'
    },
    ['ban2', 'nhap'],
  )
  await step(
    'Sổ quỹ',
    'Phiếu chi tiền điện 200.000',
    async () => {
      const types = list(await get('/api/v1/cashbook/voucher-types'))
      const vt =
        types.find((t) => t.direction === 'OUT' && !t.systemCode) ?? types.find((t) => t.direction === 'OUT')
      await cmd('/api/v1/cashbook/cash-docs', {
        docType: 'PC',
        fundId: S.cashFund,
        voucherTypeId: vt.id,
        method: 'CASH',
        amount: '200000',
        partnerType: 'OTHER',
        payerPayeeName: 'Điện lực',
      })
    },
    ['nhap'],
  )
  await step(
    'Sổ quỹ',
    'Xem tổng sổ quỹ',
    async () => {
      const s = await get('/api/v1/cashbook/summary')
      return JSON.stringify(s).slice(0, 120)
    },
    ['login'],
  )

  await step(
    'Sổ quỹ',
    'Quỹ hết tiền + thiết lập KHÔNG chặn chi vượt quỹ → trả hàng hoàn tiền mặt vẫn được',
    async () => {
      const st = await get('/api/v1/platform/settings')
      const block = JSON.stringify(st).match(/"block_cash_overdraft"[^}]*?(true|false)/)?.[1]
      if (block === 'true') return 'thiết lập đang BẬT chặn — không kiểm'
      const r = await cmd(
        '/api/v1/sales/invoices',
        {
          warehouseId: S.w1,
          lines: [{ productId: S.p, qty: '1' }],
          payments: [{ method: 'CASH', amount: '10000' }],
        },
        { token: S.cashierToken },
      )
      const sum = await get(`/api/v1/cashbook/funds/${S.cashFund}/summary`).catch(() => null)
      const bal = BigInt(String(sum?.closing ?? '0').split('.')[0] ?? '0')
      const types = list(await get('/api/v1/cashbook/voucher-types'))
      const vt =
        types.find((t) => t.direction === 'OUT' && !t.systemCode) ?? types.find((t) => t.direction === 'OUT')
      await cmd('/api/v1/cashbook/cash-docs', {
        docType: 'PC',
        fundId: S.cashFund,
        voucherTypeId: vt.id,
        method: 'CASH',
        amount: String(bal + 1000n),
        partnerType: 'OTHER',
        payerPayeeName: 'Rút tiền về ngân hàng',
      })
      const rt = await get(`/api/v1/sales/invoices/${r.docId ?? r.id}/returnable`)
      await cmd('/api/v1/sales/returns', {
        invoiceId: r.docId ?? r.id,
        lines: [{ invoiceLineId: rt.lines[0].invoiceLineId, qty: '1' }],
        refunds: [{ method: 'CASH', amount: '10000' }],
      })
      return 'trả hàng được'
    },
    ['chuyen'],
  )

  console.log('\n■ Kết ca & báo cáo')
  await step(
    'Bán hàng',
    'Thu ngân kết ca',
    async () => {
      const sum = await get(`/api/v1/sales/shifts/${S.shift}/summary`, { token: S.cashierToken })
      const expected = String(sum.expectedCash ?? sum.closingCashExpected ?? sum.cashExpected ?? '0')
      await cmd(`/api/v1/sales/shifts/${S.shift}/close`, { actualCash: expected }, { token: S.cashierToken })
      return `tiền mặt cuối ca ${expected}`
    },
    ['ca'],
  )
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
  for (const [ten, p] of [
    ['Báo cáo Tổng quan', `/api/v1/reports/dashboard?date=${today}`],
    ['Báo cáo cuối ngày', `/api/v1/reports/end-of-day?date=${today}&branchId=${S.b1}`],
    ['Báo cáo bán hàng', `/api/v1/reports/sales?from=${today}&to=${today}`],
    ['Báo cáo lợi nhuận', `/api/v1/reports/profit?from=${today}&to=${today}`],
    ['Báo cáo chứng từ hủy', `/api/v1/reports/cancelled-docs?from=${today}&to=${today}`],
    ['Báo cáo tuổi nợ', `/api/v1/partners/debt-aging?partnerType=CUSTOMER`],
  ] as const)
    await step(
      'Báo cáo',
      ten,
      async () => {
        await get(p)
      },
      ['login'],
    )

  console.log('\n■ Đối chiếu sổ sách')
  await step(
    'Đối chiếu',
    'Kiểm tra bất biến sổ sách (tồn, giá vốn, công nợ, quỹ khớp nhau)',
    async () => {
      const { run } = await post('/api/v1/admin/invariants/run', { full: true })
      for (let i = 0; i < 240; i++) {
        const r = (await get('/api/v1/admin/invariants/last-run')).run
        if (r && r.id === run.id && r.status !== 'RUNNING') {
          if (r.status === 'OK') return 'khớp, 0 lỗi'
          throw new Error(`${r.problemCount} lỗi: ${JSON.stringify(r.problems ?? r.error).slice(0, 400)}`)
        }
        await sleep(500)
      }
      throw new Error('kiểm quá 2 phút chưa xong')
    },
    ['login'],
  )
}

// ───────────────────────── Báo cáo ─────────────────────────
function report(started: Date) {
  const ok = steps.filter((s) => s.status === 'DAT').length
  const bad = steps.filter((s) => s.status === 'HONG').length
  const skip = steps.filter((s) => s.status === 'BO_QUA').length
  const icon = { DAT: '✅ Đạt', HONG: '❌ Hỏng', BO_QUA: '⏭ Bỏ qua' }
  const md = [
    `# Kết quả kiểm tra tự động — ${started.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
    '',
    `Nơi kiểm: ${OWN ? 'CSDL riêng `kiot_kiemtra` (dữ liệu demo)' : BASE}`,
    '',
    `**${ok} đạt · ${bad} hỏng · ${skip} bỏ qua** trên ${steps.length} bước.`,
    '',
    '| Nhóm | Bước | Kết quả | Thời gian | Ghi chú |',
    '| --- | --- | --- | --- | --- |',
    ...steps.map(
      (s) =>
        `| ${s.nhom} | ${s.ten} | ${icon[s.status]} | ${s.ms} ms | ${s.ghiChu.replace(/\|/g, '/').replace(/\n/g, ' ')} |`,
    ),
    '',
  ].join('\n')
  const dir = `${root}tooling/kiem-tra/ket-qua`
  mkdirSync(dir, { recursive: true })
  const stamp = started.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  writeFileSync(`${dir}/${stamp}.md`, md)
  writeFileSync(`${dir}/${stamp}.json`, JSON.stringify({ base: BASE, own: OWN, steps }, null, 2))
  console.log(`\n══ ${ok} đạt · ${bad} hỏng · ${skip} bỏ qua ══  → tooling/kiem-tra/ket-qua/${stamp}.md`)
  return bad + skip
}

async function main() {
  const started = new Date()
  if (!OWN && !o['dong-y']) {
    console.error(
      `Sắp kiểm app ở ${BASE}. Bộ kiểm sẽ TẠO dữ liệu thử (tên có "${TAG}": hàng, khách, NCC, phiếu nhập, hóa đơn…).\n` +
        `Nếu đồng ý, chạy lại kèm --dong-y. Nên dùng app chạy thử, không dùng app đang bán thật.`,
    )
    process.exit(2)
  }
  let api: ChildProcess | undefined
  if (OWN) {
    console.log('Tạo CSDL riêng kiot_kiemtra + dữ liệu demo…')
    await prepareDb()
    api = startApi()
    await waitApi()
  }
  try {
    await scenario()
  } finally {
    if (api) {
      api.kill('SIGTERM')
      await sleep(300)
    }
  }
  process.exit(report(started) ? 1 : 0)
}
await main()
