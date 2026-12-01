/**
 * Đo độ lệch đồng hồ máy bán (12 §6.3) — mỗi lần gọi API khi online:
 * lệch = giờ máy chủ (header Date) − giờ máy (điểm giữa lúc gửi và lúc nhận), kèm mốc đồng hồ đơn điệu
 * (performance.now — không đổi khi người dùng chỉnh giờ). S19 dùng để ước tính giờ bán thật của hóa đơn offline.
 * Header Date chính xác tới giây → lệch sai số ±1 giây (ngưỡng nghi sai giờ là 15 phút).
 */
export interface ClockSample {
  /** giờ máy chủ − giờ máy, mili giây. */
  offsetMs: number
  /** performance.now() lúc đo. */
  monoMs: number
  /** Date.now() lúc đo. */
  deviceMs: number
  /** Trang đo (performance.now chỉ so được trong cùng 1 lần tải trang). */
  pageId?: string
}

/** Mã lần tải trang này — mốc đồng hồ đơn điệu của trang khác không dùng được. */
export const PAGE_ID =
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random())

const KEY = 'kiot.pos.clock'
let last: ClockSample | null = load()
const listeners = new Set<(s: ClockSample) => void>()

function load(): ClockSample | null {
  try {
    const v = localStorage.getItem(KEY)
    return v ? (JSON.parse(v) as ClockSample) : null
  } catch {
    return null
  }
}

export function recordClock(
  serverDate: string | null,
  sentMs: number,
  receivedMs: number,
  monoMs: number,
): void {
  if (!serverDate) return
  const server = Date.parse(serverDate)
  if (Number.isNaN(server)) return
  // Header Date làm tròn xuống giây → cộng nửa giây cho cân.
  const s: ClockSample = {
    offsetMs: Math.trunc(server + 500 - (sentMs + receivedMs) / 2),
    monoMs,
    deviceMs: receivedMs,
    pageId: PAGE_ID,
  }
  last = s
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* bỏ qua */
  }
  for (const f of listeners) f(s)
}

export const lastClock = (): ClockSample | null => last
export function onClock(f: (s: ClockSample) => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

/**
 * Dấu giờ của hóa đơn offline (12 §6.3): giờ máy lúc bán + độ lệch đo gần nhất + thời gian đơn điệu từ lúc đo
 * (máy chủ so 2 khoảng → biết đồng hồ máy bị chỉnh). Trang đã tải lại → không có thời gian đơn điệu.
 */
export function clockStamp(now = Date.now(), mono = performance.now()) {
  const s = last
  return {
    deviceSoldAt: new Date(now).toISOString(),
    clockOffsetMs: s ? Math.trunc(s.offsetMs) : null,
    clockSampledAt: s ? new Date(s.deviceMs).toISOString() : null,
    monotonicElapsedMs: s && s.pageId === PAGE_ID ? Math.max(0, Math.trunc(mono - s.monoMs)) : null,
  }
}

/** Giờ máy chủ ước tính bây giờ = giờ máy + lệch đo gần nhất. */
export const serverNow = (): Date => new Date(Date.now() + (last?.offsetMs ?? 0))

/** fetch có đo đồng hồ — truyền vào ApiClient. */
export const timedFetch: typeof fetch = async (input, init) => {
  const sent = Date.now()
  const r = await fetch(input, init)
  recordClock(r.headers.get('date'), sent, Date.now(), performance.now())
  return r
}
