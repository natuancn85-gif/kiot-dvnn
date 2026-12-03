/**
 * S21 — Bán liên tục trong lúc cập nhật app để chứng minh "không gián đoạn":
 *   cửa sổ 1: pnpm exec tsx tooling/van-hanh/thu-cap-nhat.ts --url http://localhost:8090 --giay 240
 *   cửa sổ 2: bash infra/scripts/trien-khai.sh thu
 * Mỗi luồng = 1 máy bán gửi hóa đơn liên tục (+ hỏi giờ máy chủ). Cuối cùng in: số hóa đơn, số lỗi theo loại, p95, chậm nhất.
 * Đạt khi 0 lỗi. Dùng tài khoản demo (admin / thungan — 123456); chỉ chạy trên môi trường THỬ NGHIỆM.
 */
import { randomUUID } from 'node:crypto'
import { parseArgs } from 'node:util'

const { values: o } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8090' },
    giay: { type: 'string', default: '180' },
    luong: { type: 'string', default: '6' },
    'mat-khau': { type: 'string', default: '123456' },
  },
})
const BASE = o.url!
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON trả về từ API, chỉ đọc vài trường
type Json = any
type Res = { status: number; body: Json; ms: number }
async function call(
  method: string,
  path: string,
  opt: { token?: string; branch?: string; key?: string; body?: unknown } = {},
): Promise<Res> {
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (opt.token) h.authorization = `Bearer ${opt.token}`
  if (opt.branch) h['x-branch-id'] = opt.branch
  if (opt.key) h['idempotency-key'] = opt.key
  const t = performance.now()
  const r = await fetch(BASE + path, {
    method,
    headers: h,
    body: opt.body === undefined ? undefined : JSON.stringify(opt.body),
    signal: AbortSignal.timeout(30_000),
  })
  const text = await r.text()
  let body: Json = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = { raw: text.slice(0, 200) }
  }
  return { status: r.status, body, ms: performance.now() - t }
}
const must = (r: Res, viec: string) => {
  if (r.status >= 300) throw new Error(`${viec}: ${r.status} ${JSON.stringify(r.body)}`)
  return r.body
}

const RUN = Date.now().toString().slice(-6)
const admin = must(
  await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: o['mat-khau'] } }),
  'đăng nhập admin',
)
const branch: string = admin.branches[0].id
const A = { token: admin.accessToken as string, branch }
const cat = must(
  await call('POST', '/api/v1/catalog/categories', { ...A, body: { name: `Thử cập nhật ${RUN}` } }),
  'nhóm hàng',
)
const p = must(
  await call('POST', '/api/v1/catalog/products', {
    ...A,
    body: { name: `Hàng thử cập nhật ${RUN}`, categoryId: cat.id, basePrice: '10000', unitName: 'Cái' },
  }),
  'tạo hàng',
)
const sup = must(
  await call('POST', '/api/v1/partners/suppliers', { ...A, body: { name: `NCC thử ${RUN}` } }),
  'NCC',
)
const wh = must(await call('GET', '/api/v1/platform/warehouses', A), 'kho').items.find(
  (w: { isDefault: boolean }) => w.isDefault,
).id
must(
  await call('POST', '/api/v1/purchasing/purchase-receipts', {
    ...A,
    key: randomUUID(),
    body: {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup.id,
      lines: [{ productId: p.id, qty: '1000000', unitPrice: '7000' }],
    },
  }),
  'nhập hàng',
)

const N = Number.parseInt(o.luong!, 10)
const may: { token: string }[] = []
for (let i = 0; i < N; i++) {
  const dev = must(
    await call('POST', '/api/v1/platform/devices', { ...A, body: { name: `Máy thử ${RUN}-${i}` } }),
    'đăng ký máy',
  )
  const l = must(
    await call('POST', '/api/v1/auth/login', {
      body: { username: 'thungan', password: o['mat-khau'], deviceCode: dev.code },
    }),
    'đăng nhập thu ngân',
  )
  const ca = await call('POST', '/api/v1/sales/shifts/open', {
    token: l.accessToken,
    branch,
    key: randomUUID(),
    body: { openingCash: '0' },
  })
  if (ca.status >= 300 && ca.body?.code !== 'SHIFT_ALREADY_OPEN') must(ca, 'mở ca')
  may.push({ token: l.accessToken })
}

const het = Date.now() + Number.parseInt(o.giay!, 10) * 1000
const lat: number[] = []
const loi: Record<string, number> = {}
let ok = 0
console.log(`Bán liên tục ${o.giay} giây × ${N} máy qua ${BASE} …`)
const tick = setInterval(
  () =>
    console.log(
      `  ${new Date().toLocaleTimeString('vi-VN')}  hóa đơn ${ok}, lỗi ${Object.values(loi).reduce((a, b) => a + b, 0)}`,
    ),
  15_000,
)
await Promise.all(
  may.map(async (m) => {
    while (Date.now() < het) {
      try {
        const r = await call('POST', '/api/v1/sales/invoices', {
          token: m.token,
          branch,
          key: randomUUID(),
          body: {
            warehouseId: wh,
            lines: [{ productId: p.id, qty: '1' }],
            payments: [{ method: 'CASH', amount: '10000' }],
            expectedTotal: '10000',
          },
        })
        if (r.status === 200 || r.status === 201) {
          ok++
          lat.push(r.ms)
        } else loi[`${r.status} ${r.body?.code ?? ''}`] = (loi[`${r.status} ${r.body?.code ?? ''}`] ?? 0) + 1
        const t = await call('GET', '/api/v1/time', { token: m.token })
        if (t.status !== 200) loi[`giờ ${t.status}`] = (loi[`giờ ${t.status}`] ?? 0) + 1
      } catch (e) {
        const k = `mạng: ${(e as Error).message}`
        loi[k] = (loi[k] ?? 0) + 1
      }
    }
  }),
)
clearInterval(tick)
lat.sort((a, b) => a - b)
const p95 = lat[Math.floor(lat.length * 0.95)] ?? 0
const tongLoi = Object.values(loi).reduce((a, b) => a + b, 0)
console.log(
  `Hóa đơn thành công: ${ok} · lỗi: ${tongLoi} · p95 ${Math.round(p95)} ms · chậm nhất ${Math.round(lat.at(-1) ?? 0)} ms`,
)
for (const [k, v] of Object.entries(loi)) console.log(`  ✘ ${k}: ${v}`)
console.log(tongLoi === 0 ? 'KẾT QUẢ: ĐẠT — không gián đoạn' : 'KẾT QUẢ: KHÔNG ĐẠT')
process.exit(tongLoi === 0 ? 0 : 1)
