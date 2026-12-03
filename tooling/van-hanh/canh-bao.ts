/**
 * S21 — Dịch vụ cảnh báo (container "canh-bao" trong infra/compose.yml). Mỗi phút kiểm tra rồi nhắn Telegram khi có chuyện:
 *  - API: 2 bản có trả lời /health không; p95 thời gian trả lời + tỉ lệ lỗi 5xx (đọc số liệu Caddy)
 *  - CSDL: phiên chờ khóa lâu, deadlock mới
 *  - Hàng đợi: sự kiện outbox chưa gửi > 5 phút; tính lại giá vốn chờ > 15 phút
 *  - Máy bán: mất kết nối > 20 phút trong giờ bán (7h–22h) → hóa đơn offline đang chờ gửi; hóa đơn offline lỗi mới
 *  - Sao lưu: đẩy WAL lỗi, bản nền quá 26 giờ, dịch vụ sao lưu / đẩy lên mạng ngừng, ổ sao lưu sắp đầy
 *  - 07:00 mỗi ngày: tóm tắt (kiểm bất biến đêm qua, sao lưu, máy bán, 2FA Chủ cửa hàng)
 * Không có TELEGRAM_BOT_TOKEN → chỉ in ra log (xem bằng: docker compose logs canh-bao).
 */
import { existsSync, readFileSync, statfsSync } from 'node:fs'
import pg from 'pg'
import {
  type AlertState,
  decide,
  diffBuckets,
  type HistBucket,
  parseCaddyMetrics,
  quantile,
  vnHour,
} from './canh-bao-lib'

const env = process.env
const MT = env.MOI_TRUONG === 'thu' ? 'THỬ NGHIỆM' : 'CHÍNH THỨC'
const APIS = (env.API_URLS ?? 'http://api-a:3000,http://api-b:3000').split(',')
const METRICS = env.CADDY_METRICS_URL ?? 'http://web:9180/metrics'
const SAO_LUU = env.THU_MUC_SAO_LUU_TRONG ?? '/sao-luu'
const MOI_PHUT = Number.parseInt(env.CANH_BAO_CHU_KY_MS ?? '60000', 10)
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 })
pool.on('error', (e) => console.warn('[cảnh báo] CSDL:', e.message))

async function gui(text: string): Promise<void> {
  const msg = `[${MT}] ${text}`
  console.log(new Date().toISOString(), msg)
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: msg }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!r.ok) console.warn('[cảnh báo] Telegram trả', r.status, await r.text())
  } catch (e) {
    console.warn('[cảnh báo] không gửi được Telegram:', (e as Error).message)
  }
}

const states = new Map<string, AlertState>()
async function bao(key: string, bad: boolean, message: string): Promise<void> {
  const d = decide(states.get(key), bad, message, Date.now())
  states.set(key, d.state)
  if (d.send) await gui(d.send)
}

const docJson = (f: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(readFileSync(`${SAO_LUU}/trang-thai/${f}`, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}
const tuoiPhut = (iso: unknown) =>
  typeof iso === 'string' ? (Date.now() - new Date(iso).getTime()) / 60_000 : Number.POSITIVE_INFINITY
const q = async <T extends pg.QueryResultRow>(sql: string, p: unknown[] = []) =>
  (await pool.query<T>(sql, p)).rows

// ───────────── các phép kiểm ─────────────
const apiFail = new Map<string, number>()
async function kiemApi() {
  for (const u of APIS) {
    let ok = false
    try {
      const r = await fetch(`${u}/health`, { signal: AbortSignal.timeout(5000) })
      ok = r.ok && ((await r.json()) as { db?: boolean }).db === true
    } catch {
      ok = false
    }
    const n = ok ? 0 : (apiFail.get(u) ?? 0) + 1
    apiFail.set(u, n)
    await bao(
      `api:${u}`,
      n >= 2,
      `Máy chủ API ${new URL(u).hostname} không trả lời (bản còn lại vẫn phục vụ)`,
    )
  }
  const down = [...apiFail.values()].filter((n) => n >= 2).length
  await bao('api:all', down === APIS.length, 'CẢ HAI máy chủ API ngừng — thu ngân đang bán offline')
}

let prevHist: { buckets: HistBucket[]; total: number; errors5xx: number } | null = null
async function kiemTocDo() {
  let cur: ReturnType<typeof parseCaddyMetrics>
  try {
    cur = parseCaddyMetrics(await (await fetch(METRICS, { signal: AbortSignal.timeout(5000) })).text())
  } catch {
    return
  }
  const prev = prevHist
  prevHist = cur
  if (!prev) return
  const d = diffBuckets(prev.buckets, cur.buckets)
  const n = cur.total >= prev.total ? cur.total - prev.total : cur.total
  const e = cur.errors5xx >= prev.errors5xx ? cur.errors5xx - prev.errors5xx : cur.errors5xx
  const p95 = quantile(d, 0.95)
  await bao(
    'tocdo',
    n >= 20 && p95 !== null && p95 > Number.parseFloat(env.NGUONG_P95_GIAY ?? '1.5'),
    `API chậm: 95% yêu cầu trong phút qua mất tới ${p95?.toFixed(2)} giây (${n} yêu cầu)`,
  )
  await bao(
    'loi5xx',
    e >= 5 && e / Math.max(n, 1) > 0.05,
    `API lỗi nhiều: ${e}/${n} yêu cầu lỗi máy chủ trong phút qua`,
  )
}

let prevDeadlocks: number | null = null
async function kiemCsdl() {
  const [k] = await q<{ n: number; max_s: number | null }>(
    `SELECT count(*)::int AS n, max(extract(epoch FROM now() - query_start))::float AS max_s
     FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND now() - query_start > interval '5 seconds'`,
  )
  await bao(
    'khoa',
    (k?.n ?? 0) > 0,
    `CSDL: ${k?.n} phiên đang chờ khóa lâu (tối đa ${Math.round(k?.max_s ?? 0)} giây)`,
  )
  const [dl] = await q<{ d: string }>(
    `SELECT deadlocks::text AS d FROM pg_stat_database WHERE datname = current_database()`,
  )
  const d = Number.parseInt(dl?.d ?? '0', 10)
  if (prevDeadlocks !== null && d > prevDeadlocks)
    await gui(`⚠️ CSDL: ${d - prevDeadlocks} deadlock mới (xem log db)`)
  prevDeadlocks = d
}

async function kiemHangDoi() {
  const [o] = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM outbox_events WHERE sent_at IS NULL AND available_at < now() - interval '5 minutes'`,
  )
  await bao(
    'outbox',
    (o?.n ?? 0) > 0,
    `Hàng đợi sự kiện kẹt: ${o?.n} sự kiện chưa xử lý > 5 phút (việc nền có chạy không?)`,
  )
  const [r] = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM cost_recalc_queue WHERE created_at < now() - interval '15 minutes'`,
  )
  await bao('recalc', (r?.n ?? 0) > 0, `Tính lại giá vốn chậm: ${r?.n} mục chờ > 15 phút`)
}

let lastIssueCheck = new Date()
async function kiemMayBan() {
  const now = new Date()
  const gio = vnHour(now)
  const off =
    gio >= 7 && gio < 22
      ? await q<{ code: string; branch: string; phut: number }>(
          `SELECT d.code, b.code AS branch, (extract(epoch FROM now() - d.last_seen_at) / 60)::int AS phut
           FROM devices d JOIN branches b ON b.id = d.branch_id
           WHERE d.status = 'ACTIVE' AND d.last_seen_at > now() - interval '12 hours'
             AND d.last_seen_at < now() - interval '20 minutes'
           ORDER BY b.code, d.code`,
        )
      : []
  await bao(
    'mayban',
    off.length > 0,
    `Máy bán mất kết nối: ${off.map((x) => `${x.code} (${x.branch}, ${x.phut} phút)`).join(', ')} — hóa đơn offline đang chờ gửi`,
  )
  const iss = await q<{ n: number; branches: string }>(
    `SELECT count(*)::int AS n, string_agg(DISTINCT b.code, ', ') AS branches
     FROM offline_invoice_issues i JOIN branches b ON b.id = i.branch_id
     WHERE i.kind = 'ERROR' AND i.created_at > $1`,
    [lastIssueCheck],
  )
  lastIssueCheck = now
  if ((iss[0]?.n ?? 0) > 0)
    await gui(
      `⚠️ ${iss[0]!.n} hóa đơn offline lỗi mới (${iss[0]!.branches}) — xem mục "Hóa đơn offline cần xem"`,
    )
}

async function kiemSaoLuu() {
  if (!existsSync(`${SAO_LUU}/trang-thai`)) return
  const wal = docJson('wal.json')
  await bao('saoluu:dv', tuoiPhut(wal?.luc) > 5, 'Dịch vụ sao lưu ngừng (không cập nhật trạng thái > 5 phút)')
  const loiMoi =
    wal?.lucLoiCuoi &&
    (!wal.lucDayCuoi || String(wal.lucLoiCuoi) > String(wal.lucDayCuoi)) &&
    tuoiPhut(wal.lucLoiCuoi) < 10
  await bao(
    'saoluu:wal',
    Boolean(loiMoi),
    'Sao lưu liên tục (WAL) đang lỗi — kiểm tra ổ sao lưu còn cắm / còn chỗ',
  )
  const nen = docJson('ban-nen.json')
  await bao('saoluu:nen', tuoiPhut(nen?.luc) > 26 * 60, 'Bản sao lưu đêm quá 26 giờ chưa có bản mới')
  const loi = docJson('loi.json')
  await bao('saoluu:loi', loi !== null, `Sao lưu lỗi: ${String(loi?.viec ?? '')}`)
  if (env.B2_BUCKET) {
    const m = docJson('len-mang.json')
    await bao(
      'saoluu:mang',
      tuoiPhut(m?.luc) > 15,
      'Đẩy sao lưu lên Backblaze ngừng > 15 phút (mạng / khóa B2?)',
    )
  }
  try {
    const s = statfsSync(SAO_LUU)
    const conLai = s.bavail / s.blocks
    await bao('saoluu:o', conLai < 0.1, `Ổ sao lưu sắp đầy: còn ${(conLai * 100).toFixed(1)}%`)
  } catch {
    /* bỏ qua */
  }
}

let ngayTomTat = ''
async function tomTat() {
  const now = new Date()
  const ngay = new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10)
  if (vnHour(now) !== 7 || ngayTomTat === ngay) return
  ngayTomTat = ngay
  const dong: string[] = [`📋 Tóm tắt sáng ${ngay}`]
  const [run] = await q<{ status: string; problem_count: number; started_at: Date }>(
    `SELECT status, problem_count, started_at FROM invariant_runs WHERE trigger = 'NIGHTLY'
     AND started_at > now() - interval '12 hours' ORDER BY started_at DESC LIMIT 1`,
  )
  dong.push(
    !run
      ? '⚠️ Đêm qua KHÔNG chạy kiểm tra số liệu (việc nền có chạy không?)'
      : run.status === 'OK'
        ? '✅ Kiểm tra số liệu kho / tiền đêm qua: 0 sai lệch'
        : `⚠️ Kiểm tra số liệu đêm qua: ${run.status === 'FAILED' ? 'chạy lỗi' : `${run.problem_count} sai lệch`} — xem Thiết lập › Kiểm tra số liệu`,
  )
  const nen = docJson('ban-nen.json')
  dong.push(
    nen
      ? `${tuoiPhut(nen.luc) < 26 * 60 ? '✅' : '⚠️'} Sao lưu đêm: ${String(nen.ten)} (${Math.round(Number(nen.bytes) / 1048576)} MB)`
      : '⚠️ Chưa thấy bản sao lưu đêm',
  )
  if (!env.B2_BUCKET) {
    // Không sao lưu lên mạng → nhắc chép ổ dự phòng mỗi tuần (infra/scripts/chep-o-du-phong.sh)
    const f = `${SAO_LUU}/trang-thai/o-du-phong`
    const luc = existsSync(f) ? readFileSync(f, 'utf8').trim() : null
    if (!luc || tuoiPhut(luc) > 8 * 24 * 60)
      dong.push(
        `⚠️ Ổ dự phòng ${luc ? `chép lần cuối ${luc.slice(0, 10)}` : 'chưa chép lần nào'} — cắm ổ, chạy: bash infra/scripts/chep-o-du-phong.sh`,
      )
  }
  const [hd] = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM offline_invoice_issues WHERE status = 'OPEN' AND kind IN ('ERROR','REVIEW')`,
  )
  if ((hd?.n ?? 0) > 0) dong.push(`⚠️ ${hd!.n} hóa đơn offline đang chờ xem`)
  const [o] = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM users WHERE is_owner AND (two_factor_secret IS NULL OR two_factor_secret LIKE 'pending:%')`,
  )
  if ((o?.n ?? 0) > 0) dong.push('⚠️ Chủ cửa hàng chưa bật xác thực 2 lớp')
  await gui(dong.join('\n'))
}

async function vong() {
  for (const [ten, f] of [
    ['API', kiemApi],
    ['tốc độ', kiemTocDo],
    ['CSDL', kiemCsdl],
    ['hàng đợi', kiemHangDoi],
    ['máy bán', kiemMayBan],
    ['sao lưu', kiemSaoLuu],
    ['tóm tắt', tomTat],
  ] as const) {
    try {
      await f()
    } catch (e) {
      console.warn(`[cảnh báo] lỗi khi kiểm ${ten}:`, (e as Error).message)
    }
  }
}

console.log(
  `Cảnh báo ${MT}: kiểm mỗi ${MOI_PHUT / 1000} giây, Telegram ${env.TELEGRAM_BOT_TOKEN ? 'BẬT' : 'TẮT (chỉ ghi log)'}`,
)
await gui('🟢 Dịch vụ cảnh báo đã bật')
for (;;) {
  await vong()
  await new Promise((r) => setTimeout(r, MOI_PHUT))
}
