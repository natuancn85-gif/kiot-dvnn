/**
 * Thông báo trong ứng dụng (S05 việc 7). Nhận sự kiện `notification.requested`:
 * payload { template, data, branchId?, userIds?, permission? } — gửi cho userIds và/hoặc mọi người có
 * `permission` ở branchId. Chống nhận trùng theo eventId (lưu trong data._eventId).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../../db.provider'
import { newId } from '../common/ids'
import { decodeCursor, type Page, pageLimit, toPage } from '../common/pagination'
import { PermissionService } from '../permissions/permission.service'
import { type DeliveredEvent, EventBus } from './event-bus'

export interface NotificationDto {
  id: string
  template: string
  data: Record<string, unknown>
  branchId: string | null
  createdAt: string
  readAt: string | null
}

export interface NotificationRequest {
  template: string
  data?: Record<string, unknown>
  branchId?: string
  userIds?: string[]
  permission?: string
}

@Injectable()
export class NotificationService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly bus: EventBus,
    private readonly perms: PermissionService,
  ) {}

  onModuleInit(): void {
    this.bus.on('notification.requested', 'platform.notifications', async (e) => {
      await this.handleEvent(e)
    })
  }

  async handleEvent(e: DeliveredEvent): Promise<number> {
    const p = e.payload as unknown as NotificationRequest
    if (!p?.template) return 0
    return this.send(this.pool, p, e.eventId)
  }

  /** Gửi thông báo; trả về số người nhận mới (đã nhận cùng eventId thì bỏ qua). */
  async send(db: Queryable, p: NotificationRequest, eventId?: string): Promise<number> {
    const users = new Set(p.userIds ?? [])
    if (p.permission && p.branchId)
      for (const u of await this.perms.usersWithPermission(db, p.branchId, p.permission)) users.add(u)
    let n = 0
    const data = { ...(p.data ?? {}), ...(eventId ? { _eventId: eventId } : {}) }
    for (const userId of users) {
      const r = await db.query(
        `INSERT INTO notifications(id, user_id, branch_id, template, data)
         SELECT $1,$2,$3,$4,$5
         WHERE $6::text IS NULL OR NOT EXISTS (
           SELECT 1 FROM notifications WHERE user_id = $2 AND data->>'_eventId' = $6)`,
        [newId(), userId, p.branchId ?? null, p.template, JSON.stringify(data), eventId ?? null],
      )
      n += r.rowCount ?? 0
    }
    return n
  }

  async list(
    userId: string,
    q: { unread?: boolean; cursor?: string; limit?: string; template?: string },
  ): Promise<Page<NotificationDto> & { unreadCount: number }> {
    const limit = pageLimit(q.limit)
    const cur = decodeCursor<{ id: string }>(q.cursor)
    const r = await this.pool.query(
      `SELECT id, template, data, branch_id, created_at, read_at FROM notifications
       WHERE user_id = $1 AND (NOT $2::bool OR read_at IS NULL)
         AND ($3::uuid IS NULL OR id < $3) AND ($5::text IS NULL OR template = $5)
       ORDER BY id DESC LIMIT $4`,
      [userId, q.unread ?? false, cur?.id ?? null, limit + 1, q.template ?? null],
    )
    const c = await this.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    )
    const page = toPage(
      r.rows,
      limit,
      (x): NotificationDto => {
        const { _eventId: _drop, ...data } = x.data as Record<string, unknown>
        return {
          id: x.id,
          template: x.template,
          data,
          branchId: x.branch_id,
          createdAt: (x.created_at as Date).toISOString(),
          readAt: x.read_at ? (x.read_at as Date).toISOString() : null,
        }
      },
      (x) => ({ id: x.id }),
    )
    return { ...page, unreadCount: c.rows[0]!.n }
  }

  async markRead(userId: string, id?: string): Promise<void> {
    const r = await this.pool.query(
      // CR-054: "đã đọc tất cả" không xóa cảnh báo hủy chứng từ — phải xác nhận từng cái ở dải cảnh báo đầu trang.
      `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL
         AND ($2::uuid IS NULL AND template <> 'doc.cancelled' OR id = $2)`,
      [userId, id ?? null],
    )
    if (id && !r.rowCount) {
      const e = await this.pool.query(`SELECT 1 FROM notifications WHERE id = $1 AND user_id = $2`, [
        id,
        userId,
      ])
      if (!e.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy thông báo')
    }
  }
}
