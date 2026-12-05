/**
 * Kiểm giờ máy chủ (TM1): máy chủ đặt ở cửa hàng hay bị tắt / mất điện — pin BIOS yếu làm đồng hồ chạy sai → chứng từ
 * ghi sai ngày. Lúc khởi động + mỗi giờ: hỏi giờ Internet qua header `Date` của vài trang lớn (chỉ gửi HEAD, không gửi
 * dữ liệu gì), lệch quá CLOCK_MAX_SKEW_MS → `/health` báo `clock.ok = false`, máy bán / trang quản lý hiện cảnh báo.
 *
 * Bật: mặc định khi NODE_ENV=production; tắt bằng CLOCK_CHECK=0 (máy không có Internet), bật ép bằng CLOCK_CHECK=1.
 * Nguồn: CLOCK_CHECK_URLS (cách nhau dấu phẩy).
 */
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'

/** Lệch quá 2 phút = sai giờ (header Date chỉ chính xác tới giây). */
export const CLOCK_MAX_SKEW_MS = 2 * 60_000
export const CLOCK_CHECK_EVERY_MS = 60 * 60_000
export const DEFAULT_CLOCK_URLS = ['https://www.cloudflare.com', 'https://www.google.com']

export interface ClockStatus {
  /** null = chưa kiểm được (chưa có Internet / đang tắt). */
  ok: boolean | null
  /** giờ Internet − giờ máy chủ (mili giây). */
  offsetMs: number | null
  checkedAt: string | null
  source: string | null
}

type FetchLike = (
  url: string,
  init: { method: string; signal: AbortSignal },
) => Promise<{
  headers: { get(name: string): string | null }
}>

/** Đo lệch với 1 nguồn: lấy điểm giữa lúc gửi và lúc nhận (như máy bán — clock.ts). */
export async function measureOffset(
  url: string,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  now: () => number = Date.now,
  timeoutMs = 8_000,
): Promise<number | null> {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const sent = now()
    const r = await fetchFn(url, { method: 'HEAD', signal: ac.signal })
    const received = now()
    const d = r.headers.get('date')
    if (!d) return null
    const remote = Date.parse(d)
    if (Number.isNaN(remote)) return null
    // Header Date cắt phần lẻ giây → cộng 500ms để sai số đối xứng.
    return remote + 500 - Math.round((sent + received) / 2)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

/** Thử lần lượt các nguồn, lấy nguồn đầu tiên trả lời được. */
export async function checkClock(
  urls: string[] = DEFAULT_CLOCK_URLS,
  fetchFn?: FetchLike,
  now: () => number = Date.now,
): Promise<ClockStatus> {
  for (const u of urls) {
    const off = await measureOffset(u, fetchFn, now)
    if (off === null) continue
    return {
      ok: Math.abs(off) <= CLOCK_MAX_SKEW_MS,
      offsetMs: off,
      checkedAt: new Date(now()).toISOString(),
      source: u,
    }
  }
  return { ok: null, offsetMs: null, checkedAt: null, source: null }
}

export function clockCheckEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.CLOCK_CHECK === '0') return false
  if (env.CLOCK_CHECK === '1') return true
  return env.NODE_ENV === 'production'
}

@Injectable()
export class ClockCheckService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ClockCheck')
  private timer: ReturnType<typeof setInterval> | null = null
  private status: ClockStatus = { ok: null, offsetMs: null, checkedAt: null, source: null }

  current(): ClockStatus {
    return this.status
  }

  async run(): Promise<ClockStatus> {
    const urls = (process.env.CLOCK_CHECK_URLS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const s = await checkClock(urls.length ? urls : DEFAULT_CLOCK_URLS)
    // Mất Internet lúc kiểm → giữ kết quả lần trước (không xóa cảnh báo đang có).
    if (s.ok !== null) this.status = s
    if (s.ok === false)
      this.log.warn(
        `Giờ máy chủ lệch ${Math.round((s.offsetMs ?? 0) / 1000)} giây so với Internet (${s.source}) — chỉnh lại giờ máy`,
      )
    return this.status
  }

  onModuleInit(): void {
    if (!clockCheckEnabled()) return
    void this.run()
    this.timer = setInterval(() => void this.run(), CLOCK_CHECK_EVERY_MS)
    this.timer.unref?.()
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer)
  }
}
