/**
 * S20 — Thử tải (thay k6: chạy bằng Node có sẵn trong repo, không cài thêm). Chạy: `pnpm tai` (cần PostgreSQL như `pnpm test:int`).
 *
 * Các bước: tạo CSDL riêng `kiot_tai` → bật API thật (tiến trình riêng) → dựng dữ liệu qua API (N chi nhánh, mỗi chi nhánh
 * M máy bán có thu ngân + ca đang mở, X mã hàng nhập bằng file Excel, phiếu nhập đầu kỳ cho mọi mã) → các pha tải:
 *   - "mức k": mỗi máy bán gửi hóa đơn ngẫu nhiên (Poisson) sao cho mỗi chi nhánh đạt k × số hóa đơn/giờ cao điểm,
 *     kèm quản lý mỗi chi nhánh xem Tổng quan mỗi 30 giây;
 *   - "dồn": mọi máy gửi liên tục không nghỉ (tìm trần số hóa đơn/giây);
 *   - đồng bộ danh mục cả bộ (lần đầu) ở X mã, rồi nhập thêm cho đủ Y mã và đo lại + đồng bộ phần thay đổi.
 * Trong lúc tải: đo thời gian từng lệnh thanh toán (p50/p95/p99), số phiên chờ khóa (lấy mẫu mỗi giây), deadlock (pg_stat_database).
 * Cuối cùng: tắt API, chạy bộ kiểm bất biến (gồm bất biến 9 — chạy lại toàn bộ sổ kho) → phải 0 lỗi.
 * Kết quả in ra màn hình + ghi `tooling/tai/ket-qua/<giờ>.json` và `.md`.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import ExcelJS from 'exceljs'
import pg from 'pg'
import { migrate } from '@kiot/db-schema'
import { seed, DEMO_PASSWORD } from '@kiot/db-schema/seed'
import { allInvariants } from '@kiot/test-kit'

const { values: o } = parseArgs({
  options: {
    'chi-nhanh': { type: 'string', default: '50' },
    may: { type: 'string', default: '3' },
    'ma-hang': { type: 'string', default: '2000' },
    'hd-gio': { type: 'string', default: '70' },
    'he-so': { type: 'string', default: '1,5' },
    phut: { type: 'string', default: '5' },
    'don-giay': { type: 'string', default: '60' },
    'dong-bo': { type: 'string', default: '20000' },
    port: { type: 'string', default: '3900' },
    'pool-api': { type: 'string', default: '20' },
    offline: { type: 'string', default: '300' },
  },
})
const int = (k: keyof typeof o) => Number.parseInt(String(o[k]), 10)
const BRANCHES = int('chi-nhanh')
const DEVICES = int('may')
const PRODUCTS = int('ma-hang')
const PER_HOUR = int('hd-gio')
const FACTORS = String(o['he-so'])
  .split(',')
  .map((x) => Number.parseFloat(x))
  .filter((x) => x > 0)
const PHASE_MS = Number.parseFloat(String(o.phut)) * 60_000
const BURST_MS = int('don-giay') * 1000
const SYNC_TOTAL = int('dong-bo')
const PORT = int('port')
const OFFLINE_N = int('offline')
const BASE = `http://localhost:${PORT}`
const HOT = 100 // số mã "bán chạy" (60% lượt chọn hàng rơi vào đây)

const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres'
const dbUrl = (() => {
  const u = new URL(adminUrl)
  u.pathname = '/kiot_tai'
  return u.toString()
})()
const root = new URL('../../', import.meta.url).pathname
const t0 = Date.now()
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s] ${s}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ───────────────────────── HTTP ─────────────────────────
interface Res {
  status: number
  body: any // eslint-disable-line @typescript-eslint/no-explicit-any -- JSON trả về
  ms: number
  bytes: number
}
async function call(
  method: string,
  path: string,
  c: { token?: string; branch?: string; body?: unknown; key?: string; form?: FormData } = {},
): Promise<Res> {
  const h: Record<string, string> = {}
  if (!c.form) h['content-type'] = 'application/json'
  if (c.token) h.authorization = `Bearer ${c.token}`
  if (c.branch) h['x-branch-id'] = c.branch
  if (c.key) h['idempotency-key'] = c.key
  const s = performance.now()
  const r = await fetch(BASE + path, {
    method,
    headers: h,
    body: c.form ?? (c.body === undefined ? undefined : JSON.stringify(c.body)),
  })
  const text = await r.text()
  const ms = performance.now() - s
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: r.status, body, ms, bytes: text.length }
}
const must = (r: Res, what: string, status = [200, 201]) => {
  if (!status.includes(r.status))
    throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
  return r.body
}

// ───────────────────────── Đo ─────────────────────────
const pct = (xs: number[], p: number) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!
}
const r0 = (x: number) => Math.round(x)
interface PhaseResult {
  phase: string
  seconds: number
  sent: number
  ok: number
  errors: Record<string, number>
  perSec: number
  p50: number
  p95: number
  p99: number
  max: number
  over1s: number
  readP95: number
  lockWaitMax: number
  lockWaitSamplesWithWait: number
  longestLockWaitMs: number
  deadlocks: number
}

async function dbStats(pool: pg.Pool) {
  const r = await pool.query(
    `SELECT deadlocks::text AS d, xact_commit::text AS c, xact_rollback::text AS rb FROM pg_stat_database WHERE datname = 'kiot_tai'`,
  )
  return { deadlocks: Number.parseInt(r.rows[0].d, 10) }
}
/** Lấy mẫu mỗi giây: số phiên đang chờ khóa + phiên chờ lâu nhất. */
function lockSampler(pool: pg.Pool) {
  let stop = false
  let max = 0
  let withWait = 0
  let longest = 0
  const loop = (async () => {
    while (!stop) {
      const r = await pool.query(
        `SELECT count(*)::int AS n, COALESCE(max(EXTRACT(EPOCH FROM now() - state_change) * 1000), 0)::float AS ms
           FROM pg_stat_activity WHERE datname = 'kiot_tai' AND wait_event_type = 'Lock'`,
      )
      const n = r.rows[0].n as number
      max = Math.max(max, n)
      if (n > 0) withWait++
      longest = Math.max(longest, r.rows[0].ms as number)
      await sleep(1000)
    }
  })()
  return async () => {
    stop = true
    await loop
    return { max, withWait, longest: r0(longest) }
  }
}

// ───────────────────────── Dữ liệu ─────────────────────────
interface Device {
  branchId: string
  warehouseId: string
  token: string
  refresh: string
  username: string
  deviceCode: string
  deviceId: string
}
interface World {
  admin: string
  branches: { id: string; code: string; warehouseId: string; managerToken: string }[]
  devices: Device[]
  products: { id: string; price: bigint }[]
  /** Giờ lập phiếu nhập đầu kỳ từng chi nhánh (hóa đơn offline đến muộn ghi giờ bán trước mốc này). */
  receivedAt: Map<string, Date>
}

async function prepareDb() {
  const c = new pg.Client({ connectionString: adminUrl })
  await c.connect()
  await c.query(`DROP DATABASE IF EXISTS kiot_tai WITH (FORCE)`)
  await c.query(`CREATE DATABASE kiot_tai`)
  await c.end()
  await migrate(dbUrl)
  await seed(dbUrl)
}

function startApi(): ChildProcess {
  const p = spawn('node', ['--import', '@swc-node/register/esm-register', 'src/main.ts'], {
    cwd: `${root}apps/api`,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_URL: dbUrl,
      DB_POOL_MAX: String(o['pool-api']),
      NODE_ENV: 'production',
      JWT_SECRET: process.env.JWT_SECRET ?? randomUUID(),
      OUTBOX_WORKER: '0',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  return p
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
  throw new Error('API không khởi động được')
}
const stopApi = (p: ChildProcess) =>
  new Promise<void>((res) => {
    p.once('exit', () => res())
    p.kill('SIGTERM')
  })

const priceOf = (i: number) => BigInt(5000 + (i % 50) * 1000)

async function productFile(from: number, to: number): Promise<Blob> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Hàng hóa')
  ws.addRow(['Mã hàng', 'Mã vạch', 'Tên hàng', 'Nhóm hàng', 'Đơn vị tính', 'Giá bán'])
  for (let i = from; i < to; i++)
    ws.addRow([
      `T${String(i).padStart(6, '0')}`,
      `89${String(i).padStart(11, '0')}`,
      `Hàng thử tải số ${i}`,
      `Thử tải>>Nhóm ${i % 40}`,
      'Cái',
      priceOf(i).toString(),
    ])
  const buf = await wb.xlsx.writeBuffer()
  return new Blob([buf])
}
async function importProducts(admin: string, branch: string, from: number, to: number) {
  const s = performance.now()
  // File lớn → chia 5.000 dòng / lần (giống người dùng nhập nhiều file).
  for (let a = from; a < to; a += 5000) {
    const form = new FormData()
    form.append('file', await productFile(a, Math.min(to, a + 5000)), 'hang.xlsx')
    const r = await call('POST', '/api/v1/catalog/products/import?duplicate=STOP', {
      token: admin,
      branch,
      form,
    })
    must(r, `nhập Excel ${a}→${Math.min(to, a + 5000)}`)
  }
  return r0(performance.now() - s)
}

async function setup(pool: pg.Pool): Promise<{ w: World; timings: Record<string, number> }> {
  const timings: Record<string, number> = {}
  const login = async (username: string, deviceCode?: string) =>
    must(
      await call('POST', '/api/v1/auth/login', { body: { username, password: DEMO_PASSWORD, deviceCode } }),
      `đăng nhập ${username}`,
    )
  const admin = (await login('admin')).accessToken as string
  const q = (s: string, p: unknown[] = []) => pool.query(s, p).then((r) => r.rows)
  const roles = Object.fromEntries((await q(`SELECT name, id FROM roles`)).map((x) => [x.name, x.id]))
  let existing = await q(
    `SELECT b.id, b.code, w.id AS wh FROM branches b JOIN warehouses w ON w.branch_id = b.id AND w.is_default ORDER BY b.created_at, b.code`,
  )
  const first = existing[0].id as string
  log(`Tạo ${BRANCHES - existing.length} chi nhánh…`)
  for (let i = existing.length; i < BRANCHES; i++)
    must(
      await call('POST', '/api/v1/platform/branches', {
        token: admin,
        branch: first,
        body: { code: `TT${String(i + 1).padStart(2, '0')}`, name: `Chi nhánh thử tải ${i + 1}` },
      }),
      'tạo chi nhánh',
    )
  existing = await q(
    `SELECT b.id, b.code, w.id AS wh FROM branches b JOIN warehouses w ON w.branch_id = b.id AND w.is_default ORDER BY b.created_at, b.code`,
  )
  const brs = existing.slice(0, BRANCHES)

  log(`Nhập ${PRODUCTS} mã hàng bằng file Excel…`)
  timings[`nhapExcel${PRODUCTS}`] = await importProducts(admin, first, 0, PRODUCTS)
  const prods = await q(`SELECT id, code FROM products WHERE code LIKE 'T%' ORDER BY code`)
  const products = prods.map((p) => ({
    id: p.id as string,
    price: priceOf(Number.parseInt(p.code.slice(1), 10)),
  }))

  log(`Phiếu nhập đầu kỳ ${PRODUCTS} dòng (1.000 dòng / phiếu) × ${BRANCHES} chi nhánh…`)
  const receiptMs: number[] = []
  const receivedAt = new Map<string, Date>()
  for (const b of brs) {
    const sup = must(
      await call('POST', '/api/v1/partners/suppliers', {
        token: admin,
        branch: b.id,
        body: { name: `NCC thử tải ${b.code}` },
      }),
      'tạo NCC',
    ).id
    receivedAt.set(b.id, new Date())
    for (let a = 0; a < products.length; a += 1000) {
      const r = await call('POST', '/api/v1/purchasing/purchase-receipts', {
        token: admin,
        branch: b.id,
        key: randomUUID(),
        body: {
          action: 'complete',
          warehouseId: b.wh,
          supplierId: sup,
          lines: products
            .slice(a, a + 1000)
            .map((p) => ({ productId: p.id, qty: '1000', unitPrice: ((p.price * 6n) / 10n).toString() })),
        },
      })
      must(r, `phiếu nhập ${b.code}`)
      receiptMs.push(r.ms)
    }
  }
  timings.phieuNhapDauKyP50 = r0(pct(receiptMs, 50))
  timings.phieuNhapDauKyMax = r0(Math.max(...receiptMs))

  log(`Tạo ${BRANCHES * DEVICES} máy bán + thu ngân + mở ca…`)
  const branches: World['branches'] = []
  const devices: Device[] = []
  for (const b of brs) {
    const qlName = `ql_${b.code.toLowerCase()}`
    must(
      await call('POST', '/api/v1/platform/users', {
        token: admin,
        branch: b.id,
        body: {
          username: qlName,
          password: DEMO_PASSWORD,
          displayName: `Quản lý ${b.code}`,
          branchRoles: [{ branchId: b.id, roleId: roles['Quản lý chi nhánh'] }],
        },
      }),
      'tạo quản lý',
    )
    const ql = await login(qlName)
    branches.push({ id: b.id, code: b.code, warehouseId: b.wh, managerToken: ql.accessToken })
    for (let k = 1; k <= DEVICES; k++) {
      const username = `tn_${b.code.toLowerCase()}_${k}`
      must(
        await call('POST', '/api/v1/platform/users', {
          token: admin,
          branch: b.id,
          body: {
            username,
            password: DEMO_PASSWORD,
            displayName: `Thu ngân ${k} ${b.code}`,
            branchRoles: [{ branchId: b.id, roleId: roles['Thu ngân'] }],
          },
        }),
        'tạo thu ngân',
      )
      const dev = must(
        await call('POST', '/api/v1/platform/devices', {
          token: admin,
          branch: b.id,
          body: { name: `Máy ${k} ${b.code}` },
        }),
        'đăng ký máy',
      )
      const l = await login(username, dev.code)
      must(
        await call('POST', '/api/v1/sales/shifts/open', {
          token: l.accessToken,
          branch: b.id,
          key: randomUUID(),
          body: { openingCash: '0' },
        }),
        'mở ca',
      )
      devices.push({
        branchId: b.id,
        warehouseId: b.wh,
        token: l.accessToken,
        refresh: l.refreshToken,
        username,
        deviceCode: dev.code,
        deviceId: dev.id,
      })
    }
  }
  return { w: { admin, branches, devices, products, receivedAt }, timings }
}

// ───────────────────────── Tải ─────────────────────────
function pickLines(w: World) {
  const n = 1 + Math.floor(Math.random() * 6)
  const chosen = new Map<string, { productId: string; qty: string; price: bigint }>()
  while (chosen.size < n) {
    const i =
      Math.random() < 0.6
        ? Math.floor(Math.random() * Math.min(HOT, w.products.length))
        : Math.floor(Math.random() * w.products.length)
    const p = w.products[i]!
    if (!chosen.has(p.id))
      chosen.set(p.id, { productId: p.id, qty: String(1 + Math.floor(Math.random() * 3)), price: p.price })
  }
  return [...chosen.values()]
}
async function refreshIfNeeded(d: Device & { at?: number }) {
  if (d.at && Date.now() - d.at < 10 * 60_000) return
  if (d.at) {
    const r = must(
      await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: d.refresh } }),
      'làm mới phiên',
    )
    d.token = r.accessToken
    d.refresh = r.refreshToken
  }
  d.at = Date.now()
}
async function sellOnce(w: World, d: Device, lat: number[], errors: Record<string, number>) {
  await refreshIfNeeded(d)
  const lines = pickLines(w)
  const total = lines.reduce((s, l) => s + l.price * BigInt(l.qty), 0n)
  const r = await call('POST', '/api/v1/sales/invoices', {
    token: d.token,
    branch: d.branchId,
    key: randomUUID(),
    body: {
      warehouseId: d.warehouseId,
      lines: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      payments: [{ method: 'CASH', amount: total.toString() }],
      expectedTotal: total.toString(),
    },
  })
  if (r.status === 201 || r.status === 200) lat.push(r.ms)
  else {
    const code = `${r.status} ${r.body?.code ?? r.body?.error?.code ?? ''}`.trim()
    errors[code] = (errors[code] ?? 0) + 1
  }
}

async function runPhase(
  pool: pg.Pool,
  w: World,
  name: string,
  durationMs: number,
  mode: { factor: number } | 'burst',
): Promise<PhaseResult> {
  log(`Pha "${name}" ${r0(durationMs / 1000)} giây…`)
  const lat: number[] = []
  const reads: number[] = []
  const errors: Record<string, number> = {}
  let sent = 0
  const d0 = await dbStats(pool)
  const stopLocks = lockSampler(pool)
  const end = Date.now() + durationMs
  const s = performance.now()
  const workers = w.devices.map(async (d) => {
    const meanGapMs = mode === 'burst' ? 0 : (3600_000 * DEVICES) / (PER_HOUR * mode.factor)
    // Lệch pha ban đầu để các máy không bắn cùng lúc.
    if (mode !== 'burst') await sleep(Math.random() * Math.min(meanGapMs, durationMs))
    while (Date.now() < end) {
      sent++
      try {
        await sellOnce(w, d, lat, errors)
      } catch (e) {
        const k = `lỗi mạng ${(e as Error).message.slice(0, 40)}`
        errors[k] = (errors[k] ?? 0) + 1
      }
      if (mode !== 'burst')
        await sleep(Math.min(-Math.log(1 - Math.random()) * meanGapMs, Math.max(0, end - Date.now())))
    }
  })
  // Quản lý xem Tổng quan mỗi 30 giây (tải đọc song song).
  const readers =
    mode === 'burst'
      ? []
      : w.branches.map(async (b) => {
          await sleep(Math.random() * Math.min(30_000, durationMs))
          while (Date.now() < end) {
            const r = await call('GET', '/api/v1/reports/dashboard', { token: b.managerToken, branch: b.id })
            if (r.status === 200) reads.push(r.ms)
            else errors[`đọc ${r.status}`] = (errors[`đọc ${r.status}`] ?? 0) + 1
            await sleep(Math.min(30_000, Math.max(0, end - Date.now())))
          }
        })
  await Promise.all([...workers, ...readers])
  const seconds = (performance.now() - s) / 1000
  const locks = await stopLocks()
  const d1 = await dbStats(pool)
  return {
    phase: name,
    seconds: r0(seconds),
    sent,
    ok: lat.length,
    errors,
    perSec: Math.round((lat.length / seconds) * 100) / 100,
    p50: r0(pct(lat, 50)),
    p95: r0(pct(lat, 95)),
    p99: r0(pct(lat, 99)),
    max: r0(lat.length ? Math.max(...lat) : 0),
    over1s: lat.filter((x) => x > 1000).length,
    readP95: r0(pct(reads, 95)),
    lockWaitMax: locks.max,
    lockWaitSamplesWithWait: locks.withWait,
    longestLockWaitMs: locks.longest,
    deadlocks: d1.deadlocks - d0.deadlocks,
  }
}

// ───────────────────────── Hóa đơn offline đến muộn ─────────────────────────
/**
 * 1 máy bán mất mạng cả buổi sáng (bán trước giờ nhập hàng đầu kỳ) rồi gửi lên một lúc, mỗi lô 20 hóa đơn như máy bán thật.
 * Hóa đơn chen vào quá khứ → bộ tính lại giá vốn chạy lại các chứng từ sau nó (điểm nặng nhất của S18 / S19).
 */
async function offlineLate(w: World, n: number, maxLines: number) {
  const b = w.branches[1] ?? w.branches[0]!
  const cashier = w.devices.find((d) => d.branchId === b.id)!
  log(`Máy offline gửi muộn: ${n} hóa đơn (1–${maxLines} dòng) ở ${b.code}, lô 20…`)
  const dev = must(
    await call('POST', '/api/v1/platform/devices', {
      token: w.admin,
      branch: b.id,
      body: { name: `Máy offline ${maxLines}` },
    }),
    'đăng ký máy offline',
  )
  const l = must(
    await call('POST', '/api/v1/auth/login', {
      body: { username: cashier.username, password: DEMO_PASSWORD, deviceCode: dev.code },
    }),
    'đăng nhập máy offline',
  )
  const end = w.receivedAt.get(b.id)!.getTime() - 60_000
  const start = end - 3 * 3600_000
  const items = Array.from({ length: n }, (_, i) => {
    const soldAt = new Date(start + ((end - start) * i) / n)
    const k = 1 + Math.floor(Math.random() * maxLines)
    const chosen = new Map<string, bigint>()
    while (chosen.size < k) {
      const p = w.products[Math.floor(Math.random() * Math.min(HOT, w.products.length))]!
      chosen.set(p.id, p.price)
    }
    const total = [...chosen.values()].reduce((a, x) => a + x, 0n).toString()
    return {
      clientUuid: randomUUID(),
      deviceSeq: i + 1,
      code: `HDO-${dev.code}-${String(i + 1).padStart(6, '0')}`,
      deviceSoldAt: soldAt.toISOString(),
      clockOffsetMs: 0,
      clockSampledAt: new Date(soldAt.getTime() - 60_000).toISOString(),
      monotonicElapsedMs: 60_000,
      catalogTxid: '1',
      cashierId: l.user.id,
      invoice: {
        customerId: null,
        lines: [...chosen].map(([productId, price]) => ({
          productId,
          qty: '1',
          unitPrice: price.toString(),
          basePrice: price.toString(),
          vatRate: '0',
        })),
        payments: [{ method: 'CASH', amount: total }],
        taxMode: 'NONE',
        cashRounding: 'NONE',
        computed: { payable: total, total, preTaxTotal: total, vatTotal: '0' },
      },
    }
  })
  const batchMs: number[] = []
  const statuses: Record<string, number> = {}
  const s = performance.now()
  for (let a = 0; a < items.length; a += 20) {
    const r = await call('POST', '/api/v1/sync/offline-invoices', {
      token: l.accessToken,
      branch: b.id,
      body: { items: items.slice(a, a + 20) },
    })
    must(r, 'gửi lô offline')
    batchMs.push(r.ms)
    for (const x of r.body) statuses[x.status] = (statuses[x.status] ?? 0) + 1
  }
  return {
    hoaDon: n,
    dongToiDa: maxLines,
    tongGiay: Math.round((performance.now() - s) / 100) / 10,
    loP50: r0(pct(batchMs, 50)),
    loP95: r0(pct(batchMs, 95)),
    loMax: r0(Math.max(...batchMs)),
    ketQua: statuses,
  }
}

// ───────────────────────── Đồng bộ danh mục ─────────────────────────
async function syncAll(d: Device, fromTxid: string | null) {
  await refreshIfNeeded(d)
  const s = performance.now()
  let bytes = 0
  let rows = 0
  const sess = must(
    await call('POST', '/api/v1/sync/sessions', {
      token: d.token,
      branch: d.branchId,
      body: { deviceId: d.deviceId, fromTxid },
    }),
    'mở phiên đồng bộ',
  )
  for (const entity of sess.entities as string[]) {
    let cursor: string | null = null
    do {
      const qs = new URLSearchParams({ entity, limit: '1000', ...(cursor ? { cursor } : {}) })
      const r = await call('GET', `/api/v1/sync/sessions/${sess.sessionId}/changes?${qs}`, {
        token: d.token,
        branch: d.branchId,
      })
      const page = must(r, `đồng bộ ${entity}`)
      bytes += r.bytes
      rows += page.items.length
      cursor = page.nextCursor
    } while (cursor)
  }
  must(
    await call('POST', `/api/v1/sync/sessions/${sess.sessionId}/finish`, {
      token: d.token,
      branch: d.branchId,
      body: {},
    }),
    'kết thúc đồng bộ',
  )
  return { ms: r0(performance.now() - s), rows, kb: r0(bytes / 1024), upper: sess.upperTxid as string }
}

// ───────────────────────── Chạy ─────────────────────────
async function main() {
  const out: Record<string, unknown> = {
    thamSo: {
      BRANCHES,
      DEVICES,
      PRODUCTS,
      PER_HOUR,
      FACTORS,
      phut: o.phut,
      donGiay: BURST_MS / 1000,
      SYNC_TOTAL,
    },
    may: {
      cpu: (await import('node:os')).cpus().length,
      ramGB: r0((await import('node:os')).totalmem() / 2 ** 30),
    },
  }
  log('Tạo CSDL kiot_tai…')
  await prepareDb()
  const pool = new pg.Pool({ connectionString: dbUrl, max: 3 })
  const api = startApi()
  try {
    await waitApi()
    const { w, timings } = await setup(pool)
    out.dungDuLieu = timings
    const phases: PhaseResult[] = []
    for (const f of FACTORS) phases.push(await runPhase(pool, w, `mức ${f}×`, PHASE_MS, { factor: f }))
    if (BURST_MS > 0) phases.push(await runPhase(pool, w, 'dồn (không nghỉ)', BURST_MS, 'burst'))
    out.phas = phases
    out.offlineMuon = [await offlineLate(w, OFFLINE_N, 6), await offlineLate(w, Math.min(OFFLINE_N, 40), 40)]

    const sync: Record<string, unknown> = {}
    const d = w.devices[0]!
    const full1 = await syncAll(d, null)
    sync[`toanBo_${PRODUCTS}`] = full1
    if (SYNC_TOTAL > PRODUCTS) {
      log(`Nhập thêm cho đủ ${SYNC_TOTAL} mã…`)
      sync[`nhapExcelThem_${SYNC_TOTAL - PRODUCTS}_ms`] = await importProducts(
        w.admin,
        w.branches[0]!.id,
        PRODUCTS,
        SYNC_TOTAL,
      )
      sync[`thayDoi_sauNhap`] = await syncAll(d, full1.upper)
      sync[`toanBo_${SYNC_TOTAL}`] = await syncAll(w.devices[1] ?? d, null)
    }
    out.dongBo = sync
  } finally {
    await stopApi(api)
  }
  log('Chạy bộ kiểm bất biến (gồm chạy lại toàn bộ sổ kho)…')
  const s = performance.now()
  const problems = await allInvariants().runAll(pool)
  out.batBien = { loi: problems.length, ms: r0(performance.now() - s), mau: problems.slice(0, 5) }
  const counts = (
    await pool.query(
      `SELECT (SELECT count(*) FROM invoices)::int AS hd, (SELECT count(*) FROM stock_movements)::int AS sm`,
    )
  ).rows[0]
  out.soLuong = counts
  await pool.end()

  const lines = [
    `# Kết quả thử tải ${new Date().toISOString()}`,
    '',
    `Tham số: ${JSON.stringify(out.thamSo)} · máy: ${JSON.stringify(out.may)}`,
    '',
    '| Pha | Giây | HĐ thành công / gửi | HĐ/giây | p50 | p95 | p99 | max (ms) | > 1 giây | Tổng quan p95 | Chờ khóa (tối đa phiên / số giây có chờ / lâu nhất ms) | Deadlock | Lỗi |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...(out.phas as PhaseResult[]).map(
      (p) =>
        `| ${p.phase} | ${p.seconds} | ${p.ok} / ${p.sent} | ${p.perSec} | ${p.p50} | ${p.p95} | ${p.p99} | ${p.max} | ${p.over1s} | ${p.readP95 || '—'} | ${p.lockWaitMax} / ${p.lockWaitSamplesWithWait} / ${p.longestLockWaitMs} | ${p.deadlocks} | ${JSON.stringify(p.errors)} |`,
    ),
    '',
    `Dựng dữ liệu: ${JSON.stringify(out.dungDuLieu)}`,
    '',
    `Hóa đơn offline đến muộn (chen trước phiếu nhập): ${JSON.stringify(out.offlineMuon)}`,
    '',
    `Đồng bộ danh mục: ${JSON.stringify(out.dongBo)}`,
    '',
    `Bất biến: ${JSON.stringify(out.batBien)} · số lượng: ${JSON.stringify(out.soLuong)}`,
  ]
  const md = lines.join('\n')
  console.log('\n' + md)
  mkdirSync(`${root}tooling/tai/ket-qua`, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  writeFileSync(`${root}tooling/tai/ket-qua/${stamp}.json`, JSON.stringify(out, null, 2))
  writeFileSync(`${root}tooling/tai/ket-qua/${stamp}.md`, md + '\n')
  if (problems.length) process.exitCode = 1
}

await main()
