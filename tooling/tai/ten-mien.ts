/**
 * Thử nhiều tài khoản qua địa chỉ thật (trycloudflare / tên miền) — kế hoạch chủ dự án duyệt 03/12/2026.
 *
 * 10 tài khoản thử `tt01`…`tt10` (6 thu ngân, 2 kho, 1 kế toán, 1 quản lý) cùng làm mọi loại chứng từ trên 2 chi nhánh đầu,
 * công cụ tự ghi lại từng chứng từ thành công để TỰ TÍNH tồn kho, quỹ, công nợ rồi so với số app báo; cuối cùng chạy
 * "Kiểm tra số liệu" toàn bộ (tài khoản chủ). Chỉ dùng API (không đọc CSDL) → chạy được từ bất cứ đâu vào được địa chỉ.
 *
 * Chạy:
 *   pnpm exec tsx tooling/tai/ten-mien.ts --base https://<địa-chỉ-quản-lý> --buoc A,B,C          (mật khẩu chủ: biến KIOT_ADMIN_PASS)
 *   pnpm exec tsx tooling/tai/ten-mien.ts --tu-dung --hoa-don 120 --phut 2                       (tự dựng CSDL + API trên máy này để thử công cụ)
 * Bước: A = thử nhỏ mỗi loại chứng từ · B = chạy chính (--hoa-don trong --phut) · C = tình huống khó · D = tìm ngưỡng (--nguoi-ao 20,30).
 * Kết quả: tooling/tai/ket-qua/ten-mien-<giờ>.md + .json. Mã thoát ≠ 0 khi có lỗi hệ thống hoặc số liệu lệch.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- đọc JSON trả về */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import ExcelJS from 'exceljs'
import { computeInvoice } from '../../packages/domain-core/src/index'

const { values: o } = parseArgs({
  options: {
    base: { type: 'string' },
    'tu-dung': { type: 'boolean', default: false },
    buoc: { type: 'string', default: 'A,B,C' },
    'hoa-don': { type: 'string', default: '1000' },
    phut: { type: 'string', default: '40' },
    'nguoi-ao': { type: 'string', default: '20,30' },
    'phut-d': { type: 'string', default: '5' },
    'ma-hang': { type: 'string', default: '300' },
    admin: { type: 'string', default: 'admin' },
    'chi-chuan-bi': { type: 'boolean', default: false },
    'ket-qua': { type: 'string' },
  },
})
const int = (k: keyof typeof o) => Number.parseInt(String(o[k]), 10)
const STEPS = new Set(String(o.buoc).toUpperCase().split(','))
const N_INV = int('hoa-don')
const RUN_MS = Number.parseFloat(String(o.phut)) * 60_000
const N_PROD = int('ma-hang')
const HOT = 30
const LOCAL_PORT = 3910
const LOCAL = o['tu-dung']
const BASE = (LOCAL ? `http://localhost:${LOCAL_PORT}` : String(o.base ?? '')).replace(/\/+$/, '')
if (!BASE) throw new Error('Thiếu --base <địa chỉ trang quản lý> (hoặc --tu-dung)')
const ADMIN_PASS = process.env.KIOT_ADMIN_PASS ?? (LOCAL ? '123456' : '')
if (!ADMIN_PASS) throw new Error('Thiếu mật khẩu chủ cửa hàng: đặt biến KIOT_ADMIN_PASS')
const root = new URL('../../', import.meta.url).pathname
const OUT = o['ket-qua'] ?? `${root}tooling/tai/ket-qua`
mkdirSync(OUT, { recursive: true })
// Mật khẩu 10 tài khoản thử: sinh 1 lần, lưu cạnh kết quả để chạy lại dùng tiếp (không in ra màn hình).
const PASS_FILE = `${OUT}/.mat-khau-tt`
const TT_PASS =
  process.env.KIOT_TT_PASS ??
  (existsSync(PASS_FILE)
    ? readFileSync(PASS_FILE, 'utf8').trim()
    : (() => {
        const p = `Tt-${randomBytes(9).toString('base64url')}`
        writeFileSync(PASS_FILE, p, { mode: 0o600 })
        return p
      })())

const t0 = Date.now()
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s] ${s}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rnd = (n: number) => Math.floor(Math.random() * n)
const pick = <T>(xs: T[]): T => xs[rnd(xs.length)]!
const chance = (p: number) => Math.random() < p
const B = (s: string | number | bigint | null | undefined) => {
  const t = String(s ?? '0')
  // tiền VNĐ nguyên đồng; số lượng thử luôn nguyên
  return BigInt(t.includes('.') ? t.replace(/\.0+$/, '') : t)
}

// ───────────────────────── HTTP + đo ─────────────────────────
interface Res {
  status: number
  body: any
  ms: number
}
const lat = new Map<string, number[]>() // loại việc → thời gian (ms) các lần thành công
const errs = new Map<string, { n: number; samples: string[] }>() // "loại việc · HTTP · mã" → số lần
let sys5xx = 0
let netErr = 0
let calls = 0
const recordErr = (op: string, r: Res) => {
  const code = r.body?.code ?? ''
  const k = `${op} · ${r.status}${code ? ` ${code}` : ''}`
  const e = errs.get(k) ?? { n: 0, samples: [] }
  e.n++
  if (e.samples.length < 3) e.samples.push(String(r.body?.message ?? JSON.stringify(r.body)).slice(0, 200))
  errs.set(k, e)
}
async function call(
  method: string,
  path: string,
  c: { token?: string; branch?: string; body?: unknown; key?: string; form?: FormData; op?: string } = {},
): Promise<Res> {
  const h: Record<string, string> = {}
  if (!c.form) h['content-type'] = 'application/json'
  if (c.token) h.authorization = `Bearer ${c.token}`
  if (c.branch) h['x-branch-id'] = c.branch
  if (c.key) h['idempotency-key'] = c.key
  const s = performance.now()
  calls++
  let r: Response
  try {
    r = await fetch(BASE + path, {
      method,
      headers: h,
      body: c.form ?? (c.body === undefined ? undefined : JSON.stringify(c.body)),
      signal: AbortSignal.timeout(60_000),
    })
  } catch (e) {
    netErr++
    const res = {
      status: 0,
      body: { code: 'MANG', message: String((e as Error).message) },
      ms: performance.now() - s,
    }
    if (c.op) recordErr(c.op, res)
    return res
  }
  const text = await r.text()
  const ms = performance.now() - s
  let body: any = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = { message: text.slice(0, 200) }
  }
  const res = { status: r.status, body, ms }
  if (c.op) {
    if (r.status >= 200 && r.status < 300) {
      const a = lat.get(c.op) ?? []
      a.push(ms)
      lat.set(c.op, a)
    } else recordErr(c.op, res)
  }
  if (r.status >= 500) sys5xx++
  return res
}
const ok = (r: Res) => r.status >= 200 && r.status < 300
const must = (r: Res, what: string) => {
  if (!ok(r)) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
  return r.body
}
const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!)
}

// ───────────────────────── Tự dựng (thử công cụ) ─────────────────────────
let localApi: ChildProcess | null = null
async function bootLocal() {
  const pg = (await import('pg')).default
  const { migrate } = await import('@kiot/db-schema')
  const { seed } = await import('@kiot/db-schema/seed')
  const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
  const u = new URL(adminUrl)
  u.pathname = '/kiot_ten_mien'
  const c = new pg.Client({ connectionString: adminUrl })
  await c.connect()
  await c.query(`DROP DATABASE IF EXISTS kiot_ten_mien WITH (FORCE)`)
  await c.query(`CREATE DATABASE kiot_ten_mien`)
  await c.end()
  await migrate(u.toString())
  await seed(u.toString())
  localApi = spawn('node', ['--import', '@swc-node/register/esm-register', 'src/main.ts'], {
    cwd: `${root}apps/api`,
    env: {
      ...process.env,
      PORT: String(LOCAL_PORT),
      DATABASE_URL: u.toString(),
      NODE_ENV: 'production',
      JWT_SECRET: randomUUID(),
      SECRET_BOX_KEY: randomBytes(32).toString('hex'),
      OWNER_2FA_REQUIRED: '0',
      RECALC_WORKER: '1',
      NIGHTLY_CHECK: '0',
      OUTBOX_WORKER: '0',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return
    } catch {
      /* chưa lên */
    }
    await sleep(500)
  }
  throw new Error('API tự dựng không lên')
}

// ───────────────────────── Thế giới thử ─────────────────────────
interface Branch {
  id: string
  code: string
  wh: string
  cash: string // quỹ tiền mặt
}
interface Prod {
  id: string
  code: string
  price: bigint
}
interface Acc {
  username: string
  role: 'thu-ngan' | 'kho' | 'ke-toan' | 'quan-ly'
  branch: Branch
  token: string
  refresh: string
  at: number
  pos?: { deviceId: string; deviceCode: string; seq: number }
}
interface Inv {
  id: string
  code: string
  branch: Branch
  lines: { productId: string; qty: bigint; price: bigint }[]
  total: bigint
  cash: bigint
  bank: bigint
  customerId: string | null
  debt: bigint
  returned: boolean
  cancelled: boolean
  busy: boolean
  by: string
}
const W = {
  admin: '',
  branches: [] as Branch[],
  bank: '',
  products: [] as Prod[],
  customers: new Map<string, string[]>(), // chi nhánh → khách TT
  suppliers: new Map<string, string[]>(),
  types: {} as Record<string, string>, // voucher type: SALE, DEBT_COLLECTION, OTHER_IN, OTHER_OUT, SUPPLIER_PAYMENT
  disposalReason: '',
  roles: {} as Record<string, string>,
  accs: [] as Acc[],
  invoices: [] as Inv[],
  receipts: [] as { id: string; branch: Branch; supplierId: string }[],
  cashDocs: [] as { id: string; fund: string; signed: bigint; partner?: [string, string, bigint] }[],
}

// Số tự tính (chênh lệch so với lúc bắt đầu đo)
const expStock = new Map<string, bigint>() // `${branchId}|${productId}`
const expFund = new Map<string, bigint>()
const expCust = new Map<string, bigint>()
const expSup = new Map<string, bigint>()
const add = (m: Map<string, bigint>, k: string, v: bigint) => m.set(k, (m.get(k) ?? 0n) + v)
const cnt: Record<string, number> = {}
const done = (k: string) => (cnt[k] = (cnt[k] ?? 0) + 1)

async function login(username: string, password: string) {
  return must(
    await call('POST', '/api/v1/auth/login', { body: { username, password }, op: 'đăng nhập' }),
    `đăng nhập ${username}`,
  )
}
async function fresh(a: Acc) {
  if (Date.now() - a.at < 8 * 60_000) return
  const r = await call('POST', '/api/v1/auth/refresh', {
    body: { refreshToken: a.refresh },
    op: 'làm mới phiên',
  })
  if (ok(r)) {
    a.token = r.body.accessToken
    a.refresh = r.body.refreshToken
  } else {
    const l = await login(a.username, TT_PASS)
    a.token = l.accessToken
    a.refresh = l.refreshToken
    if (a.pos) await posSession(a)
  }
  a.at = Date.now()
}
async function posSession(a: Acc) {
  const installId = (a as any).installId ?? ((a as any).installId = randomUUID())
  const r = must(
    await call('POST', '/api/v1/auth/pos-session', {
      token: a.token,
      body: { installId, branchId: a.branch.id, deviceName: `Máy thử ${a.username}` },
      op: 'vào máy bán',
    }),
    'vào máy bán',
  )
  a.token = r.accessToken
  a.refresh = r.refreshToken ?? a.refresh
  a.pos = {
    deviceId: r.device?.id ?? r.deviceId,
    deviceCode: r.device?.code ?? r.deviceCode,
    seq: a.pos?.seq ?? 0,
  }
}

const priceOf = (i: number) => BigInt(8000 + (i % 40) * 1500)
async function productFile(n: number): Promise<Blob> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Hàng hóa')
  ws.addRow(['Mã hàng', 'Mã vạch', 'Tên hàng', 'Nhóm hàng', 'Đơn vị tính', 'Giá bán'])
  for (let i = 1; i <= n; i++)
    ws.addRow([
      `TT-${String(i).padStart(4, '0')}`,
      `8939${String(i).padStart(9, '0')}`,
      `Hàng thử nhiều người ${i}`,
      `Thử nhiều người>>Nhóm ${i % 12}`,
      'Cái',
      priceOf(i).toString(),
    ])
  return new Blob([await wb.xlsx.writeBuffer()])
}

async function listAll(path: string, token: string, branch: string) {
  const out: any[] = []
  let cursor: string | null = null
  for (let i = 0; i < 100; i++) {
    const sep = path.includes('?') ? '&' : '?'
    const r = must(
      await call('GET', `${path}${sep}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, {
        token,
        branch,
      }),
      `đọc ${path}`,
    )
    out.push(...(r.items ?? []))
    cursor = r.nextCursor ?? null
    if (!cursor) break
  }
  return out
}

// ───────────────────────── Chuẩn bị ─────────────────────────
const ACCS: { u: string; role: Acc['role']; b: number; roleName: string }[] = [
  { u: 'tt01', role: 'thu-ngan', b: 0, roleName: 'Thu ngân' },
  { u: 'tt02', role: 'thu-ngan', b: 0, roleName: 'Thu ngân' },
  { u: 'tt03', role: 'thu-ngan', b: 0, roleName: 'Thu ngân' },
  { u: 'tt04', role: 'thu-ngan', b: 1, roleName: 'Thu ngân' },
  { u: 'tt05', role: 'thu-ngan', b: 1, roleName: 'Thu ngân' },
  { u: 'tt06', role: 'thu-ngan', b: 1, roleName: 'Thu ngân' },
  { u: 'tt07', role: 'kho', b: 0, roleName: 'Quản lý chi nhánh' },
  { u: 'tt08', role: 'kho', b: 1, roleName: 'Quản lý chi nhánh' },
  { u: 'tt09', role: 'ke-toan', b: 0, roleName: 'Quản trị' },
  { u: 'tt10', role: 'quan-ly', b: 0, roleName: 'Quản lý chi nhánh' },
]

async function prepare() {
  W.admin = (await login(String(o.admin), ADMIN_PASS)).accessToken
  const me = must(await call('GET', '/api/v1/auth/me', { token: W.admin }), 'tài khoản chủ')
  if (!me.user?.isOwner) throw new Error('Tài khoản --admin phải là Chủ cửa hàng (để chạy Kiểm tra số liệu)')
  const brs = (me.branches as any[]).filter((b) => b.status === 'ACTIVE').slice(0, 2)
  if (brs.length < 2) throw new Error('Cần ít nhất 2 chi nhánh đang hoạt động')
  const b0 = brs[0].id
  const A = (branch = b0) => ({ token: W.admin, branch })
  const funds = must(await call('GET', '/api/v1/cashbook/funds', A()), 'quỹ').items as any[]
  for (const b of brs) {
    const wh = (must(await call('GET', '/api/v1/platform/warehouses', A(b.id)), 'kho').items as any[]).find(
      (w) => w.isDefault ?? w.is_default,
    )
    const fl = must(await call('GET', '/api/v1/cashbook/funds', A(b.id)), 'quỹ').items as any[]
    const cash = fl.find((f) => f.type === 'CASH' && f.branchId === b.id)
    if (!wh || !cash) throw new Error(`Chi nhánh ${b.code}: thiếu kho mặc định hoặc quỹ tiền mặt`)
    W.branches.push({ id: b.id, code: b.code, wh: wh.id, cash: cash.id })
  }
  const bank = funds.find(
    (f) => f.type === 'BANK' && W.branches.every((b) => (f.branchIds ?? []).includes(b.id)),
  )
  if (!bank) throw new Error('Cần 1 tài khoản ngân hàng dùng chung cho 2 chi nhánh')
  W.bank = bank.id
  const types = must(await call('GET', '/api/v1/cashbook/voucher-types', A()), 'loại thu chi').items as any[]
  const sys = (c: string) => types.find((t) => t.systemCode === c)?.id
  W.types = {
    DEBT_COLLECTION: sys('DEBT_COLLECTION'),
    SUPPLIER_PAYMENT:
      sys('SUPPLIER_PAYMENT') ??
      types.find((t) => t.direction === 'OUT' && /NCC|nhà cung cấp/i.test(t.name))?.id,
    OTHER_IN: types.find((t) => t.direction === 'IN' && !t.systemCode)?.id,
    OTHER_OUT: types.find((t) => t.direction === 'OUT' && !t.systemCode)?.id,
  }
  W.disposalReason = (
    must(await call('GET', '/api/v1/inventory/disposal-reasons', A()), 'lý do hủy').items as any[]
  )[0].id
  W.roles = Object.fromEntries(
    (must(await call('GET', '/api/v1/platform/roles', A()), 'vai trò').items as any[]).map((r) => [
      r.name,
      r.id,
    ]),
  )

  // 10 tài khoản thử
  const users = await listAll('/api/v1/platform/users', W.admin, b0)
  for (const a of ACCS) {
    const br = W.branches[a.b]!
    const branchRoles =
      a.role === 'ke-toan' || a.role === 'quan-ly'
        ? W.branches.map((b) => ({ branchId: b.id, roleId: W.roles[a.roleName] }))
        : [{ branchId: br.id, roleId: W.roles[a.roleName] }]
    if (!users.find((u) => u.username === a.u))
      must(
        await call('POST', '/api/v1/platform/users', {
          ...A(),
          body: { username: a.u, password: TT_PASS, displayName: `Thử ${a.u} (${a.role})`, branchRoles },
        }),
        `tạo ${a.u}`,
      )
    const l = await login(a.u, TT_PASS)
    const acc: Acc = {
      username: a.u,
      role: a.role,
      branch: br,
      token: l.accessToken,
      refresh: l.refreshToken,
      at: Date.now(),
    }
    if (a.role === 'thu-ngan') await posSession(acc)
    W.accs.push(acc)
  }

  // Hàng hóa TT-xxxx (nhập Excel 1 lần)
  const lookup = async () =>
    (await listAll('/api/v1/catalog/products?q=TT-', W.admin, b0)).filter((p) => /^TT-\d{4}$/.test(p.code))
  let prods = await lookup()
  const fresh = prods.length === 0
  if (fresh) {
    const form = new FormData()
    form.append('file', await productFile(N_PROD), 'hang-thu.xlsx')
    must(
      await call('POST', '/api/v1/catalog/products/import?duplicate=STOP', {
        ...A(),
        form,
        op: 'nhập Excel hàng hóa',
      }),
      'nhập Excel',
    )
    prods = await lookup()
  }
  W.products = prods
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((p) => ({
      id: p.id,
      code: p.code,
      price: B(p.basePrice ?? p.price ?? priceOf(Number(p.code.slice(3)))),
    }))
  log(`Hàng thử: ${W.products.length} mã`)

  // Khách, NCC riêng từng chi nhánh (QĐ-09) + nhập đầu kỳ
  for (const b of W.branches) {
    const cs = (await listAll('/api/v1/partners/customers?q=Khách thử TT', W.admin, b.id)).map((c) => c.id)
    for (let i = cs.length; i < 15; i++)
      cs.push(
        must(
          await call('POST', '/api/v1/partners/customers', {
            ...A(b.id),
            body: {
              code: `KHTT${b.code}${String(i + 1).padStart(3, '0')}`, // tự đặt mã: bộ đếm mã có thể chưa vượt mã đã chuyển từ KiotViet
              name: `Khách thử TT ${b.code} ${i + 1}`,
              phone: `09${b.code === W.branches[0]!.code ? 1 : 2}77${String(i).padStart(5, '0')}`,
            },
          }),
          'tạo khách',
        ).id,
      )
    W.customers.set(b.id, cs)
    const ss = (await listAll('/api/v1/partners/suppliers?q=NCC thử TT', W.admin, b.id)).map((s) => s.id)
    for (let i = ss.length; i < 5; i++)
      ss.push(
        must(
          await call('POST', '/api/v1/partners/suppliers', {
            ...A(b.id),
            body: {
              code: `NCCTT${b.code}${String(i + 1).padStart(3, '0')}`,
              name: `NCC thử TT ${b.code} ${i + 1}`,
            },
          }),
          'tạo NCC',
        ).id,
      )
    W.suppliers.set(b.id, ss)
    // Nhập đầu kỳ khi hàng thử ở chi nhánh này chưa có tồn (kể cả lần chạy trước dừng giữa chừng sau khi tạo hàng)
    const hint = must(
      await call(
        'GET',
        `/api/v1/inventory/stock-hints?ids=${W.products
          .slice(0, 200)
          .map((p) => p.id)
          .join(',')}`,
        A(b.id),
      ),
      'đọc tồn',
    ).items as any[]
    const stocked = hint.filter((x) => B(String(x.onHand).split('.')[0]) >= 100n).length
    if (fresh || stocked < Math.min(200, W.products.length) / 2)
      must(
        await call('POST', '/api/v1/purchasing/purchase-receipts', {
          ...A(b.id),
          key: randomUUID(),
          body: {
            action: 'complete',
            warehouseId: b.wh,
            supplierId: ss[0],
            note: 'Thử nhiều người — nhập đầu kỳ',
            lines: W.products.map((p) => ({
              productId: p.id,
              qty: '400',
              unitPrice: ((p.price * 6n) / 10n).toString(),
            })),
          },
          op: 'phiếu nhập đầu kỳ 300 dòng',
        }),
        'nhập đầu kỳ',
      )
  }
}

// ───────────────────────── Ảnh chụp số liệu ─────────────────────────
interface Snap {
  stock: Map<string, bigint>
  fund: Map<string, bigint>
  cust: Map<string, bigint>
  sup: Map<string, bigint>
  eod: Map<string, any>
}
async function snapshot(): Promise<Snap> {
  const s: Snap = { stock: new Map(), fund: new Map(), cust: new Map(), sup: new Map(), eod: new Map() }
  for (const b of W.branches) {
    for (let i = 0; i < W.products.length; i += 200) {
      const ids = W.products.slice(i, i + 200).map((p) => p.id)
      const r = must(
        await call('GET', `/api/v1/inventory/stock-hints?ids=${ids.join(',')}`, {
          token: W.admin,
          branch: b.id,
          op: 'đọc tồn',
        }),
        'đọc tồn',
      )
      for (const it of r.items) s.stock.set(`${b.id}|${it.productId}`, B(String(it.onHand).split('.')[0]))
    }
    for (const id of W.customers.get(b.id) ?? []) {
      const c = must(
        await call('GET', `/api/v1/partners/customers/${id}`, { token: W.admin, branch: b.id }),
        'khách',
      )
      s.cust.set(id, B(c.debt ?? c.stats?.debt ?? '0'))
    }
    for (const id of W.suppliers.get(b.id) ?? []) {
      const c = must(
        await call('GET', `/api/v1/partners/suppliers/${id}`, { token: W.admin, branch: b.id }),
        'NCC',
      )
      s.sup.set(id, B(c.debt ?? '0'))
    }
    const e = must(
      await call('GET', `/api/v1/reports/end-of-day`, {
        token: W.admin,
        branch: b.id,
        op: 'báo cáo cuối ngày',
      }),
      'cuối ngày',
    )
    s.eod.set(b.id, e)
  }
  // Sổ quỹ xem theo từng chi nhánh: quỹ tiền mặt ở chi nhánh của nó, ngân hàng dùng chung = cộng 2 chi nhánh
  for (const b of W.branches)
    for (const f of [b.cash, W.bank]) {
      const r = must(
        await call('GET', `/api/v1/cashbook/summary?fundIds=${f}&branchId=${b.id}`, {
          token: W.admin,
          branch: b.id,
          op: 'đọc sổ quỹ',
        }),
        'sổ quỹ',
      )
      add(s.fund, f, B(r.closing))
    }
  return s
}

// ───────────────────────── Việc của từng vai ─────────────────────────
const hotOrAny = () => (chance(0.6) ? W.products[rnd(Math.min(HOT, W.products.length))]! : pick(W.products))
function pickLines(n: number) {
  const m = new Map<string, { productId: string; qty: bigint; price: bigint }>()
  while (m.size < n) {
    const p = hotOrAny()
    if (!m.has(p.id)) m.set(p.id, { productId: p.id, qty: BigInt(1 + rnd(3)), price: p.price })
  }
  return [...m.values()]
}
const C = (a: Acc, extra: object = {}) => ({ token: a.token, branch: a.branch.id, ...extra })

async function sell(a: Acc, opts: { lines?: Inv['lines']; op?: string } = {}) {
  await fresh(a)
  const lines = opts.lines ?? pickLines(1 + rnd(6))
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0n)
  const roll = Math.random()
  let customerId: string | null = null
  let cash = total
  let bank = 0n
  if (roll < 0.15) {
    cash = 0n
    bank = total
  } else if (roll < 0.3) {
    customerId = pick(W.customers.get(a.branch.id)!)
    cash = (total / 2n / 1000n) * 1000n // khách trả 1 phần, còn nợ
  }
  const payments = [
    ...(cash > 0n ? [{ method: 'CASH', amount: cash.toString() }] : []),
    ...(bank > 0n ? [{ method: 'BANK_TRANSFER', amount: bank.toString(), fundId: W.bank }] : []),
  ]
  const op = opts.op ?? 'bán hàng (thanh toán)'
  const r = await call('POST', '/api/v1/sales/invoices', {
    ...C(a),
    key: randomUUID(),
    op,
    body: {
      warehouseId: a.branch.wh,
      customerId,
      lines: lines.map((l) => ({ productId: l.productId, qty: l.qty.toString() })),
      payments,
      expectedTotal: total.toString(),
    },
  })
  if (!ok(r)) return null
  const debt = total - cash - bank
  const inv: Inv = {
    id: r.body.docId ?? r.body.id,
    code: r.body.code,
    branch: a.branch,
    lines,
    total,
    cash,
    bank,
    customerId,
    debt,
    returned: false,
    cancelled: false,
    busy: false,
    by: a.username,
  }
  W.invoices.push(inv)
  for (const l of lines) add(expStock, `${a.branch.id}|${l.productId}`, -l.qty)
  add(expFund, a.branch.cash, cash)
  add(expFund, W.bank, bank)
  if (customerId) add(expCust, customerId, debt)
  done('hóa đơn')
  return inv
}

function takeInvoice(a: Acc, f: (i: Inv) => boolean) {
  const xs = W.invoices.filter(
    (i) => i.branch.id === a.branch.id && !i.busy && !i.cancelled && !i.returned && f(i),
  )
  if (!xs.length) return null
  const i = xs[xs.length - 1 - rnd(Math.min(xs.length, 50))]!
  i.busy = true
  return i
}

async function returnPart(a: Acc) {
  const inv = takeInvoice(a, (i) => !i.customerId)
  if (!inv) return
  try {
    await fresh(a)
    const rt = await call('GET', `/api/v1/sales/invoices/${inv.id}/returnable`, {
      ...C(a),
      op: 'xem hàng trả được',
    })
    if (!ok(rt)) return
    const ln = rt.body.lines[0]
    const body = { invoiceId: inv.id, lines: [{ invoiceLineId: ln.invoiceLineId ?? ln.id, qty: '1' }] }
    const q = await call('POST', '/api/v1/sales/returns/quote', { ...C(a), body, op: 'tính tiền trả hàng' })
    if (!ok(q)) return
    const refund = B(q.body.totals?.payable ?? q.body.doc?.totals?.payable ?? q.body.payable)
    const r = await call('POST', '/api/v1/sales/returns', {
      ...C(a),
      key: randomUUID(),
      op: 'trả hàng',
      body: { ...body, refunds: refund > 0n ? [{ method: 'CASH', amount: refund.toString() }] : [] },
    })
    if (!ok(r)) return
    inv.returned = true
    add(expStock, `${a.branch.id}|${ln.productId}`, 1n)
    add(expFund, a.branch.cash, -refund)
    done('trả hàng')
  } finally {
    inv.busy = false
  }
}

async function exchange(a: Acc) {
  const inv = takeInvoice(a, (i) => !i.customerId)
  if (!inv) return
  try {
    await fresh(a)
    const rt = await call('GET', `/api/v1/sales/invoices/${inv.id}/returnable`, {
      ...C(a),
      op: 'xem hàng trả được',
    })
    if (!ok(rt)) return
    const ln = rt.body.lines[0]
    const body = { invoiceId: inv.id, lines: [{ invoiceLineId: ln.invoiceLineId ?? ln.id, qty: '1' }] }
    const q = await call('POST', '/api/v1/sales/returns/quote', { ...C(a), body, op: 'tính tiền trả hàng' })
    if (!ok(q)) return
    const refund = B(q.body.totals?.payable ?? q.body.doc?.totals?.payable ?? q.body.payable)
    // lấy hàng đắt hơn → khách trả thêm phần chênh
    const cands = W.products.filter((p) => p.price >= refund && p.id !== ln.productId)
    const np = cands.length ? pick(cands) : W.products[W.products.length - 1]!
    const diff = np.price - refund
    const r = await call('POST', '/api/v1/sales/returns', {
      ...C(a),
      key: randomUUID(),
      op: 'đổi hàng',
      body: {
        ...body,
        exchange: {
          lines: [{ productId: np.id, qty: '1' }],
          payments: diff > 0n ? [{ method: 'CASH', amount: diff.toString() }] : [],
        },
        refunds: diff < 0n ? [{ method: 'CASH', amount: (-diff).toString() }] : [],
      },
    })
    if (!ok(r)) return
    inv.returned = true
    add(expStock, `${a.branch.id}|${ln.productId}`, 1n)
    add(expStock, `${a.branch.id}|${np.id}`, -1n)
    add(expFund, a.branch.cash, diff)
    done('đổi hàng')
  } finally {
    inv.busy = false
  }
}

async function cancelInv(a: Acc, inv0?: Inv) {
  const inv = inv0 ?? takeInvoice(a, (i) => i.by === a.username) // thu ngân chỉ hủy hóa đơn mình lập
  if (!inv) return null
  try {
    await fresh(a)
    const r = await call('POST', `/api/v1/sales/invoices/${inv.id}/cancel`, {
      ...C(a),
      key: randomUUID(),
      op: 'hủy hóa đơn',
      body: { reason: 'Thử nhiều người — hủy', cancelLinkedVouchers: true },
    })
    if (!ok(r)) return r
    inv.cancelled = true
    for (const l of inv.lines) add(expStock, `${inv.branch.id}|${l.productId}`, l.qty)
    add(expFund, inv.branch.cash, -inv.cash)
    add(expFund, W.bank, -inv.bank)
    if (inv.customerId) add(expCust, inv.customerId, -inv.debt)
    done('hủy hóa đơn')
    return r
  } finally {
    inv.busy = false
  }
}

/** Sửa hóa đơn khách lẻ trả đủ tiền mặt: thêm 1 cái dòng đầu; tiền đã trả chuyển sang, thu thêm phần chênh. */
async function replaceInv(a0: Acc, inv0?: Inv, by?: Acc) {
  // Thu ngân không có quyền sửa hóa đơn → quản lý chi nhánh sửa (như ngoài đời)
  const a = by ?? W.accs.find((x) => x.role === 'kho' && x.branch.id === a0.branch.id)!
  const inv = inv0 ?? takeInvoice(a0, (i) => !i.customerId && i.bank === 0n)
  if (!inv) return null
  try {
    await fresh(a)
    const lines = inv.lines.map((l, k) => ({ ...l, qty: k === 0 ? l.qty + 1n : l.qty }))
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0n)
    const r = await call('POST', `/api/v1/sales/invoices/${inv.id}/replace`, {
      ...C(a),
      key: randomUUID(),
      op: 'sửa hóa đơn',
      body: {
        warehouseId: inv.branch.wh,
        lines: lines.map((l) => ({ productId: l.productId, qty: l.qty.toString() })),
        payments: [{ method: 'CASH', amount: total.toString() }],
        expectedTotal: total.toString(),
      },
    })
    if (!ok(r)) return r
    inv.cancelled = true
    add(expStock, `${inv.branch.id}|${inv.lines[0]!.productId}`, -1n)
    // hóa đơn cũ hủy (phiếu thu cũ hủy theo) + hóa đơn mới thu đủ
    add(expFund, inv.branch.cash, total - inv.cash)
    W.invoices.push({
      ...inv,
      id: r.body.docId ?? r.body.id,
      code: r.body.code,
      lines,
      total,
      cash: total,
      cancelled: false,
      busy: false,
    })
    done('sửa hóa đơn')
    return r
  } finally {
    inv.busy = false
  }
}

async function offlineBatch(a: Acc, n: number) {
  await fresh(a)
  const items = []
  const made: { lines: Inv['lines']; total: bigint }[] = []
  for (let k = 0; k < n; k++) {
    const lines = pickLines(1 + rnd(4))
    const c = computeInvoice({
      lines: lines.map((l) => ({ qty: l.qty.toString(), unitPrice: l.price.toString(), vatRate: '0' })),
      taxMode: 'NONE',
      cashRounding: 'NONE',
    })
    const seq = ++a.pos!.seq + 500_000 // tránh trùng số máy bán thật đã dùng
    const soldAt = new Date(Date.now() - (n - k) * 20_000)
    items.push({
      clientUuid: randomUUID(),
      deviceSeq: seq,
      code: `HDO-${a.pos!.deviceCode}-${String(seq).padStart(6, '0')}`,
      deviceSoldAt: soldAt.toISOString(),
      clockOffsetMs: 0,
      clockSampledAt: new Date(soldAt.getTime() - 60_000).toISOString(),
      monotonicElapsedMs: 60_000,
      catalogTxid: '1',
      invoice: {
        warehouseId: a.branch.wh,
        lines: lines.map((l) => ({
          productId: l.productId,
          qty: l.qty.toString(),
          unitPrice: l.price.toString(),
          basePrice: l.price.toString(),
          vatRate: '0',
        })),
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
    })
    made.push({ lines, total: B(c.payable.toString()) })
  }
  const r = await call('POST', '/api/v1/sync/offline-invoices', {
    ...C(a),
    body: { items },
    op: 'gửi lô hóa đơn offline',
  })
  if (!ok(r)) return
  const res = (Array.isArray(r.body) ? r.body : (r.body.results ?? r.body.items ?? [])) as any[]
  res.forEach((x, k) => {
    const st = x.status ?? x.result
    if (st !== 'ACCEPTED' && st !== 'DUPLICATE') {
      recordErr('hóa đơn offline', {
        status: 200,
        body: { code: st, message: JSON.stringify(x).slice(0, 200) },
        ms: 0,
      })
      return
    }
    const m = made[k]!
    for (const l of m.lines) add(expStock, `${a.branch.id}|${l.productId}`, -l.qty)
    add(expFund, a.branch.cash, m.total)
    done('hóa đơn offline')
  })
}

async function purchase(a: Acc) {
  await fresh(a)
  const sup = pick(W.suppliers.get(a.branch.id)!)
  const lines = pickLines(3 + rnd(15)).map((l) => ({
    ...l,
    qty: BigInt(10 + rnd(40)),
    price: (l.price * 6n) / 10n,
  }))
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0n)
  const paid = chance(0.5) ? (total / 2n / 1000n) * 1000n : 0n
  const draft = chance(0.25)
  const body = {
    action: draft ? 'draft' : 'complete',
    warehouseId: a.branch.wh,
    supplierId: sup,
    note: 'Thử nhiều người',
    lines: lines.map((l) => ({
      productId: l.productId,
      qty: l.qty.toString(),
      unitPrice: l.price.toString(),
    })),
    ...(paid > 0n ? { payment: { amount: paid.toString(), fundId: a.branch.cash, method: 'CASH' } } : {}),
  }
  const r = await call('POST', '/api/v1/purchasing/purchase-receipts', {
    ...C(a),
    key: randomUUID(),
    op: draft ? 'lưu phiếu nhập tạm' : 'nhập hàng',
    body,
  })
  if (!ok(r)) return
  const id = r.body.docId ?? r.body.id
  if (draft) {
    await sleep(500 + rnd(1500))
    const c = await call('POST', `/api/v1/purchasing/purchase-receipts/${id}/complete`, {
      ...C(a),
      key: randomUUID(),
      op: 'hoàn thành phiếu nhập tạm',
    })
    if (!ok(c)) return
  }
  for (const l of lines) add(expStock, `${a.branch.id}|${l.productId}`, l.qty)
  add(expFund, a.branch.cash, -paid)
  add(expSup, sup, total - paid)
  W.receipts.push({ id, branch: a.branch, supplierId: sup })
  done('phiếu nhập')
}

async function purchaseReturn(a: Acc) {
  const rc = [...W.receipts].reverse().find((x) => x.branch.id === a.branch.id)
  if (!rc) return
  await fresh(a)
  const rt = await call('GET', `/api/v1/purchasing/purchase-receipts/${rc.id}/returnable`, {
    ...C(a),
    op: 'xem hàng trả NCC được',
  })
  if (!ok(rt) || !rt.body.lines?.length) return
  const ln = rt.body.lines[0]
  const qty = 2n
  const price = B(String(ln.returnPrice ?? ln.unitPrice ?? ln.price).split('.')[0])
  const value = price * qty
  const r = await call('POST', '/api/v1/purchasing/purchase-returns', {
    ...C(a),
    key: randomUUID(),
    op: 'trả hàng nhà cung cấp',
    body: {
      purchaseReceiptId: rc.id,
      lines: [{ purchaseReceiptLineId: ln.purchaseReceiptLineId ?? ln.id, qty: qty.toString() }],
      supplierPaid: { amount: value.toString(), fundId: a.branch.cash, method: 'CASH' },
    },
  })
  if (!ok(r)) return
  add(expStock, `${a.branch.id}|${ln.productId}`, -qty)
  add(expFund, a.branch.cash, value) // NCC hoàn tiền đủ → công nợ không đổi
  done('trả hàng NCC')
}

async function transfer(a: Acc, other: Acc, mismatch: boolean) {
  await fresh(a)
  await fresh(other)
  const lines = pickLines(2 + rnd(6)).map((l) => ({ ...l, qty: BigInt(1 + rnd(5)) }))
  const r = await call('POST', '/api/v1/inventory/transfers', {
    ...C(a),
    key: randomUUID(),
    op: 'chuyển hàng (gửi đi)',
    body: {
      fromWarehouseId: a.branch.wh,
      toWarehouseId: other.branch.wh,
      action: 'send',
      note: 'Thử nhiều người',
      lines: lines.map((l) => ({ productId: l.productId, qty: l.qty.toString() })),
    },
  })
  if (!ok(r)) return
  const id = r.body.docId ?? r.body.id
  for (const l of lines) add(expStock, `${a.branch.id}|${l.productId}`, -l.qty)
  done('phiếu chuyển')
  await sleep(1000 + rnd(3000))
  if (mismatch) {
    const d = await call('POST', `/api/v1/inventory/transfers/${id}/discrepancies`, {
      ...C(other),
      op: 'báo lệch phiếu chuyển',
      body: { note: 'Thử: thiếu 1 cái' },
    })
    if (ok(d)) done('báo lệch chuyển')
    return
  }
  const rv = await call('POST', `/api/v1/inventory/transfers/${id}/receive`, {
    ...C(other),
    key: randomUUID(),
    op: 'nhận hàng chuyển',
    body: {},
  })
  if (!ok(rv)) return
  for (const l of lines) add(expStock, `${other.branch.id}|${l.productId}`, l.qty)
  done('nhận chuyển')
}

async function stocktake(a: Acc) {
  await fresh(a)
  const ps = pickLines(3).map((l) => l.productId)
  // Đếm "thực tế" = tồn hiện tại − 1 (giả lập hao hụt), đọc ngay trước khi lập phiếu; bán xen ngang vẫn được.
  const h = await call('GET', `/api/v1/inventory/stock-hints?ids=${ps.join(',')}`, { ...C(a), op: 'đọc tồn' })
  if (!ok(h)) return
  const r = await call('POST', '/api/v1/inventory/stocktakes', {
    ...C(a),
    key: randomUUID(),
    op: 'kiểm kho',
    body: {
      action: 'complete',
      warehouseId: a.branch.wh,
      note: 'Thử nhiều người',
      lines: (h.body.items as any[]).map((x) => ({
        productId: x.productId,
        actualQty: (B(String(x.onHand).split('.')[0]) - 1n).toString(),
        mode: 'OVERWRITE',
      })),
    },
  })
  if (!ok(r)) return
  const d = await call('GET', `/api/v1/inventory/stocktakes/${r.body.docId ?? r.body.id}`, {
    ...C(a),
    op: 'xem phiếu kiểm',
  })
  if (!ok(d)) return
  for (const l of d.body.lines as any[]) {
    const diff = l.diffQty ?? l.difference ?? l.diff
    add(expStock, `${a.branch.id}|${l.productId}`, B(String(diff ?? '0').split('.')[0]))
  }
  done('kiểm kho')
}

async function dispose(a: Acc) {
  await fresh(a)
  const lines = pickLines(1 + rnd(3)).map((l) => ({ ...l, qty: 1n }))
  const r = await call('POST', '/api/v1/inventory/disposals', {
    ...C(a),
    key: randomUUID(),
    op: 'xuất hủy',
    body: {
      action: 'complete',
      warehouseId: a.branch.wh,
      categoryId: W.disposalReason,
      note: 'Thử nhiều người',
      lines: lines.map((l) => ({ productId: l.productId, qty: '1' })),
    },
  })
  if (!ok(r)) return
  for (const l of lines) add(expStock, `${a.branch.id}|${l.productId}`, -1n)
  done('xuất hủy')
}

async function cashDoc(a: Acc, b: Branch) {
  await fresh(a)
  const out = chance(0.6)
  const amount = BigInt(10 + rnd(490)) * 1000n
  const r = await call('POST', '/api/v1/cashbook/cash-docs', {
    token: a.token,
    branch: b.id,
    key: randomUUID(),
    op: out ? 'phiếu chi' : 'phiếu thu',
    body: {
      docType: out ? 'PC' : 'PT',
      fundId: b.cash,
      voucherTypeId: out ? W.types.OTHER_OUT : W.types.OTHER_IN,
      method: 'CASH',
      amount: amount.toString(),
      partnerType: 'OTHER',
      payerPayeeName: out ? 'Điện nước (thử)' : 'Thu khác (thử)',
      note: 'Thử nhiều người',
    },
  })
  if (!ok(r)) return
  const signed = out ? -amount : amount
  add(expFund, b.cash, signed)
  W.cashDocs.push({ id: r.body.docId ?? r.body.id, fund: b.cash, signed })
  done(out ? 'phiếu chi' : 'phiếu thu')
}
async function fundTransfer(a: Acc, b: Branch) {
  await fresh(a)
  const amount = BigInt(50 + rnd(200)) * 1000n
  const r = await call('POST', '/api/v1/cashbook/cash-docs/fund-transfer', {
    token: a.token,
    branch: b.id,
    key: randomUUID(),
    op: 'chuyển quỹ tiền mặt → ngân hàng',
    body: { fromFundId: b.cash, toFundId: W.bank, amount: amount.toString(), note: 'Thử nhiều người' },
  })
  if (!ok(r)) return
  add(expFund, b.cash, -amount)
  add(expFund, W.bank, amount)
  done('chuyển quỹ')
}
async function collectDebt(a: Acc, b: Branch) {
  const owed = W.invoices.filter((i) => i.branch.id === b.id && i.customerId && !i.cancelled)
  if (!owed.length) return
  const inv = pick(owed)
  await fresh(a)
  const amount = 10_000n
  const r = await call('POST', '/api/v1/cashbook/cash-docs', {
    token: a.token,
    branch: b.id,
    key: randomUUID(),
    op: 'thu nợ khách',
    body: {
      docType: 'PT',
      fundId: b.cash,
      voucherTypeId: W.types.DEBT_COLLECTION,
      method: 'CASH',
      amount: amount.toString(),
      partnerType: 'CUSTOMER',
      partnerId: inv.customerId,
      allocationMode: 'AUTO_OLDEST',
    },
  })
  if (!ok(r)) return
  add(expFund, b.cash, amount)
  add(expCust, inv.customerId!, -amount)
  W.cashDocs.push({
    id: r.body.docId ?? r.body.id,
    fund: b.cash,
    signed: amount,
    partner: ['C', inv.customerId!, -amount],
  })
  done('thu nợ khách')
}
async function paySupplier(a: Acc, b: Branch) {
  const rc = W.receipts.filter((x) => x.branch.id === b.id)
  if (!rc.length || !W.types.SUPPLIER_PAYMENT) return
  const sup = pick(rc).supplierId
  await fresh(a)
  const amount = 20_000n
  const r = await call('POST', '/api/v1/cashbook/cash-docs', {
    token: a.token,
    branch: b.id,
    key: randomUUID(),
    op: 'trả nợ nhà cung cấp',
    body: {
      docType: 'PC',
      fundId: b.cash,
      voucherTypeId: W.types.SUPPLIER_PAYMENT,
      method: 'CASH',
      amount: amount.toString(),
      partnerType: 'SUPPLIER',
      partnerId: sup,
      allocationMode: 'AUTO_OLDEST',
    },
  })
  if (!ok(r)) return
  add(expFund, b.cash, -amount)
  add(expSup, sup, -amount)
  W.cashDocs.push({
    id: r.body.docId ?? r.body.id,
    fund: b.cash,
    signed: -amount,
    partner: ['S', sup, -amount],
  })
  done('trả nợ NCC')
}
async function cancelCashDoc(a: Acc, b: Branch) {
  const i = W.cashDocs.findIndex((d) => d.fund === b.cash && !d.partner)
  if (i < 0) return
  const d = W.cashDocs.splice(i, 1)[0]!
  await fresh(a)
  const r = await call('POST', `/api/v1/cashbook/cash-docs/${d.id}/cancel`, {
    token: a.token,
    branch: b.id,
    key: randomUUID(),
    op: 'hủy phiếu thu chi',
    body: { reason: 'Thử nhiều người — hủy' },
  })
  if (!ok(r)) return
  add(expFund, d.fund, -d.signed)
  done('hủy phiếu thu chi')
}

const READS = [
  '/api/v1/reports/dashboard',
  '/api/v1/reports/end-of-day',
  '/api/v1/sales/invoices?limit=50',
  '/api/v1/inventory/stock?limit=50',
  '/api/v1/cashbook/vouchers?limit=50',
  '/api/v1/catalog/products?limit=50',
  '/api/v1/purchasing/purchase-receipts?limit=50',
  '/api/v1/inventory/transfers?limit=50',
]
async function managerRead(a: Acc) {
  await fresh(a)
  for (const b of W.branches)
    for (const p of READS)
      await call('GET', p, {
        token: a.token,
        branch: b.id,
        op: `xem: ${p.split('?')[0]!.split('/').slice(-2).join('/')}`,
      })
}

// ───────────────────────── Bước ─────────────────────────
const cashiers = () => W.accs.filter((a) => a.role === 'thu-ngan')
const keeper = (k: number) => W.accs.filter((a) => a.role === 'kho')[k]!
const acct = () => W.accs.find((a) => a.role === 'ke-toan')!
const mgr = () => W.accs.find((a) => a.role === 'quan-ly')!

async function stepA() {
  log('Bước A — mỗi loại chứng từ 1–2 lần')
  const [c1, , , c4] = cashiers()
  for (let i = 0; i < 8; i++) await sell(c1!)
  for (let i = 0; i < 3; i++) await sell(c4!)
  await sell(c4!)
  await returnPart(c1!)
  await exchange(c1!)
  await cancelInv(c1!)
  await replaceInv(c1!)
  await offlineBatch(c4!, 2)
  await purchase(keeper(0))
  await purchaseReturn(keeper(0))
  await transfer(keeper(0), keeper(1), false)
  await stocktake(keeper(1))
  await dispose(keeper(1))
  await cashDoc(acct(), W.branches[0]!)
  await fundTransfer(acct(), W.branches[0]!)
  await collectDebt(acct(), W.branches[0]!)
  await paySupplier(acct(), W.branches[0]!)
  await cancelCashDoc(acct(), W.branches[0]!)
  await managerRead(mgr())
}

let stopReason = ''
function guard(end: number) {
  // Tự dừng: lỗi hệ thống > 2 % hoặc thanh toán p95 > 3 giây trong cửa sổ 1 phút
  let lastCalls = calls
  let last5 = sys5xx + netErr
  let lastN = 0
  const t = setInterval(() => {
    const dc = calls - lastCalls
    const d5 = sys5xx + netErr - last5
    const pays = lat.get('bán hàng (thanh toán)') ?? []
    const win = pays.slice(lastN)
    lastCalls = calls
    last5 = sys5xx + netErr
    lastN = pays.length
    if (dc > 50 && d5 / dc > 0.02) stopReason = `lỗi hệ thống ${d5}/${dc} lệnh trong 1 phút`
    else if (win.length > 20 && pct(win, 95) > 3000)
      stopReason = `thanh toán p95 ${pct(win, 95)} ms trong 1 phút`
    const inv = cnt['hóa đơn'] ?? 0
    log(
      `… ${inv} hóa đơn · ${calls} lệnh · lỗi hệ thống ${sys5xx} · lỗi mạng ${netErr}${stopReason ? ` · DỪNG: ${stopReason}` : ''}`,
    )
    if (Date.now() > end) clearInterval(t)
  }, 60_000)
  return () => clearInterval(t)
}
const running = (end: number) => Date.now() < end && !stopReason

async function stepB() {
  const cs = cashiers()
  const perCashier = Math.ceil(N_INV / cs.length)
  const gap = RUN_MS / perCashier
  const end = Date.now() + RUN_MS
  log(
    `Bước B — ${cs.length} thu ngân × ${perCashier} hóa đơn trong ${(RUN_MS / 60000).toFixed(1)} phút (~1 hóa đơn / ${(gap / 1000).toFixed(1)} giây / người)`,
  )
  const stop = guard(end)
  const per = (n: number) => Math.max(1, Math.round(n * (N_INV / 1000)))
  const cashierLoop = async (a: Acc) => {
    let sold = 0
    let offlineLeft = per(5)
    await sleep(rnd(gap))
    while (running(end) && sold < perCashier) {
      const s = performance.now()
      const r = Math.random()
      // tỉ lệ theo kế hoạch: ~50 trả, ~20 đổi, ~20 hủy, ~10 sửa trên 1.000 hóa đơn
      if (r < 0.05) await returnPart(a)
      else if (r < 0.07) await exchange(a)
      else if (r < 0.09) await cancelInv(a)
      else if (r < 0.1) await replaceInv(a)
      else if (r < 0.105 && offlineLeft > 0) {
        await offlineBatch(a, 5)
        offlineLeft--
      }
      if (await sell(a)) sold++
      await sleep(Math.max(0, gap * (0.5 + Math.random()) - (performance.now() - s)))
    }
  }
  const keeperLoop = async (k: number) => {
    const a = keeper(k)
    const other = keeper(1 - k)
    const total = per(20) + per(5) + per(15) + per(3) + per(3)
    const g = RUN_MS / total
    const bag = [
      ...Array(per(20)).fill('nhap'),
      ...Array(per(5)).fill('tra-ncc'),
      ...Array(per(15)).fill('chuyen'),
      ...Array(per(3)).fill('kiem'),
      ...Array(per(3)).fill('huy'),
    ].sort(() => Math.random() - 0.5)
    await sleep(rnd(g))
    for (const job of bag) {
      if (!running(end)) break
      const s = performance.now()
      if (job === 'nhap') await purchase(a)
      else if (job === 'tra-ncc') await purchaseReturn(a)
      else if (job === 'chuyen') await transfer(a, other, chance(0.1))
      else if (job === 'kiem') await stocktake(a)
      else await dispose(a)
      await sleep(Math.max(0, g - (performance.now() - s)))
    }
  }
  const accountantLoop = async () => {
    const a = acct()
    const bag = [
      ...Array(per(100)).fill('thu-chi'),
      ...Array(per(10)).fill('chuyen-quy'),
      ...Array(per(20)).fill('thu-no'),
      ...Array(per(10)).fill('tra-no'),
      ...Array(per(5)).fill('huy'),
    ].sort(() => Math.random() - 0.5)
    const g = RUN_MS / bag.length
    for (const job of bag) {
      if (!running(end)) break
      const s = performance.now()
      const b = pick(W.branches)
      if (job === 'thu-chi') await cashDoc(a, b)
      else if (job === 'chuyen-quy') await fundTransfer(a, b)
      else if (job === 'thu-no') await collectDebt(a, b)
      else if (job === 'tra-no') await paySupplier(a, b)
      else await cancelCashDoc(a, b)
      await sleep(Math.max(0, g - (performance.now() - s)))
    }
  }
  const managerLoop = async () => {
    while (running(end)) {
      const s = performance.now()
      await managerRead(mgr())
      await sleep(Math.max(0, 30_000 - (performance.now() - s)))
    }
  }
  await Promise.all([...cs.map(cashierLoop), keeperLoop(0), keeperLoop(1), accountantLoop(), managerLoop()])
  stop()
}

const special: { ten: string; ketQua: string; dat: boolean }[] = []
async function stepC() {
  log('Bước C — tình huống khó')
  const cs = cashiers().filter((a) => a.branch.id === W.branches[0]!.id)
  const a0 = cs[0]!
  // 1. 3 thu ngân cùng bán 1 món chỉ còn 5 cái
  const p = W.products[W.products.length - 1]!
  const h = must(await call('GET', `/api/v1/inventory/stock-hints?ids=${p.id}`, C(keeper(0))), 'tồn')
  const now = B(String(h.items[0].onHand).split('.')[0])
  if (now > 5n) {
    const r = await call('POST', '/api/v1/inventory/disposals', {
      ...C(keeper(0)),
      key: randomUUID(),
      op: 'xuất hủy',
      body: {
        action: 'complete',
        warehouseId: W.branches[0]!.wh,
        categoryId: W.disposalReason,
        note: 'Thử: hạ tồn còn 5',
        lines: [{ productId: p.id, qty: (now - 5n).toString() }],
      },
    })
    if (ok(r)) add(expStock, `${W.branches[0]!.id}|${p.id}`, -(now - 5n))
  }
  const sold = await Promise.all(
    cs.map((a) =>
      sell(a, { lines: [{ productId: p.id, qty: 2n, price: p.price }], op: 'bán tranh món sắp hết' }),
    ),
  )
  const n = sold.filter(Boolean).length
  const after = B(
    String(
      must(await call('GET', `/api/v1/inventory/stock-hints?ids=${p.id}`, C(keeper(0))), 'tồn').items[0]
        .onHand,
    ).split('.')[0],
  )
  special.push({
    ten: '3 thu ngân cùng bán 2 cái, tồn 5',
    ketQua: `${n} hóa đơn qua, tồn còn ${after}`,
    dat: n === 2 && after === 1n,
  })
  // 2. 2 người cùng hủy 1 hóa đơn
  const inv1 = await sell(a0)
  if (inv1) {
    inv1.busy = true
    const rs = await Promise.all([cancelInv(a0, inv1), cancelInv(cs[1]!, { ...inv1, busy: true })])
    const nOk = rs.filter((r) => r && ok(r)).length
    if (nOk === 2) add(expStock, 'LỖI-HỦY-2-LẦN', 1n)
    special.push({ ten: '2 người cùng hủy 1 hóa đơn', ketQua: `${nOk} lệnh hủy qua`, dat: nOk === 1 })
  }
  // 3. 2 người cùng sửa 1 hóa đơn
  const inv2 = await sell(a0)
  if (inv2 && !inv2.customerId && inv2.bank === 0n) {
    inv2.busy = true
    const twin = { ...inv2 }
    const rs = await Promise.all([replaceInv(a0, inv2, keeper(0)), replaceInv(a0, twin, mgr())])
    const nOk = rs.filter((r) => r && ok(r)).length
    const bad = rs.find((r) => r && !ok(r))
    special.push({
      ten: '2 người cùng sửa 1 hóa đơn',
      ketQua: `${nOk} lệnh sửa qua${bad ? `; người kia nhận: ${bad.body?.message ?? bad.status}` : ''}`,
      dat: nOk === 1 && !!bad && bad.status < 500,
    })
  }
  // 4. Gửi trùng 1 hóa đơn 5 lần cùng lúc (mạng chập chờn) — cùng khóa
  await fresh(a0)
  const key = randomUUID()
  const lines = pickLines(2)
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0n)
  const body = {
    warehouseId: a0.branch.wh,
    lines: lines.map((l) => ({ productId: l.productId, qty: l.qty.toString() })),
    payments: [{ method: 'CASH', amount: total.toString() }],
    expectedTotal: total.toString(),
  }
  const rs = await Promise.all(
    Array.from({ length: 5 }, () =>
      call('POST', '/api/v1/sales/invoices', { ...C(a0), key, body, op: 'gửi trùng hóa đơn' }),
    ),
  )
  const ids = new Set(rs.filter(ok).map((r) => r.body.docId ?? r.body.id))
  if (ids.size >= 1) {
    for (const l of lines) add(expStock, `${a0.branch.id}|${l.productId}`, -l.qty * BigInt(ids.size))
    add(expFund, a0.branch.cash, total * BigInt(ids.size))
    cnt['hóa đơn'] = (cnt['hóa đơn'] ?? 0) + ids.size
  }
  special.push({
    ten: 'Gửi trùng 1 hóa đơn 5 lần cùng lúc',
    ketQua: `${rs.filter(ok).length}/5 phản hồi thành công, ${ids.size} hóa đơn`,
    dat: ids.size === 1,
  })
  // 5. Chuyển hàng đúng lúc đang bán món đó
  const hp = W.products[0]!
  await Promise.all([
    transfer(keeper(0), keeper(1), false),
    ...cs.map((a) => sell(a, { lines: [{ productId: hp.id, qty: 1n, price: hp.price }] })),
  ])
  special.push({ ten: 'Chuyển hàng + bán cùng lúc', ketQua: 'xem đối chiếu tồn cuối', dat: true })
}

const thresholds: any[] = []
async function stepD() {
  const levels = String(o['nguoi-ao'])
    .split(',')
    .map((x) => Number.parseInt(x, 10))
    .filter((x) => x > 0)
  const ms = Number.parseFloat(String(o['phut-d'])) * 60_000
  for (const n of levels) {
    if (stopReason) break
    log(`Bước D — ${n} người ảo bán liên tục (nghỉ 2–4 giây) trong ${ms / 60000} phút`)
    const before = (lat.get('bán hàng (thanh toán)') ?? []).length
    const e0 = sys5xx + netErr
    const c0 = cnt['hóa đơn'] ?? 0
    const end = Date.now() + ms
    const stop = guard(end)
    const cs = cashiers()
    await Promise.all(
      Array.from({ length: n }, async (_, k) => {
        const a = cs[k % cs.length]!
        await sleep(rnd(3000))
        while (running(end)) {
          await sell(a)
          await sleep(2000 + rnd(2000))
        }
      }),
    )
    stop()
    const win = (lat.get('bán hàng (thanh toán)') ?? []).slice(before)
    thresholds.push({
      nguoi: n,
      hoaDon: (cnt['hóa đơn'] ?? 0) - c0,
      hdGiay: (((cnt['hóa đơn'] ?? 0) - c0) / (ms / 1000)).toFixed(2),
      p50: pct(win, 50),
      p95: pct(win, 95),
      max: Math.round(Math.max(0, ...win)),
      loiHeThong: sys5xx + netErr - e0,
    })
  }
}

// ───────────────────────── Đối chiếu ─────────────────────────
interface Cmp {
  muc: string
  lech: { ten: string; tuTinh: string; app: string }[]
  soMuc: number
}
async function verify(s0: Snap): Promise<{ cmp: Cmp[]; inv: any; eod: any[] }> {
  log('Chờ việc nền (tính lại giá vốn, sự kiện) 20 giây rồi đối chiếu…')
  await sleep(20_000)
  const s1 = await snapshot()
  const pname = new Map(W.products.map((p) => [p.id, p.code]))
  const bname = new Map(W.branches.map((b) => [b.id, b.code]))
  const cmp: Cmp[] = []
  const diff = (
    muc: string,
    keys: string[],
    a: Map<string, bigint>,
    b: Map<string, bigint>,
    e: Map<string, bigint>,
    name: (k: string) => string,
  ) => {
    const lech = []
    for (const k of keys) {
      const want = (a.get(k) ?? 0n) + (e.get(k) ?? 0n)
      const got = b.get(k) ?? 0n
      if (want !== got) lech.push({ ten: name(k), tuTinh: want.toString(), app: got.toString() })
    }
    cmp.push({ muc, lech, soMuc: keys.length })
  }
  diff('Tồn kho (mã × chi nhánh)', [...s1.stock.keys()], s0.stock, s1.stock, expStock, (k) => {
    const [b, p] = k.split('|')
    return `${bname.get(b!)} ${pname.get(p!)}`
  })
  diff('Sổ quỹ (số dư từng quỹ)', [...s1.fund.keys()], s0.fund, s1.fund, expFund, (k) =>
    k === W.bank ? 'Ngân hàng' : `Tiền mặt ${W.branches.find((b) => b.cash === k)?.code}`,
  )
  diff('Công nợ khách thử', [...s1.cust.keys()], s0.cust, s1.cust, expCust, (k) => `khách ${k.slice(-6)}`)
  diff('Công nợ NCC thử', [...s1.sup.keys()], s0.sup, s1.sup, expSup, (k) => `NCC ${k.slice(-6)}`)
  if (expStock.has('LỖI-HỦY-2-LẦN'))
    cmp.push({ muc: 'Hủy 2 lần 1 hóa đơn', lech: [{ ten: 'hủy', tuTinh: '1', app: '2' }], soMuc: 1 })
  const eod = W.branches.map((b) => ({ chiNhanh: b.code, truoc: s0.eod.get(b.id), sau: s1.eod.get(b.id) }))

  log('Chạy Kiểm tra số liệu toàn bộ (tài khoản chủ)…')
  W.admin = (await login(String(o.admin), ADMIN_PASS)).accessToken
  const A = { token: W.admin, branch: W.branches[0]!.id }
  const st = await call('POST', '/api/v1/admin/invariants/run', {
    ...A,
    body: { full: true },
    op: 'kiểm tra số liệu',
  })
  let inv: any = { loi: `không chạy được: ${st.status} ${JSON.stringify(st.body).slice(0, 200)}` }
  if (ok(st)) {
    const id = st.body.run?.id
    for (let i = 0; i < 180; i++) {
      await sleep(5000)
      const r = await call('GET', '/api/v1/admin/invariants/last-run', A)
      const run = r.body?.run
      if (run && (!id || run.id === id) && run.status !== 'RUNNING') {
        inv = run
        break
      }
    }
  }
  return { cmp, inv, eod }
}

// ───────────────────────── Báo cáo ─────────────────────────
function report(s: { cmp: Cmp[]; inv: any; eod: any[] } | null, startedAt: Date) {
  const rows = [...lat.entries()]
    .map(([op, xs]) => ({
      op,
      n: xs.length,
      p50: pct(xs, 50),
      p95: pct(xs, 95),
      max: Math.round(Math.max(...xs)),
    }))
    .sort((a, b) => b.n - a.n)
  const errRows = [...errs.entries()].sort((a, b) => b[1].n - a[1].n)
  const md: string[] = []
  md.push(`# Thử nhiều tài khoản qua ${LOCAL ? 'máy tự dựng' : BASE}`)
  md.push('')
  md.push(
    `- Bắt đầu ${startedAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · ${((Date.now() - t0) / 60000).toFixed(1)} phút · bước ${[...STEPS].join(', ')}`,
  )
  md.push(
    `- Tổng lệnh gửi: ${calls} · lỗi hệ thống (5xx): **${sys5xx}** · lỗi mạng / quá giờ: **${netErr}**${stopReason ? ` · **TỰ DỪNG: ${stopReason}**` : ''}`,
  )
  md.push(
    `- Chứng từ thành công: ${Object.entries(cnt)
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}`,
  )
  md.push('')
  md.push('## Tốc độ (ms, đã gồm đường Internet)')
  md.push('')
  md.push('| Việc | Lần | p50 | p95 | lâu nhất |')
  md.push('| --- | ---: | ---: | ---: | ---: |')
  for (const r of rows) md.push(`| ${r.op} | ${r.n} | ${r.p50} | ${r.p95} | ${r.max} |`)
  md.push('')
  md.push('## Lỗi app trả về')
  md.push('')
  if (!errRows.length) md.push('Không có.')
  else {
    md.push('| Việc · mã | Lần | Ví dụ |')
    md.push('| --- | ---: | --- |')
    for (const [k, v] of errRows) md.push(`| ${k} | ${v.n} | ${v.samples.join(' / ').replace(/\|/g, '/')} |`)
  }
  if (special.length) {
    md.push('')
    md.push('## Tình huống khó')
    md.push('')
    md.push('| Tình huống | Kết quả | Đạt |')
    md.push('| --- | --- | --- |')
    for (const x of special) md.push(`| ${x.ten} | ${x.ketQua} | ${x.dat ? '✔' : '✘'} |`)
  }
  if (thresholds.length) {
    md.push('')
    md.push('## Tìm ngưỡng')
    md.push('')
    md.push('| Người ảo | Hóa đơn | HĐ/giây | p50 | p95 | lâu nhất | Lỗi hệ thống |')
    md.push('| ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
    for (const t of thresholds)
      md.push(`| ${t.nguoi} | ${t.hoaDon} | ${t.hdGiay} | ${t.p50} | ${t.p95} | ${t.max} | ${t.loiHeThong} |`)
  }
  if (s) {
    md.push('')
    md.push('## Đối chiếu số tự tính với app')
    md.push('')
    md.push('| Mục | Số mục so | Lệch |')
    md.push('| --- | ---: | ---: |')
    for (const c of s.cmp)
      md.push(`| ${c.muc} | ${c.soMuc} | ${c.lech.length ? `**${c.lech.length}**` : '0 ✔'} |`)
    for (const c of s.cmp.filter((x) => x.lech.length)) {
      md.push('')
      md.push(`${c.muc} — lệch (tối đa 20 dòng):`)
      md.push('')
      md.push('| Mục | Tự tính | App |')
      md.push('| --- | ---: | ---: |')
      for (const l of c.lech.slice(0, 20)) md.push(`| ${l.ten} | ${l.tuTinh} | ${l.app} |`)
    }
    md.push('')
    const iv = s.inv
    md.push(
      `**Kiểm tra số liệu toàn bộ (chạy lại cả sổ kho):** ${iv?.status ?? '?'} · ${iv?.problemCount ?? '?'} lỗi${iv?.error ? ` · ${iv.error}` : ''}`,
    )
    for (const p of (iv?.problems ?? []).slice(0, 20)) md.push(`- ${JSON.stringify(p).slice(0, 300)}`)
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const json = {
    base: LOCAL ? 'local' : BASE,
    buoc: [...STEPS],
    calls,
    sys5xx,
    netErr,
    stopReason,
    cnt,
    lat: rows,
    errs: Object.fromEntries(errRows),
    special,
    thresholds,
    doiChieu: s,
  }
  writeFileSync(`${OUT}/ten-mien-${stamp}.md`, md.join('\n') + '\n')
  writeFileSync(`${OUT}/ten-mien-${stamp}.json`, JSON.stringify(json, null, 2))
  console.log('\n' + md.join('\n'))
  log(`Đã lưu ${OUT}/ten-mien-${stamp}.md`)
  const mismatches = s ? s.cmp.reduce((n, c) => n + c.lech.length, 0) : 0
  const invErr = s ? (s.inv?.status === 'OK' ? 0 : Number(s.inv?.problemCount ?? 1) || 1) : 0
  return sys5xx > 0 || mismatches > 0 || invErr > 0 || special.some((x) => !x.dat)
}

async function main() {
  const startedAt = new Date()
  if (LOCAL) {
    log('Tự dựng CSDL + API trên máy này…')
    await bootLocal()
  }
  log(`Địa chỉ: ${BASE}`)
  const h = await call('GET', '/health', { op: 'kiểm tra máy chủ' })
  if (!ok(h)) throw new Error(`Máy chủ không trả lời /health: ${h.status}`)
  log('Chuẩn bị tài khoản + dữ liệu thử…')
  await prepare()
  if (o['chi-chuan-bi']) {
    log('Xong chuẩn bị (--chi-chuan-bi).')
    return 0
  }
  log('Chụp số liệu trước khi chạy…')
  const s0 = await snapshot()
  let bad = true
  let res: Awaited<ReturnType<typeof verify>> | null = null
  try {
    if (STEPS.has('A')) await stepA()
    if (STEPS.has('B') && !stopReason) await stepB()
    if (STEPS.has('C') && !stopReason) await stepC()
    if (STEPS.has('D') && !stopReason) await stepD()
  } finally {
    try {
      res = await verify(s0)
    } catch (e) {
      log(`Đối chiếu lỗi: ${(e as Error).message}`)
    }
    bad = report(res, startedAt)
  }
  return bad ? 1 : 0
}

main()
  .then(async (code) => {
    if (localApi) localApi.kill('SIGTERM')
    process.exit(code)
  })
  .catch((e) => {
    console.error(e)
    if (localApi) localApi.kill('SIGTERM')
    process.exit(2)
  })
