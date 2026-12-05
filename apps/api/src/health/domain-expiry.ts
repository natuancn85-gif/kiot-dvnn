/**
 * TM3 — Nhắc gia hạn tên miền (bản chạy ở máy cửa hàng, vào từ xa qua Cloudflare Tunnel bằng tên miền của khách).
 * Tên miền hết hạn = mọi máy ở xa mất kết nối → nhắc Chủ cửa hàng từ 30 ngày trước, mỗi ngày 1 thông báo.
 * Hạn tên miền đọc qua RDAP (chuẩn công khai, không cần tài khoản): https://rdap.org/domain/<tên miền> (tự chuyển tới nhà đăng ký).
 * Chỉ chạy ở bản có việc nền (`NIGHTLY_CHECK=1`) và khi có `KIOT_TEN_MIEN`.
 */
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { DB_POOL, type DbPool } from '../db.provider'
import { NotificationService } from '../modules/platform'

export const DOMAIN_WARN_DAYS = 30
const DAY_MS = 86_400_000

type FetchFn = (
  url: string,
  init?: { signal?: AbortSignal; headers?: Record<string, string> },
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

/** Tên miền gốc hợp lệ (vd. `cuahang.vn`, `abc.com.vn`) — chữ thường, không giao thức / đường dẫn. */
export function normalizeDomain(raw: string | undefined): string | null {
  const d = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.$/, '')
  return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d) ? d : null
}

/** Lấy ngày hết hạn từ kết quả RDAP (sự kiện `expiration`). */
export function rdapExpiry(body: unknown): Date | null {
  const events = (body as { events?: { eventAction?: string; eventDate?: string }[] })?.events
  if (!Array.isArray(events)) return null
  const e = events.find((x) => x?.eventAction === 'expiration' && x.eventDate)
  const t = e ? new Date(e.eventDate!) : null
  return t && !Number.isNaN(t.getTime()) ? t : null
}

export async function lookupExpiry(
  domain: string,
  fetchFn: FetchFn = fetch as unknown as FetchFn,
): Promise<Date | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 15_000)
  try {
    const r = await fetchFn(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      signal: ctl.signal,
      headers: { accept: 'application/rdap+json, application/json' },
    })
    if (!r.ok) return null
    return rdapExpiry(await r.json())
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

/** Số ngày còn lại (làm tròn xuống, có thể âm khi đã hết hạn). */
export function daysLeft(expiresAt: Date, now: Date): number {
  return Math.floor((expiresAt.getTime() - now.getTime()) / DAY_MS)
}

export interface DomainStatus {
  domain: string
  expiresAt: string | null
  daysLeft: number | null
  checkedAt: string
}

@Injectable()
export class DomainExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('TenMien')
  private timer: NodeJS.Timeout | null = null
  last: DomainStatus | null = null

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly notifications: NotificationService,
  ) {}

  onModuleInit(): void {
    const domain = normalizeDomain(process.env.KIOT_TEN_MIEN)
    if (!domain || process.env.NIGHTLY_CHECK !== '1') return
    const run = () =>
      void this.check(domain).catch((e) => this.log.warn(`Không kiểm được hạn tên miền: ${String(e)}`))
    // Chờ 1 phút sau khi bật (mạng có thể chưa sẵn), rồi mỗi 12 giờ.
    this.timer = setTimeout(() => {
      run()
      this.timer = setInterval(run, 12 * 3_600_000)
      this.timer.unref()
    }, 60_000)
    this.timer.unref()
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer)
  }

  /** Kiểm 1 lần; còn ≤ 30 ngày → thông báo Chủ cửa hàng (mỗi ngày tối đa 1 lần). Trả số người nhận mới. */
  async check(domain: string, now = new Date(), fetchFn?: FetchFn): Promise<number> {
    const exp = await lookupExpiry(domain, fetchFn)
    const left = exp ? daysLeft(exp, now) : null
    this.last = {
      domain,
      expiresAt: exp?.toISOString() ?? null,
      daysLeft: left,
      checkedAt: now.toISOString(),
    }
    if (left === null || left > DOMAIN_WARN_DAYS) return 0
    const owners = await this.pool.query<{ id: string }>(`SELECT id FROM users WHERE is_owner`)
    if (!owners.rowCount) return 0
    const day = now.toISOString().slice(0, 10)
    return this.notifications.send(
      this.pool,
      {
        template: 'system.domain_expiring',
        data: { domain, expiresAt: exp!.toISOString(), daysLeft: left },
        userIds: owners.rows.map((r) => r.id),
      },
      `domain-expiry:${domain}:${day}`,
    )
  }
}
