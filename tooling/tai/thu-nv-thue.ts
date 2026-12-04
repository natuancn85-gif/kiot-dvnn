/**
 * Chạy thử 2 module mới trên bản thử: Nhân viên (NV1 — CR-038) và Thuế & Kế toán (CR-037). Chỉ dùng API.
 *
 * Dựa trên dữ liệu đợt thử nhiều tài khoản (`ten-mien.ts`: tài khoản tt01…tt10, hóa đơn tt bán): tạo ca, nhân viên NVTT…
 * (liên kết tt01…tt10), bảng hoa hồng, lịch, chấm công có đi muộn / về sớm / làm thêm / ca đêm / nghỉ; lập bảng lương,
 * TỰ TÍNH lương chính / làm thêm / phụ cấp / giảm trừ / thưởng và so với app, so doanh thu từng người với báo cáo bán hàng
 * theo nhân viên; chốt, trả lương (gửi lại cùng khóa, 2 người trả cùng lúc), hủy phiếu chi → "còn phải trả" lại; quỹ tiền mặt
 * giảm đúng số đã trả. Thuế: thiết lập, 6 sổ, so S1a với báo cáo bán hàng, tờ khai quý (nháp / xóa / nộp / bổ sung),
 * HĐĐT thử nghiệm (phát hành, gửi lại, phát hành cùng lúc, hủy hóa đơn đã phát hành bị chặn, hủy và phát hành cùng lúc).
 * Cuối: "Kiểm tra số liệu" toàn bộ.
 *
 * Chạy:  KIOT_ADMIN_PASS=… pnpm exec tsx tooling/tai/thu-nv-thue.ts --base http://localhost:8090 --tu 2026-12-01 --den 2026-12-04
 *        (--tu-dung: dùng CSDL kiot_ten_mien đã có trên máy này, tự bật API ở cổng 3910)
 * Kết quả: tooling/tai/ket-qua/nv-thue-<giờ>.md + .json. Mã thoát ≠ 0 khi có lỗi.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- đọc JSON trả về */
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

const { values: o } = parseArgs({
  options: {
    base: { type: 'string' },
    'tu-dung': { type: 'boolean', default: false },
    admin: { type: 'string', default: 'admin' },
    tu: { type: 'string' },
    den: { type: 'string' },
    'ket-qua': { type: 'string' },
  },
})
const LOCAL = o['tu-dung']
const LOCAL_PORT = 3910
const BASE = (LOCAL ? `http://localhost:${LOCAL_PORT}` : String(o.base ?? '')).replace(/\/+$/, '')
if (!BASE) throw new Error('Thiếu --base (hoặc --tu-dung)')
const ADMIN_PASS = process.env.KIOT_ADMIN_PASS ?? (LOCAL ? '123456' : '')
if (!ADMIN_PASS) throw new Error('Thiếu biến KIOT_ADMIN_PASS')
const root = new URL('../../', import.meta.url).pathname
const OUT = o['ket-qua'] ?? `${root}tooling/tai/ket-qua`
mkdirSync(OUT, { recursive: true })
const PASS_FILE = `${OUT}/.mat-khau-tt`
const TT_PASS =
  process.env.KIOT_TT_PASS ?? (existsSync(PASS_FILE) ? readFileSync(PASS_FILE, 'utf8').trim() : '')
const vnToday = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)
const TO = o.den ?? vnToday
const FROM = o.tu ?? `${TO.slice(0, 8)}01`
const days = (() => {
  const out: string[] = []
  for (
    let d = new Date(`${FROM}T00:00:00Z`);
    d <= new Date(`${TO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1)
  )
    out.push(d.toISOString().slice(0, 10))
  return out
})()

const t0 = Date.now()
const log = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s] ${s}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const B = (s: unknown) => {
  const t = String(s ?? '0')
  return BigInt(t.includes('.') ? t.replace(/\.0+$/, '') : t)
}
/** Làm tròn VNĐ nửa lên cho phân số a/b (a, b ≥ 0). */
const rdiv = (a: bigint, b: bigint) => (2n * a + b) / (2n * b)

// ───────────── HTTP ─────────────
interface Res {
  status: number
  body: any
  ms: number
}
let calls = 0
let sys5xx = 0
const slow: { op: string; ms: number }[] = []
async function call(
  method: string,
  path: string,
  c: { token?: string; branch?: string; body?: unknown; key?: string } = {},
): Promise<Res> {
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (c.token) h.authorization = `Bearer ${c.token}`
  if (c.branch) h['x-branch-id'] = c.branch
  if (c.key) h['idempotency-key'] = c.key
  const s = performance.now()
  calls++
  try {
    const r = await fetch(BASE + path, {
      method,
      headers: h,
      body: c.body === undefined ? undefined : JSON.stringify(c.body),
      signal: AbortSignal.timeout(60_000),
    })
    const text = await r.text()
    const ms = performance.now() - s
    let body: any = null
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      body = { message: text.slice(0, 200) }
    }
    if (r.status >= 500) sys5xx++
    if (ms > 2000) slow.push({ op: `${method} ${path.split('?')[0]}`, ms: Math.round(ms) })
    return { status: r.status, body, ms }
  } catch (e) {
    return {
      status: 0,
      body: { code: 'MANG', message: String((e as Error).message) },
      ms: performance.now() - s,
    }
  }
}
const ok = (r: Res) => r.status >= 200 && r.status < 300
const must = (r: Res, what: string) => {
  if (!ok(r)) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
  return r.body
}
const brief = (r: Res) =>
  `HTTP ${r.status}${r.body?.code ? ` ${r.body.code}` : ''}: ${String(r.body?.message ?? '').slice(0, 160)}`

// ───────────── Ghi kết quả ─────────────
interface Check {
  nhom: string
  ten: string
  dat: boolean
  chiTiet?: string
}
const checks: Check[] = []
let nhom = ''
const check = (ten: string, dat: boolean, chiTiet?: string) => {
  checks.push({ nhom, ten, dat, chiTiet })
  log(`${dat ? 'ĐẠT ' : 'LỖI '} ${ten}${chiTiet ? ` — ${chiTiet}` : ''}`)
}
const expectErr = (ten: string, r: Res, codes: string[]) =>
  check(ten, !ok(r) && r.status < 500 && (!codes.length || codes.includes(r.body?.code)), brief(r))
const eq = (ten: string, got: unknown, want: unknown) =>
  check(ten, String(got) === String(want), `app ${got} · tự tính ${want}`)

// ───────────── Tự dựng (thử công cụ) ─────────────
let localApi: ChildProcess | null = null
async function bootLocal() {
  const u = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres')
  u.pathname = '/kiot_ten_mien'
  const { migrate } = await import('@kiot/db-schema')
  await migrate(u.toString())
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
      OUTBOX_WORKER: '1',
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

// ───────────── Thế giới ─────────────
interface Br {
  id: string
  code: string
  cash: string
}
let ADMIN = ''
const brs: Br[] = []
const A = (b: Br) => ({ token: ADMIN, branch: b.id })
const users = new Map<string, { id: string; branchId: string }>() // tt01 → id

async function login(username: string, password: string) {
  return must(
    await call('POST', '/api/v1/auth/login', { body: { username, password } }),
    `đăng nhập ${username}`,
  )
}

async function prepare() {
  ADMIN = (await login(String(o.admin), ADMIN_PASS)).accessToken
  const me = must(await call('GET', '/api/v1/auth/me', { token: ADMIN }), 'tài khoản chủ')
  if (!me.user?.isOwner) throw new Error('--admin phải là Chủ cửa hàng')
  const list = (me.branches as any[]).filter((b) => b.status === 'ACTIVE').slice(0, 2)
  for (const b of list) {
    const fl = must(await call('GET', '/api/v1/cashbook/funds', { token: ADMIN, branch: b.id }), 'quỹ')
      .items as any[]
    const cash = fl.find((f) => f.type === 'CASH' && f.branchId === b.id)
    if (!cash) throw new Error(`Chi nhánh ${b.code} thiếu quỹ tiền mặt`)
    brs.push({ id: b.id, code: b.code, cash: cash.id })
  }
  const ul = must(await call('GET', '/api/v1/platform/users?limit=200&q=tt', A(brs[0]!)), 'người dùng')
    .items as any[]
  for (let i = 1; i <= 10; i++) {
    const u = `tt${String(i).padStart(2, '0')}`
    const x = ul.find((y) => y.username === u)
    if (!x) throw new Error(`Chưa có tài khoản ${u} — chạy ten-mien.ts trước`)
    users.set(u, { id: x.id, branchId: brs[i >= 4 && i <= 6 ? 1 : i === 8 ? 1 : 0]!.id })
  }
  log(`Chi nhánh ${brs.map((b) => b.code).join(', ')} · kỳ ${FROM} → ${TO} (${days.length} ngày)`)
}

// ───────────── Nhân viên ─────────────
const SHIFT = { sang: ['08:00', '12:00'], chieu: ['13:00', '17:00'], dem: ['22:00', '06:00'] } as const
const shiftIds = new Map<string, Map<string, string>>() // branch → tên ca → id
interface Emp {
  id: string
  code: string
  user: string
  br: Br
  basis: 'SHIFT' | 'HOUR' | 'STANDARD_DAY' | 'FIXED' | null
  rate: bigint
  std: number
  night: boolean
}
const emps: Emp[] = []
const SALARY = (basis: Emp['basis'], rate: bigint, commissionTableId: string | null) => ({
  basis,
  baseRate: rate.toString(),
  standardDays: 26,
  overtimePerHour: '40000',
  bonusTiers: [
    { fromRevenue: '1', kind: 'PERCENT', value: '1' },
    { fromRevenue: '50000000', kind: 'AMOUNT', value: '700000' },
  ],
  allowances: [
    { name: 'Ăn trưa', kind: 'PER_DAY', amount: '30000' },
    { name: 'Xăng xe', kind: 'MONTHLY', amount: '200000' },
  ],
  deductions: [
    { name: 'Đi muộn', kind: 'LATE', amount: '20000' },
    { name: 'Về sớm', kind: 'EARLY', amount: '10000' },
    { name: 'Đồng phục', kind: 'FIXED', amount: '50000' },
  ],
  commissionTableId,
})

async function hrSetup() {
  nhom = 'Nhân viên — thiết lập'
  // Ca làm việc mỗi chi nhánh
  for (const b of brs) {
    const have = must(await call('GET', '/api/v1/hr/shifts?all=true', A(b)), 'ca').items as any[]
    const m = new Map<string, string>()
    for (const [k, [s, e]] of Object.entries(SHIFT)) {
      const name = `Ca ${k} TT`
      const x = have.find((y) => y.name === name)
      m.set(
        k,
        x?.id ??
          must(
            await call('POST', '/api/v1/hr/shifts', { ...A(b), body: { name, startTime: s, endTime: e } }),
            `tạo ${name}`,
          ).id,
      )
    }
    shiftIds.set(b.id, m)
  }
  check('Tạo / dùng lại 3 ca (sáng, chiều, đêm qua ngày) ở 2 chi nhánh', true)
  const badShift = await call('POST', '/api/v1/hr/shifts', {
    ...A(brs[0]!),
    body: { name: 'Sai giờ', startTime: '25:00', endTime: '08:00' },
  })
  expectErr('Ca giờ sai (25:00) bị từ chối', badShift, [])

  // Bảng hoa hồng: 2% mọi hàng thử (theo nhóm cha "Thử nhiều người" nếu có), hàng TT-0001 = 500đ / cái
  const cats = must(await call('GET', '/api/v1/accounting/tax-groups', A(brs[0]!)), 'nhóm hàng')
    .categories as any[]
  const ttCats = cats.filter((c) => /Thử nhiều người|Nhóm \d+/.test(c.name ?? ''))
  const p1 = (
    must(await call('GET', '/api/v1/catalog/products?q=TT-0001&limit=5', A(brs[0]!)), 'hàng').items as any[]
  ).find((p) => p.code === 'TT-0001')
  const items = [
    ...ttCats.map((c) => ({ categoryId: c.id, kind: 'PERCENT', value: '2' })),
    ...(p1 ? [{ productId: p1.id, kind: 'AMOUNT', value: '500' }] : []),
  ]
  const tables = must(await call('GET', '/api/v1/hr/commission-tables', A(brs[0]!)), 'bảng hoa hồng')
    .items as any[]
  let ct = tables.find((t) => t.name === 'Hoa hồng thử TT')
  if (!ct)
    ct = must(
      await call('POST', '/api/v1/hr/commission-tables', {
        ...A(brs[0]!),
        body: { name: 'Hoa hồng thử TT', items },
      }),
      'tạo bảng hoa hồng',
    )
  check(`Bảng hoa hồng: ${ttCats.length} nhóm × 2% + TT-0001 500đ/cái`, !!ct?.id && items.length > 0)
  const badCt = await call('POST', '/api/v1/hr/commission-tables', {
    ...A(brs[0]!),
    body: { name: 'Sai', items: [{ kind: 'PERCENT', value: '150', categoryId: ttCats[0]?.id }] },
  })
  expectErr('Hoa hồng 150% bị từ chối', badCt, [])

  // 10 nhân viên liên kết tt01…tt10
  const bases: [Emp['basis'], bigint][] = [
    ['SHIFT', 200_000n],
    ['HOUR', 30_000n],
    ['STANDARD_DAY', 6_500_000n],
    ['FIXED', 5_000_000n],
    ['SHIFT', 180_000n],
    ['HOUR', 27_500n],
    ['STANDARD_DAY', 7_000_000n],
    ['FIXED', 4_500_000n],
    [null, 0n],
    ['SHIFT', 250_000n],
  ]
  const have = must(await call('GET', '/api/v1/hr/employees?q=NVTT', A(brs[0]!)), 'nhân viên').items as any[]
  const have1 = must(await call('GET', '/api/v1/hr/employees?q=NVTT', A(brs[1]!)), 'nhân viên').items as any[]
  for (let i = 1; i <= 10; i++) {
    const u = `tt${String(i).padStart(2, '0')}`
    const code = `NVTT${String(i).padStart(2, '0')}`
    const usr = users.get(u)!
    const br = brs.find((b) => b.id === usr.branchId)!
    const [basis, rate] = bases[i - 1]!
    const body = {
      code,
      name: `Nhân viên thử ${u}`,
      phone: `09${String(80000000 + i)}`,
      userId: usr.id,
      payBranchId: br.id,
      branchIds: [br.id],
      jobTitle: i <= 6 ? 'Thu ngân' : 'Quản lý',
      startDate: '2026-11-01',
      salary: SALARY(basis, rate, i <= 6 ? ct.id : null),
    }
    const x = [...have, ...have1].find((e) => e.code === code)
    const r = x
      ? await call('PUT', `/api/v1/hr/employees/${x.id}`, { ...A(br), body })
      : await call('POST', '/api/v1/hr/employees', { ...A(br), body })
    const e = must(r, `lưu ${code}`)
    emps.push({ id: e.id, code, user: u, br, basis, rate, std: 26, night: i === 10 })
  }
  check('Tạo / cập nhật 10 nhân viên NVTT01–10 (4 kiểu lương + không lương chính)', emps.length === 10)
  const dupUser = await call('POST', '/api/v1/hr/employees', {
    ...A(brs[0]!),
    body: {
      name: 'Trùng tài khoản',
      userId: users.get('tt01')!.id,
      payBranchId: brs[0]!.id,
      branchIds: [brs[0]!.id],
    },
  })
  expectErr('Liên kết 1 tài khoản cho 2 nhân viên bị chặn', dupUser, [])
  const dupCode = await call('POST', '/api/v1/hr/employees', {
    ...A(brs[0]!),
    body: { code: 'NVTT01', name: 'Trùng mã', payBranchId: brs[0]!.id, branchIds: [brs[0]!.id] },
  })
  expectErr('Mã nhân viên trùng bị chặn', dupCode, [])
}

/** Chấm công tự đặt: ngày 1 đủ ca, 2 muộn 15' + làm thêm 30', 3 về sớm 20', 4 nghỉ có phép (NV lẻ: nghỉ không phép). */
interface Att {
  workDate: string
  status: 'WORKED' | 'LEAVE_PAID' | 'LEAVE_UNPAID'
  checkIn?: string
  checkOut?: string
  worked: number
  late: number
  early: number
  ot: number
}
function plan(e: Emp, idx: number): Att[] {
  const d = days.slice(-4)
  if (e.night)
    return [
      {
        workDate: d[0]!,
        status: 'WORKED',
        checkIn: '22:00',
        checkOut: '06:30',
        worked: 480,
        late: 0,
        early: 0,
        ot: 30,
      },
      {
        workDate: d[1]!,
        status: 'WORKED',
        checkIn: '22:10',
        checkOut: '05:50',
        worked: 460,
        late: 10,
        early: 10,
        ot: 0,
      },
      {
        workDate: d[2]!,
        status: 'WORKED',
        checkIn: '21:50',
        checkOut: '06:00',
        worked: 480,
        late: 0,
        early: 0,
        ot: 0,
      },
    ]
  const out: Att[] = [
    {
      workDate: d[0]!,
      status: 'WORKED',
      checkIn: '08:00',
      checkOut: '12:00',
      worked: 240,
      late: 0,
      early: 0,
      ot: 0,
    },
    {
      workDate: d[1]!,
      status: 'WORKED',
      checkIn: '08:15',
      checkOut: '12:30',
      worked: 225,
      late: 15,
      early: 0,
      ot: 30,
    },
    {
      workDate: d[2]!,
      status: 'WORKED',
      checkIn: '08:00',
      checkOut: '11:40',
      worked: 220,
      late: 0,
      early: 20,
      ot: 0,
    },
  ]
  if (d[3])
    out.push(
      idx % 2
        ? { workDate: d[3], status: 'LEAVE_UNPAID', worked: 0, late: 0, early: 0, ot: 0 }
        : { workDate: d[3], status: 'LEAVE_PAID', worked: 240, late: 0, early: 0, ot: 0 },
    )
  // Ca chiều ngày đầu cho NV dạng giờ / ca (2 ca 1 ngày → ngày công vẫn 1)
  if (e.basis === 'HOUR' || e.basis === 'SHIFT')
    out.push({
      workDate: d[0]!,
      status: 'WORKED',
      checkIn: '13:00',
      checkOut: '17:00',
      worked: 240,
      late: 0,
      early: 0,
      ot: 0,
    })
  return out
}
const atts = new Map<string, Att[]>()

async function hrTimekeeping() {
  nhom = 'Nhân viên — lịch & chấm công'
  if (days.length < 4) throw new Error('Kỳ thử cần ít nhất 4 ngày (--tu / --den)')
  const d = days.slice(-4)
  for (const b of brs) {
    const es = emps.filter((e) => e.br.id === b.id)
    const m = shiftIds.get(b.id)!
    const r = await call('POST', '/api/v1/hr/schedules', {
      ...A(b),
      body: {
        employeeIds: es.map((e) => e.id),
        shiftIds: [m.get('sang')!, m.get('dem')!],
        from: d[0],
        to: d[3],
      },
    })
    check(`Xếp lịch ${es.length} NV × 2 ca × 4 ngày ở ${b.code}`, ok(r), ok(r) ? undefined : brief(r))
  }
  const bad = await call('GET', `/api/v1/hr/schedules?from=2026-01-01&to=2026-12-31`, A(brs[0]!))
  expectErr('Xem lịch quá 92 ngày bị chặn', bad, [])

  // Chấm công: 10 NV cùng lúc (mỗi NV 1 luồng, từng ô)
  const errs: string[] = []
  await Promise.all(
    emps.map(async (e, i) => {
      const p = plan(e, i)
      atts.set(e.id, p)
      const m = shiftIds.get(e.br.id)!
      for (const a of p) {
        const shift = e.night ? m.get('dem')! : a.checkIn === '13:00' ? m.get('chieu')! : m.get('sang')!
        const r = await call('PUT', '/api/v1/hr/attendances', {
          ...A(e.br),
          body: {
            employeeId: e.id,
            shiftId: shift,
            workDate: a.workDate,
            status: a.status,
            checkIn: a.checkIn ?? null,
            checkOut: a.checkOut ?? null,
            ...(a.ot ? { overtimeMinutes: a.ot } : {}),
          },
        })
        if (!ok(r)) errs.push(`${e.code} ${a.workDate}: ${brief(r)}`)
      }
    }),
  )
  check(
    'Chấm công 10 NV cùng lúc (đủ ca, muộn, sớm, làm thêm, ca đêm, nghỉ có / không phép)',
    !errs.length,
    errs.slice(0, 3).join(' | '),
  )
  // Đọc lại, so phút muộn / sớm / làm thêm do app tính
  let lech = 0
  const samples: string[] = []
  for (const e of emps) {
    const got = must(
      await call('GET', `/api/v1/hr/attendances?from=${d[0]}&to=${d[3]}&employeeId=${e.id}`, A(e.br)),
      'đọc chấm công',
    ).items as any[]
    for (const a of atts.get(e.id)!) {
      const g = got.find((x) => x.workDate === a.workDate && (x.checkIn ?? null) === (a.checkIn ?? null))
      const want = `${a.status}/${a.worked}/${a.late}/${a.early}/${a.ot}`
      const have = g
        ? `${g.status}/${g.workedMinutes}/${g.lateMinutes}/${g.earlyMinutes}/${g.overtimeMinutes}`
        : 'không có'
      if (want !== have) {
        lech++
        if (samples.length < 4)
          samples.push(`${e.code} ${a.workDate} ${a.checkIn ?? ''}: app ${have} · tự tính ${want}`)
      }
    }
  }
  check(
    'Phút làm / muộn / sớm / làm thêm app tính khớp tự tính',
    lech === 0,
    lech ? `${lech} ô lệch: ${samples.join(' | ')}` : undefined,
  )
  // Chấm 2 lần cùng ô cùng lúc → 1 dòng
  const e0 = emps[0]!
  const m0 = shiftIds.get(e0.br.id)!
  const twice = await Promise.all(
    [0, 1].map(() =>
      call('PUT', '/api/v1/hr/attendances', {
        ...A(e0.br),
        body: {
          employeeId: e0.id,
          shiftId: m0.get('sang'),
          workDate: d[0],
          status: 'WORKED',
          checkIn: '08:00',
          checkOut: '12:00',
        },
      }),
    ),
  )
  const rows = must(
    await call('GET', `/api/v1/hr/attendances?from=${d[0]}&to=${d[0]}&employeeId=${e0.id}`, A(e0.br)),
    'đọc',
  ).items as any[]
  check(
    'Chấm cùng 1 ô 2 lần cùng lúc → vẫn 1 dòng, không lỗi hệ thống',
    twice.every((r) => r.status < 500) && rows.filter((x) => x.checkIn === '08:00').length === 1,
    twice.map(brief).join(' | '),
  )
  // Thu ngân không xem được bảng lương
  if (TT_PASS) {
    const t = (await login('tt01', TT_PASS)).accessToken
    const r = await call('GET', '/api/v1/hr/paysheets', { token: t, branch: e0.br.id })
    expectErr('Thu ngân (tt01) không xem được bảng lương', r, ['PERMISSION_DENIED'])
  }
}

/** Doanh thu theo nhân viên từ báo cáo bán hàng (nhóm theo nhân viên). */
async function staffRevenue(b: Br) {
  const r = must(
    await call('GET', `/api/v1/reports/sales?groupBy=staff&from=${FROM}&to=${TO}&branchIds=${b.id}`, A(b)),
    'báo cáo bán hàng theo nhân viên',
  )
  return r.items as any[]
}

let sheets: { br: Br; id: string; code: string }[] = []
async function hrPayroll() {
  nhom = 'Nhân viên — bảng lương'
  sheets = []
  for (const b of brs) {
    const es = emps.filter((e) => e.br.id === b.id)
    const r = await call('POST', '/api/v1/hr/paysheets', {
      ...A(b),
      body: {
        name: `Bảng lương thử TT ${b.code} ${FROM}→${TO}`,
        periodStart: FROM,
        periodEnd: TO,
        employeeIds: es.map((e) => e.id),
      },
    })
    if (!ok(r)) {
      // chạy lại: bảng cũ còn → hủy rồi lập lại
      const old = (must(await call('GET', '/api/v1/hr/paysheets', A(b)), 'bảng lương').items as any[]).filter(
        (s) => s.status !== 'CANCELLED' && String(s.name ?? '').startsWith('Bảng lương thử TT'),
      )
      check(
        `Lập bảng lương ${b.code} (lần đầu trùng kỳ → hủy bảng thử cũ, lập lại)`,
        old.length > 0,
        brief(r),
      )
      for (const s of old) {
        const det = must(await call('GET', `/api/v1/hr/paysheets/${s.id}`, A(b)), 'bảng lương')
        for (const p of det.payslips as any[])
          if (B(p.paid) > 0n) {
            const docs = must(
              await call('GET', `/api/v1/cashbook/summary?branchId=${b.id}&q=${p.code}&limit=50`, A(b)),
              'sổ quỹ',
            ).items as any[]
            for (const d of docs.filter((x) => x.status !== 'CANCELLED'))
              await call('POST', `/api/v1/cashbook/cash-docs/${d.id}/cancel`, {
                ...A(b),
                key: randomUUID(),
                body: { reason: 'Chạy lại thử' },
              })
          }
        await call('POST', `/api/v1/hr/paysheets/${s.id}/cancel`, { ...A(b), key: randomUUID() })
      }
      const r2 = await call('POST', '/api/v1/hr/paysheets', {
        ...A(b),
        body: {
          name: `Bảng lương thử TT ${b.code} ${FROM}→${TO}`,
          periodStart: FROM,
          periodEnd: TO,
          employeeIds: es.map((e) => e.id),
        },
      })
      const s2 = must(r2, `lập bảng lương ${b.code}`)
      sheets.push({ br: b, id: s2.id, code: s2.code })
    } else sheets.push({ br: b, id: r.body.id, code: r.body.code })
  }
  check('Lập 2 bảng lương (mỗi chi nhánh trả lương)', sheets.length === 2)
  // Trùng kỳ
  const dup = await call('POST', '/api/v1/hr/paysheets', {
    ...A(brs[0]!),
    body: { periodStart: FROM, periodEnd: TO, employeeIds: [emps.find((e) => e.br.id === brs[0]!.id)!.id] },
  })
  expectErr('Lập bảng lương trùng kỳ cho cùng nhân viên bị chặn', dup, [])

  // So từng phiếu lương với tự tính
  const lech: string[] = []
  for (const s of sheets) {
    const det = must(await call('GET', `/api/v1/hr/paysheets/${s.id}`, A(s.br)), 'bảng lương')
    const rev = await staffRevenue(s.br)
    let sumTotal = 0n
    for (const p of det.payslips as any[]) {
      const e = emps.find((x) => x.id === p.employeeId)!
      const a = atts.get(e.id)!
      const paid = a.filter((x) => x.status !== 'LEAVE_UNPAID')
      const workShifts = paid.length
      const workDays = new Set(paid.map((x) => x.workDate)).size
      const minutes = paid.reduce((t, x) => t + x.worked, 0)
      const late = a.filter((x) => x.status === 'WORKED' && x.late > 0).length
      const early = a.filter((x) => x.status === 'WORKED' && x.early > 0).length
      const ot = a.filter((x) => x.status === 'WORKED').reduce((t, x) => t + x.ot, 0)
      const base =
        e.basis === 'SHIFT'
          ? e.rate * BigInt(workShifts)
          : e.basis === 'HOUR'
            ? rdiv(e.rate * BigInt(minutes), 60n)
            : e.basis === 'STANDARD_DAY'
              ? rdiv(e.rate * BigInt(workDays), BigInt(e.std))
              : e.basis === 'FIXED'
                ? e.rate
                : 0n
      const otPay = rdiv(40_000n * BigInt(ot), 60n)
      const allow = 30_000n * BigInt(workDays) + 200_000n
      const ded = 20_000n * BigInt(late) + 10_000n * BigInt(early) + 50_000n
      const uid = users.get(e.user)!.id
      const repRev = rev.find((x) => (x.key ?? x.userId ?? x.id) === uid)
      const want = {
        workShifts,
        workDays,
        workMinutes: minutes,
        lateCount: late,
        earlyCount: early,
        overtimeMinutes: ot,
      }
      for (const [k, v] of Object.entries(want))
        if (String(p[k]) !== String(v)) lech.push(`${e.code} ${k}: app ${p[k]} · tự tính ${v}`)
      for (const [k, v] of [
        ['baseSalary', base],
        ['overtimePay', otPay],
        ['allowance', allow],
        ['deduction', ded],
      ] as const)
        if (B(p[k]) !== v) lech.push(`${e.code} ${k}: app ${p[k]} · tự tính ${v}`)
      // Doanh thu: so báo cáo bán hàng theo nhân viên (cùng kỳ, chi nhánh trả lương); thưởng theo bậc; hoa hồng ≈ 2% (± số mã hàng)
      const r = B(p.revenue)
      if (repRev) {
        const rr = B(repRev.netRevenue ?? repRev.revenue ?? 0)
        if (rr !== r) lech.push(`${e.code} doanh thu: phiếu lương ${r} · báo cáo theo NV ${rr}`)
      }
      const bonus = r <= 0n ? 0n : r >= 50_000_000n ? 700_000n : rdiv(r, 100n)
      if (B(p.bonus) !== bonus) lech.push(`${e.code} thưởng: app ${p.bonus} · tự tính ${bonus}`)
      const comm = B(p.commission)
      if (e.user <= 'tt06' && r > 0n) {
        const approx = rdiv(r * 2n, 100n)
        const diff = comm > approx ? comm - approx : approx - comm
        if (diff > 2000n + r / 1000n) lech.push(`${e.code} hoa hồng: app ${comm} · ≈2% = ${approx}`)
      } else if (e.user > 'tt06' && comm !== 0n)
        lech.push(`${e.code} hoa hồng phải 0 (không gán bảng): app ${comm}`)
      const total =
        B(p.baseSalary) +
        B(p.overtimePay) +
        B(p.bonus) +
        B(p.commission) +
        B(p.allowance) +
        B(p.extraBonus) -
        B(p.deduction) -
        B(p.extraDeduction)
      if (B(p.total) !== total) lech.push(`${e.code} tổng: app ${p.total} · cộng khoản ${total}`)
      sumTotal += B(p.total)
    }
    if (B(det.total) !== sumTotal) lech.push(`${s.code} tổng bảng: app ${det.total} · Σ phiếu ${sumTotal}`)
    log(`  ${s.code}: ${det.payslips.length} phiếu, tổng ${det.total}`)
  }
  check(
    'Phiếu lương: ca / ngày / phút / muộn / sớm / lương chính / làm thêm / phụ cấp / giảm trừ / thưởng / hoa hồng / tổng',
    !lech.length,
    lech.slice(0, 6).join(' | '),
  )

  // Thưởng khác / giảm trừ khác + tải lại giữ nguyên
  const s0 = sheets[0]!
  const det0 = must(await call('GET', `/api/v1/hr/paysheets/${s0.id}`, A(s0.br)), 'bảng lương')
  const slip0 = det0.payslips[0]
  const up = must(
    await call('PUT', `/api/v1/hr/payslips/${slip0.id}`, {
      ...A(s0.br),
      body: { extraBonus: '123456', extraDeduction: '23456', note: 'Thử' },
    }),
    'sửa phiếu lương',
  )
  eq('Thưởng khác 123.456 − giảm trừ khác 23.456 → tổng tăng 100.000', B(up.total) - B(slip0.total), 100_000n)
  const rc = must(
    await call('POST', `/api/v1/hr/paysheets/${s0.id}/recalc`, { ...A(s0.br), key: randomUUID() }),
    'tải lại',
  )
  const after = (rc.payslips as any[]).find((p) => p.id === slip0.id)
  eq(
    'Tải lại bảng lương giữ thưởng / giảm trừ khác',
    `${after?.extraBonus}/${after?.extraDeduction}`,
    '123456/23456',
  )
  const neg = await call('PUT', `/api/v1/hr/payslips/${slip0.id}`, {
    ...A(s0.br),
    body: { extraBonus: '-5' },
  })
  expectErr('Thưởng khác số âm bị từ chối', neg, [])
  const payDraft = await call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, {
    ...A(s0.br),
    key: randomUUID(),
    body: { fundId: s0.br.cash, items: [{ payslipId: slip0.id, amount: '1000' }] },
  })
  expectErr('Trả lương khi bảng chưa chốt bị chặn', payDraft, [])
}

async function fundBalance(b: Br): Promise<bigint> {
  const r = must(
    await call('GET', `/api/v1/cashbook/summary?fundIds=${b.cash}&branchId=${b.id}&limit=1`, A(b)),
    'sổ quỹ',
  )
  return B(r.closing ?? r.summary?.closing ?? r.sums?.closing ?? r.balance ?? 0)
}

let salaryPaid = new Map<string, bigint>() // chi nhánh → đã trả lương (tiền mặt) trong đợt
async function hrPay() {
  nhom = 'Nhân viên — chốt & trả lương'
  salaryPaid = new Map()
  for (const s of sheets)
    must(
      await call('POST', `/api/v1/hr/paysheets/${s.id}/lock`, { ...A(s.br), key: randomUUID() }),
      `chốt ${s.code}`,
    )
  check('Chốt 2 bảng lương', true)
  const s0 = sheets[0]!
  const e0 = emps.find((e) => e.br.id === s0.br.id)!
  const m0 = shiftIds.get(e0.br.id)!
  const locked = await call('PUT', '/api/v1/hr/attendances', {
    ...A(e0.br),
    body: {
      employeeId: e0.id,
      shiftId: m0.get('sang'),
      workDate: days.at(-4),
      status: 'WORKED',
      checkIn: '07:00',
      checkOut: '12:00',
    },
  })
  expectErr('Sửa chấm công trong kỳ đã chốt bị chặn', locked, [])
  const rc = await call('POST', `/api/v1/hr/paysheets/${s0.id}/recalc`, { ...A(s0.br), key: randomUUID() })
  expectErr('Tải lại bảng đã chốt bị chặn', rc, ['DOC_STATUS_INVALID'])

  const fund0 = new Map<string, bigint>()
  for (const b of brs) fund0.set(b.id, await fundBalance(b))
  const det = must(await call('GET', `/api/v1/hr/paysheets/${s0.id}`, A(s0.br)), 'bảng lương')
  const slips = (det.payslips as any[]).filter((p) => B(p.total) > 0n)
  if (slips.length < 2) throw new Error('Cần ≥ 2 phiếu lương dương để thử trả lương')
  const [a, b2] = slips
  // 1) trả một phần, gửi lại cùng khóa
  const key = randomUUID()
  const half = B(a.total) / 2n
  const body = { fundId: s0.br.cash, items: [{ payslipId: a.id, amount: half.toString() }] }
  const r1 = must(
    await call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, { ...A(s0.br), key, body }),
    'trả lương',
  )
  const r2 = must(
    await call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, { ...A(s0.br), key, body }),
    'trả lương gửi lại',
  )
  check(
    'Gửi lại lệnh trả lương cùng khóa → cùng phiếu chi, không chi 2 lần',
    r1.items?.[0]?.cashDocId === r2.items?.[0]?.cashDocId,
    `${r1.items?.[0]?.code} / ${r2.items?.[0]?.code}`,
  )
  // 2) trả quá số còn lại
  const over = await call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, {
    ...A(s0.br),
    key: randomUUID(),
    body: { fundId: s0.br.cash, items: [{ payslipId: a.id, amount: (B(a.total) - half + 1n).toString() }] },
  })
  expectErr('Trả quá số còn phải trả bị chặn', over, ['VALIDATION_FAILED'])
  // 3) 2 người cùng trả hết phần còn lại của phiếu b2
  const both = await Promise.all(
    [0, 1].map(() =>
      call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, {
        ...A(s0.br),
        key: randomUUID(),
        body: { fundId: s0.br.cash, items: [{ payslipId: b2.id, amount: b2.total }] },
      }),
    ),
  )
  check(
    '2 người cùng trả hết 1 phiếu lương → 1 được, 1 bị chặn',
    both.filter(ok).length === 1 && both.every((r) => r.status < 500),
    both.map(brief).join(' | '),
  )
  // 4) trả hết phần còn lại của a
  must(
    await call('POST', `/api/v1/hr/paysheets/${s0.id}/pay`, {
      ...A(s0.br),
      key: randomUUID(),
      body: { fundId: s0.br.cash, items: [{ payslipId: a.id, amount: (B(a.total) - half).toString() }] },
    }),
    'trả nốt',
  )
  // 5) trả cả bảng lương chi nhánh 2 một lệnh
  const s1 = sheets[1]!
  const det1 = must(await call('GET', `/api/v1/hr/paysheets/${s1.id}`, A(s1.br)), 'bảng lương')
  const items1 = (det1.payslips as any[])
    .filter((p) => B(p.remaining) > 0n)
    .map((p) => ({ payslipId: p.id, amount: p.remaining }))
  const all1 = must(
    await call('POST', `/api/v1/hr/paysheets/${s1.id}/pay`, {
      ...A(s1.br),
      key: randomUUID(),
      body: { fundId: s1.br.cash, items: items1 },
    }),
    'trả cả bảng',
  )
  check(
    `Trả cả bảng lương ${s1.code} 1 lệnh (${items1.length} phiếu)`,
    (all1.items ?? []).length === items1.length,
  )
  salaryPaid.set(s0.br.id, B(a.total) + B(b2.total))
  salaryPaid.set(
    s1.br.id,
    items1.reduce((t, x) => t + B(x.amount), 0n),
  )
  const d0 = must(await call('GET', `/api/v1/hr/paysheets/${s0.id}`, A(s0.br)), 'bảng lương')
  eq(`${s0.code} đã trả`, B(d0.paid), salaryPaid.get(s0.br.id))
  const d1 = must(await call('GET', `/api/v1/hr/paysheets/${s1.id}`, A(s1.br)), 'bảng lương')
  eq(
    `${s1.code} đã trả = tổng, còn phải trả 0`,
    `${d1.paid}/${(d1.payslips as any[]).reduce((t, p) => t + B(p.remaining), 0n)}`,
    `${d1.total}/0`,
  )
  await sleep(1500)
  for (const b of brs)
    eq(
      `Quỹ tiền mặt ${b.code} giảm đúng số trả lương`,
      fund0.get(b.id)! - (await fundBalance(b)),
      salaryPaid.get(b.id),
    )
  // 6) hủy 1 phiếu chi lương ở Sổ quỹ → phiếu lương "còn phải trả" lại
  const cdId = r1.items[0].cashDocId
  const rep = await call('POST', `/api/v1/cashbook/cash-docs/${cdId}/replace`, {
    ...A(s0.br),
    key: randomUUID(),
    body: { amount: '1000' },
  })
  expectErr('Sửa phiếu chi lương ở Sổ quỹ bị chặn', rep, [])
  const cc = await call('POST', `/api/v1/cashbook/cash-docs/${cdId}/cancel`, {
    ...A(s0.br),
    key: randomUUID(),
    body: { reason: 'Thử hủy phiếu chi lương' },
  })
  check('Hủy phiếu chi lương ở Sổ quỹ', ok(cc), ok(cc) ? undefined : brief(cc))
  const own = must(
    await call('GET', `/api/v1/hr/employees/${a.employeeId}/payslips`, A(s0.br)),
    'phiếu lương NV',
  )
  const slipA = (own.items as any[]).find((p) => p.id === a.id)
  eq('Sau hủy phiếu chi: phiếu lương còn phải trả lại đúng số', B(slipA?.remaining), half)
  if (ok(cc)) salaryPaid.set(s0.br.id, salaryPaid.get(s0.br.id)! - half)
  const cancelSheet = await call('POST', `/api/v1/hr/paysheets/${s0.id}/cancel`, {
    ...A(s0.br),
    key: randomUUID(),
  })
  expectErr('Hủy bảng lương đã trả một phần bị chặn', cancelSheet, ['DOC_STATUS_INVALID'])
  const delEmp = await call('DELETE', `/api/v1/hr/employees/${a.employeeId}`, A(s0.br))
  expectErr('Xóa nhân viên còn nợ lương bị chặn', delEmp, ['ENTITY_IN_USE'])
}

// ───────────── Thuế & Kế toán ─────────────
let oldProfile: any = null
async function taxSetup() {
  nhom = 'Thuế — thiết lập & sổ sách'
  const b = brs[0]!
  oldProfile = must(await call('GET', '/api/v1/accounting/tax-profile', A(b)), 'thông tin thuế')
  const bad = await call('PUT', '/api/v1/accounting/tax-profile', { ...A(b), body: { taxCode: '12345' } })
  expectErr('Mã số thuế sai định dạng bị từ chối', bad, [])
  const p = must(
    await call('PUT', '/api/v1/accounting/tax-profile', {
      ...A(b),
      body: {
        taxpayerType: 'HOUSEHOLD',
        hkdMethod: 'RATE',
        taxpayerName: oldProfile.taxpayerName ?? 'Hộ kinh doanh thử',
        taxCode: oldProfile.taxCode ?? '0101234567',
        defaultGroup: oldProfile.defaultGroup ?? 'GOODS',
      },
    }),
    'lưu thông tin thuế',
  )
  check('Lưu thông tin người nộp thuế (hộ kinh doanh, theo tỷ lệ)', p.taxpayerType === 'HOUSEHOLD')
  const groups = must(await call('GET', '/api/v1/accounting/tax-groups', A(b)), 'ngành theo nhóm')
  check('Đọc ngành thuế theo nhóm hàng', Array.isArray(groups.categories) && Array.isArray(groups.groups))
}

async function taxBooks() {
  for (const b of brs) {
    const got: Record<string, any> = {}
    for (const bk of ['S1a', 'S2a', 'S2b', 'S2c', 'S2d', 'S2e']) {
      const r = await call('GET', `/api/v1/accounting/books/${bk}?from=${FROM}&to=${TO}`, A(b))
      got[bk] = r.body
      check(`Sổ ${bk} ${b.code} mở được (${Math.round(r.ms)} ms)`, ok(r), ok(r) ? undefined : brief(r))
    }
    // S1a = Σ doanh thu báo cáo bán hàng theo ngày
    const rep = must(
      await call('GET', `/api/v1/reports/sales?groupBy=day&from=${FROM}&to=${TO}&branchIds=${b.id}`, A(b)),
      'báo cáo bán hàng',
    )
    const repSum = (rep.items as any[]).reduce((t, x) => t + B(x.netRevenue ?? x.revenue), 0n)
    const s1a = B(got.S1a?.total)
    check(
      `S1a ${b.code} = doanh thu thuần báo cáo bán hàng`,
      s1a === repSum,
      `S1a ${s1a} · báo cáo ${repSum} · lệch ${s1a - repSum}`,
    )
    eq(`S2a ${b.code} doanh thu = S1a`, B(got.S2a?.revenue), s1a)
    eq(`S2b ${b.code} doanh thu = S1a`, B(got.S2b?.revenue), s1a)
    // S2e: tồn đầu + thu − chi = tồn cuối; S2c chứa phiếu chi lương đã trả (hạch toán KQKD)
    const c = got.S2e?.cash
    if (c)
      eq(
        `S2e ${b.code} tiền mặt: đầu + thu − chi = cuối`,
        B(c.opening) + B(c.totalIn) - B(c.totalOut),
        B(c.closing),
      )
    const salaryRows = ((got.S2c?.expenseRows ?? []) as any[]).filter((x) =>
      /lương/i.test(x.description ?? ''),
    )
    const salSum = salaryRows.reduce((t, x) => t + B(x.amount), 0n)
    check(
      `S2c ${b.code} có chi phí trả lương (≥ số vừa trả ${salaryPaid.get(b.id) ?? 0n})`,
      salSum >= (salaryPaid.get(b.id) ?? 0n),
      `S2c lương ${salSum}`,
    )
  }
  const noCost = TT_PASS ? (await login('tt01', TT_PASS)).accessToken : ''
  if (noCost) {
    const r = await call('GET', `/api/v1/accounting/books/S1a?from=${FROM}&to=${TO}`, {
      token: noCost,
      branch: brs[0]!.id,
    })
    expectErr('Thu ngân không mở được sổ sách thuế', r, ['PERMISSION_DENIED'])
  }
  const wide = await call('GET', `/api/v1/accounting/books/S1a?from=2020-01-01&to=2026-12-31`, A(brs[0]!))
  check(
    'Sổ S1a khoảng dài (2020 → nay) không lỗi hệ thống',
    wide.status < 500,
    `${brief(wide)} · ${Math.round(wide.ms)} ms`,
  )
}

async function taxDeclarations() {
  nhom = 'Thuế — tờ khai'
  const b = brs[0]!
  const y = Number(TO.slice(0, 4))
  const q = Math.floor((Number(TO.slice(5, 7)) - 1) / 3) + 1
  const pv = must(
    await call(
      'GET',
      `/api/v1/accounting/tax-declarations/preview?form=HKD_QUARTER&year=${y}&quarter=${q}`,
      A(b),
    ),
    'xem tờ khai',
  )
  const qFrom = `${y}-${String((q - 1) * 3 + 1).padStart(2, '0')}-01`
  const s1a = must(await call('GET', `/api/v1/accounting/books/S1a?from=${qFrom}&to=${TO}`, A(b)), 'S1a quý')
  eq(`Tờ khai quý ${q}/${y}: doanh thu = S1a cả quý`, B(pv.revenue), B(s1a.total))
  const d1 = must(
    await call('POST', '/api/v1/accounting/tax-declarations', {
      ...A(b),
      body: { form: 'HKD_QUARTER', year: y, quarter: q, note: 'Thử' },
    }),
    'lập tờ khai',
  )
  const dup = await call('POST', '/api/v1/accounting/tax-declarations', {
    ...A(b),
    body: { form: 'HKD_QUARTER', year: y, quarter: q },
  })
  check(
    'Lập lại khi còn nháp cùng kỳ → cập nhật nháp cũ (không tạo tờ khai thứ 2)',
    ok(dup) && dup.body.id === d1.id,
    brief(dup),
  )
  must(await call('DELETE', `/api/v1/accounting/tax-declarations/${d1.id}`, A(b)), 'xóa nháp')
  check('Xóa tờ khai nháp', true)
  const d2 = must(
    await call('POST', '/api/v1/accounting/tax-declarations', {
      ...A(b),
      body: { form: 'HKD_QUARTER', year: y, quarter: q },
    }),
    'lập lại',
  )
  const sub = must(
    await call('POST', `/api/v1/accounting/tax-declarations/${d2.id}/submit`, { ...A(b), key: randomUUID() }),
    'nộp',
  )
  check('Đánh dấu đã nộp tờ khai', sub.status === 'SUBMITTED')
  const delSub = await call('DELETE', `/api/v1/accounting/tax-declarations/${d2.id}`, A(b))
  expectErr('Xóa tờ khai đã nộp bị chặn', delSub, [])
  const d3 = must(
    await call('POST', '/api/v1/accounting/tax-declarations', {
      ...A(b),
      body: { form: 'HKD_QUARTER', year: y, quarter: q },
    }),
    'bổ sung',
  )
  check(
    'Lập lại kỳ đã nộp = tờ khai bổ sung (lần > 0)',
    d3.revision > d2.revision,
    `lần ${d2.revision} → ${d3.revision}`,
  )
  await call('DELETE', `/api/v1/accounting/tax-declarations/${d3.id}`, A(b))
  const yr = await call('GET', `/api/v1/accounting/tax-declarations/preview?form=HKD_YEAR&year=${y}`, A(b))
  check(
    'Xem tờ khai năm',
    ok(yr),
    ok(yr) ? `doanh thu ${yr.body.revenue}, chỉ thông báo: ${yr.body.revenueNoticeOnly}` : brief(yr),
  )
  const badQ = await call(
    'GET',
    `/api/v1/accounting/tax-declarations/preview?form=HKD_QUARTER&year=${y}&quarter=5`,
    A(b),
  )
  expectErr('Quý 5 bị từ chối', badQ, [])
}

async function einvoice() {
  nhom = 'Thuế — hóa đơn điện tử (thử nghiệm)'
  const b = brs[0]!
  const prov = must(await call('GET', '/api/v1/accounting/einvoice/providers', A(b)), 'nhà cung cấp')
  check('Danh sách nhà cung cấp HĐĐT', (prov.items ?? prov).length > 0)
  const accs = (must(await call('GET', '/api/v1/accounting/einvoice/accounts', A(b)), 'kết nối').items ??
    []) as any[]
  let acc = accs.find((x) => x.name === 'HĐĐT thử TT')
  if (!acc)
    acc = must(
      await call('POST', '/api/v1/accounting/einvoice/accounts', {
        ...A(b),
        body: {
          name: 'HĐĐT thử TT',
          provider: 'SANDBOX',
          taxCode: '0101234567',
          templateCode: '1',
          series: '1C26TTT',
          branchIds: [b.id],
          autoIssue: false,
        },
      }),
      'tạo kết nối',
    )
  check('Kết nối HĐĐT thử nghiệm', !!acc?.id)
  check('Kết nối không trả thông tin đăng nhập (config)', acc.config === undefined)
  const list = must(
    await call(
      'GET',
      `/api/v1/accounting/einvoice/invoices?from=${FROM}&to=${TO}&status=NOT_ISSUED&limit=50`,
      A(b),
    ),
    'hóa đơn chưa phát hành',
  ).items as any[]
  const cands = list.filter((x) => (x.status ?? 'COMPLETED') === 'COMPLETED')
  if (cands.length < 14) {
    check('Đủ hóa đơn chưa phát hành để thử (≥ 14)', false, `có ${cands.length}`)
    return
  }
  // 1) phát hành 5 hóa đơn 1 lệnh
  const five = cands.slice(0, 5).map((x) => x.invoiceId)
  const r = must(
    await call('POST', '/api/v1/accounting/einvoice/issue', {
      ...A(b),
      body: { invoiceIds: five, accountId: acc.id },
    }),
    'phát hành',
  )
  const outs = (r.items ?? r) as any[]
  check(
    'Phát hành 5 hóa đơn → 5 "Đã phát hành"',
    outs.filter((x) => x.status === 'ISSUED').length === 5,
    outs.map((x) => x.status).join(','),
  )
  // 2) phát hành lại → bỏ qua
  const again = must(
    await call('POST', '/api/v1/accounting/einvoice/issue', {
      ...A(b),
      body: { invoiceIds: five.slice(0, 1), accountId: acc.id },
    }),
    'phát hành lại',
  )
  check(
    'Phát hành lại hóa đơn đã phát hành → bỏ qua',
    ((again.items ?? again) as any[])[0]?.status === 'SKIPPED',
  )
  // 3) 2 lệnh cùng lúc trên cùng 3 hóa đơn → mỗi hóa đơn 1 HĐĐT
  const three = cands.slice(5, 8).map((x) => x.invoiceId)
  const par = await Promise.all(
    [0, 1].map(() =>
      call('POST', '/api/v1/accounting/einvoice/issue', {
        ...A(b),
        body: { invoiceIds: three, accountId: acc.id },
      }),
    ),
  )
  const issued = par.flatMap((x) =>
    ((x.body?.items ?? x.body ?? []) as any[]).filter((y) => y.status === 'ISSUED'),
  )
  check(
    '2 lệnh phát hành cùng lúc cùng 3 hóa đơn → đúng 3 HĐĐT',
    issued.length === 3 && par.every((x) => x.status < 500),
    `${issued.length} lần ISSUED`,
  )
  const nos = new Set<string>()
  for (const id of [...five, ...three]) {
    const it = must(
      await call(
        'GET',
        `/api/v1/accounting/einvoice/invoices?from=${FROM}&to=${TO}&status=ISSUED&limit=200`,
        A(b),
      ),
      'đã phát hành',
    ).items as any[]
    const x = it.find((y) => y.invoiceId === id)
    if (x?.invoiceNo) nos.add(`${x.series}-${x.invoiceNo}`)
  }
  check('Số HĐĐT không trùng', nos.size === 8, `${nos.size}/8 số khác nhau`)
  // 4) hủy / sửa hóa đơn đã phát hành bị chặn
  const c1 = await call('POST', `/api/v1/sales/invoices/${five[0]}/cancel`, {
    ...A(b),
    key: randomUUID(),
    body: { reason: 'Thử hủy HĐ đã phát hành HĐĐT' },
  })
  expectErr('Hủy hóa đơn đã phát hành HĐĐT bị chặn', c1, ['EINVOICE_ISSUED'])
  // 5) hủy và phát hành cùng lúc 6 hóa đơn → mỗi hóa đơn đúng 1 bên thắng
  const six = cands.slice(8, 14).map((x) => x.invoiceId)
  let mixBad = 0
  const detail: string[] = []
  await Promise.all(
    six.map(async (id) => {
      const [iss, can] = await Promise.all([
        call('POST', '/api/v1/accounting/einvoice/issue', {
          ...A(b),
          body: { invoiceIds: [id], accountId: acc.id },
        }),
        call('POST', `/api/v1/sales/invoices/${id}/cancel`, {
          ...A(b),
          key: randomUUID(),
          body: { reason: 'Thử hủy cùng lúc phát hành', cancelLinkedVouchers: true },
        }),
      ])
      const issuedOk = ok(iss) && ((iss.body.items ?? iss.body) as any[])[0]?.status === 'ISSUED'
      const cancelOk = ok(can)
      if (issuedOk === cancelOk || iss.status >= 500 || can.status >= 500) {
        mixBad++
        detail.push(
          `${id.slice(0, 8)}: phát hành ${issuedOk} · hủy ${cancelOk} ${cancelOk ? '' : brief(can)}`,
        )
      }
    }),
  )
  check(
    'Hủy và phát hành cùng lúc 6 hóa đơn → mỗi hóa đơn đúng 1 bên thành công',
    mixBad === 0,
    detail.slice(0, 3).join(' | '),
  )
  // 6) hủy HĐĐT thử nghiệm rồi phát hành lại
  const docId = outs[1]?.documentId
  if (docId) {
    const v = await call('POST', `/api/v1/accounting/einvoice/documents/${docId}/void-sandbox`, {
      ...A(b),
      key: randomUUID(),
    })
    check('Hủy HĐĐT thử nghiệm', ok(v), ok(v) ? undefined : brief(v))
    const doc = await call('GET', `/api/v1/accounting/einvoice/documents/${docId}`, A(b))
    check('Xem chi tiết HĐĐT sau khi hủy thử nghiệm (không lỗi hệ thống)', doc.status < 500, brief(doc))
  }
  // 7) người mua có MST sai
  const badBuyer = await call('POST', '/api/v1/accounting/einvoice/issue', {
    ...A(b),
    body: {
      invoiceIds: [cands[14]?.invoiceId ?? cands[13]!.invoiceId],
      accountId: acc.id,
      buyer: { taxCode: '123' },
    },
  })
  check(
    'MST người mua sai → bỏ qua / từ chối, không lỗi hệ thống',
    badBuyer.status < 500 &&
      (!ok(badBuyer) || ((badBuyer.body.items ?? badBuyer.body) as any[])[0]?.status !== 'ISSUED'),
    brief(badBuyer),
  )
}

async function restoreProfile() {
  if (!oldProfile) return
  const keep = [
    'taxpayerType',
    'hkdMethod',
    'taxpayerName',
    'taxCode',
    'address',
    'phone',
    'email',
    'bankAccount',
    'taxOffice',
    'defaultGroup',
  ]
  const body = Object.fromEntries(keep.filter((k) => oldProfile[k] != null).map((k) => [k, oldProfile[k]]))
  await call('PUT', '/api/v1/accounting/tax-profile', { ...A(brs[0]!), body })
}

async function invariants() {
  nhom = 'Kiểm tra số liệu toàn bộ'
  const start = await call('POST', '/api/v1/admin/invariants/run', {
    token: ADMIN,
    branch: brs[0]!.id,
    body: { full: true },
  })
  if (!ok(start)) return check('Chạy kiểm tra số liệu', false, brief(start))
  for (let i = 0; i < 180; i++) {
    await sleep(5000)
    const r = await call('GET', '/api/v1/admin/invariants/last-run', { token: ADMIN, branch: brs[0]!.id })
    const st = r.body?.status ?? r.body?.run?.status
    if (st && st !== 'RUNNING') {
      const n = r.body?.problemCount ?? r.body?.run?.problemCount
      return check('Kiểm tra số liệu toàn bộ: 0 lỗi', String(n) === '0', `trạng thái ${st}, ${n} lỗi`)
    }
  }
  check('Kiểm tra số liệu xong trong 15 phút', false)
}

function report(fatal: string | null) {
  const stamp = new Date(Date.now() + 7 * 3600_000).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const bad = checks.filter((c) => !c.dat)
  const md: string[] = [
    `# Chạy thử Nhân viên + Thuế & Kế toán — ${LOCAL ? 'máy tự dựng' : BASE}`,
    '',
    `Kỳ ${FROM} → ${TO} · ${checks.length} mục kiểm, **${bad.length} lỗi** · ${calls} lệnh API · lỗi hệ thống (5xx): ${sys5xx} · ${Math.round((Date.now() - t0) / 1000)} giây`,
    ...(fatal ? ['', `**Dừng giữa chừng:** ${fatal}`] : []),
    '',
  ]
  let g = ''
  for (const c of checks) {
    if (c.nhom !== g) md.push('', `## ${(g = c.nhom)}`, '')
    md.push(`- ${c.dat ? '✅' : '❌'} ${c.ten}${c.chiTiet ? ` — ${c.chiTiet}` : ''}`)
  }
  if (slow.length)
    md.push('', '## Lệnh chậm (> 2 giây)', '', ...slow.slice(0, 20).map((s) => `- ${s.op}: ${s.ms} ms`))
  writeFileSync(`${OUT}/nv-thue-${stamp}.md`, md.join('\n'))
  writeFileSync(
    `${OUT}/nv-thue-${stamp}.json`,
    JSON.stringify({ from: FROM, to: TO, checks, slow, calls, sys5xx, fatal }, null, 2),
  )
  log(`Kết quả: ${OUT}/nv-thue-${stamp}.md — ${checks.length} mục, ${bad.length} lỗi, 5xx ${sys5xx}`)
  return bad.length + sys5xx + (fatal ? 1 : 0)
}

async function main() {
  let fatal: string | null = null
  try {
    if (LOCAL) await bootLocal()
    await prepare()
    let hrOk = true
    for (const [name, f, hr] of [
      ['thiết lập nhân viên', hrSetup, true],
      ['lịch & chấm công', hrTimekeeping, true],
      ['bảng lương', hrPayroll, true],
      ['trả lương', hrPay, true],
      ['thiết lập thuế', taxSetup, false],
      ['sổ sách', taxBooks, false],
      ['tờ khai', taxDeclarations, false],
      ['HĐĐT', einvoice, false],
    ] as const) {
      if (hr && !hrOk) continue
      try {
        await f()
      } catch (e) {
        nhom = `Dừng ở bước ${name}`
        check(`Bước ${name} chạy hết`, false, String((e as Error).message).slice(0, 300))
        if (hr) hrOk = false // các bước nhân viên phụ thuộc nhau
      }
    }
    await restoreProfile()
    await invariants()
  } catch (e) {
    fatal = String((e as Error).message)
    log(`DỪNG: ${fatal}`)
  } finally {
    localApi?.kill()
  }
  process.exit(report(fatal) ? 1 : 0)
}
void main()
