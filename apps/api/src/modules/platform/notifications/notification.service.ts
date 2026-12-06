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

/**
 * CR-054: cảnh báo cần Chủ cửa hàng xem (hủy / sửa chứng từ, trả hàng, xuất hủy, kiểm kho do người khác làm). Hiện ở dải cảnh
 * báo đầu trang + trang "Cảnh báo" của Chủ cửa hàng và người làm; CHỈ hết khi Chủ cửa hàng bấm "Đã xem" (hết cho cả người làm).
 */
export const OWNER_ALERT_TEMPLATES = ['doc.cancelled', 'doc.alert']
export type OwnerAlertKind =
  | 'RETURN'
  | 'DISPOSAL'
  | 'INTERNAL_ISSUE'
  | 'STOCKTAKE'
  /** CR-063: in tạm tính rồi xóa giỏ / lập hóa đơn thấp hơn; 1 khách tích điểm quá nhiều hóa đơn trong ngày. */
  | 'CART_DISCARDED'
  | 'PAID_LESS'
  | 'POINTS_MANY'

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

  /** CR-054: báo Chủ cửa hàng + người làm về 1 chứng từ nhạy cảm vừa hoàn thành (gửi lại cùng chứng từ → không trùng). */
  async ownerAlert(
    db: Queryable,
    x: {
      kind: OwnerAlertKind
      branchId: string
      actorId: string
      docType: string
      docId: string
      code: string
      summary: string
      alsoUserIds?: (string | null | undefined)[]
    },
  ): Promise<void> {
    const owners = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE is_owner AND deleted_at IS NULL AND status = 'ACTIVE'`,
    )
    const who = await db.query<{ display_name: string }>(`SELECT display_name FROM users WHERE id = $1`, [
      x.actorId,
    ])
    await this.send(
      db,
      {
        template: 'doc.alert',
        branchId: x.branchId,
        userIds: [
          ...owners.rows.map((o) => o.id),
          x.actorId,
          ...(x.alsoUserIds ?? []).filter((u): u is string => !!u),
        ],
        data: {
          kind: x.kind,
          docType: x.docType,
          docId: x.docId,
          code: x.code,
          summary: x.summary,
          actorId: x.actorId,
          actorName: who.rows[0]?.display_name ?? '',
        },
      },
      `alert:${x.kind}:${x.docId}`,
    )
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
         AND ($3::uuid IS NULL OR id < $3)
         AND ($5::text IS NULL OR template = ANY(string_to_array($5, ',')))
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

  async markRead(userId: string, id?: string, isOwner = false): Promise<void> {
    if (!id) {
      // "Đã đọc tất cả" không xóa cảnh báo cần Chủ cửa hàng xem — phải xác nhận ở dải cảnh báo / trang Cảnh báo.
      await this.pool.query(
        `UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND template <> ALL($2)`,
        [userId, OWNER_ALERT_TEMPLATES],
      )
      return
    }
    const e = await this.pool.query<{ template: string; ev: string | null }>(
      `SELECT template, data->>'_eventId' AS ev FROM notifications WHERE id = $1 AND user_id = $2`,
      [id, userId],
    )
    const n = e.rows[0]
    if (!n) throw new DomainError('NOT_FOUND', 'Không tìm thấy thông báo')
    if (!OWNER_ALERT_TEMPLATES.includes(n.template)) {
      await this.pool.query(`UPDATE notifications SET read_at = now() WHERE id = $1 AND read_at IS NULL`, [
        id,
      ])
      return
    }
    // CR-054 (chủ dự án 05/12/2026): cảnh báo chỉ hết khi Chủ cửa hàng xem — khi đó hết cho cả người làm.
    if (!isOwner)
      throw new DomainError('PERMISSION_DENIED', 'Cảnh báo này chỉ hết khi Chủ cửa hàng bấm "Đã xem"')
    await this.pool.query(
      `UPDATE notifications SET read_at = now()
       WHERE read_at IS NULL AND (id = $1 OR ($2::text IS NOT NULL AND template = $3 AND data->>'_eventId' = $2))`,
      [id, n.ev, n.template],
    )
  }
}
