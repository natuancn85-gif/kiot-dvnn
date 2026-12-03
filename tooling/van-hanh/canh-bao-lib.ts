/** S21 — phần tính toán thuần của dịch vụ cảnh báo (test được, không gọi mạng / CSDL). */

export interface HistBucket {
  le: number
  count: number
}

/** Đọc histogram `caddy_http_request_duration_seconds` (định dạng Prometheus) → tổng theo `le` + số yêu cầu 5xx (infra/web/Caddyfile :9180). */
export function parseCaddyMetrics(text: string): { buckets: HistBucket[]; total: number; errors5xx: number } {
  const byLe = new Map<number, number>()
  let total = 0
  let errors5xx = 0
  for (const line of text.split('\n')) {
    if (!line.startsWith('caddy_http_request_duration_seconds_')) continue
    const m = /^caddy_http_request_duration_seconds_(bucket|count)\{([^}]*)\}\s+([0-9.eE+-]+)$/.exec(line)
    if (!m) continue
    const labels = Object.fromEntries(
      [...m[2]!.matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1]!, x[2]!] as const),
    )
    // Caddy 2.11 ghi mỗi yêu cầu theo handler đầu của từng route: "headers" (đầu chuỗi) và "subroute" (khối handle API / trang).
    // Lấy "subroute" → mỗi yêu cầu 1 lần; bỏ cổng số liệu (handler "metrics"). Trang tĩnh nhanh + ít → p95 chủ yếu là API.
    if (labels.handler !== 'subroute') continue
    const v = Number.parseFloat(m[3]!)
    if (m[1] === 'count') {
      total += v
      if (labels.code?.startsWith('5')) errors5xx += v
    } else {
      const le = labels.le === '+Inf' ? Number.POSITIVE_INFINITY : Number.parseFloat(labels.le ?? 'NaN')
      byLe.set(le, (byLe.get(le) ?? 0) + v)
    }
  }
  const buckets = [...byLe.entries()].map(([le, count]) => ({ le, count })).sort((a, b) => a.le - b.le)
  return { buckets, total, errors5xx }
}

/** Hiệu 2 lần đọc (counter tăng dần; tiến trình khởi động lại → lấy bản sau). */
export function diffBuckets(prev: HistBucket[], cur: HistBucket[]): HistBucket[] {
  const p = new Map(prev.map((b) => [b.le, b.count]))
  const reset = cur.some((b) => b.count < (p.get(b.le) ?? 0))
  return cur.map((b) => ({ le: b.le, count: reset ? b.count : b.count - (p.get(b.le) ?? 0) }))
}

/** Phân vị q (0..1) ước lượng từ histogram tích lũy (nội suy tuyến tính trong khoảng). null nếu không có yêu cầu. */
export function quantile(buckets: HistBucket[], q: number): number | null {
  const inf = buckets.find((b) => b.le === Number.POSITIVE_INFINITY)
  const n = inf ? inf.count : (buckets.at(-1)?.count ?? 0)
  if (n <= 0) return null
  const target = q * n
  let prevLe = 0
  let prevCount = 0
  for (const b of buckets) {
    if (b.count >= target) {
      if (b.le === Number.POSITIVE_INFINITY) return prevLe
      const span = b.count - prevCount
      return span <= 0 ? b.le : prevLe + ((b.le - prevLe) * (target - prevCount)) / span
    }
    prevLe = b.le
    prevCount = b.count
  }
  return prevLe
}

export interface AlertState {
  bad: boolean
  since: number
  lastSent: number
}

/**
 * Quyết định gửi tin cho 1 loại cảnh báo: chuyển sang xấu → gửi; vẫn xấu → nhắc lại sau `repeatMs`; hết xấu → gửi "đã ổn".
 * Trả về nội dung cần gửi (hoặc null) + trạng thái mới.
 */
export function decide(
  prev: AlertState | undefined,
  bad: boolean,
  message: string,
  now: number,
  repeatMs = 60 * 60_000,
): { send: string | null; state: AlertState } {
  if (bad) {
    if (!prev?.bad) return { send: `⚠️ ${message}`, state: { bad: true, since: now, lastSent: now } }
    if (now - prev.lastSent >= repeatMs) {
      const mins = Math.round((now - prev.since) / 60_000)
      return { send: `⚠️ (vẫn còn, ${mins} phút) ${message}`, state: { ...prev, lastSent: now } }
    }
    return { send: null, state: prev }
  }
  if (prev?.bad) return { send: `✅ Đã ổn lại: ${message}`, state: { bad: false, since: now, lastSent: now } }
  return { send: null, state: prev ?? { bad: false, since: now, lastSent: 0 } }
}

/** Giờ VN (0..23) của một thời điểm. */
export const vnHour = (d: Date) => (d.getUTCHours() + 7) % 24
