/** Nhật ký thao tác (01 A4): chỉ thêm, không sửa/xóa. Ghi trong cùng giao dịch với thay đổi. */
import { Injectable } from '@nestjs/common'
import type { Queryable } from '@kiot/posting-engine'
import { decodeCursor, type Page, pageLimit, toPage } from '../common/pagination'
import { idList } from '../common/validation'

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'CANCEL'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  /** S21: đặt lại mật khẩu / 2 lớp bằng lệnh vận hành (xóa đếm sai mật khẩu). */
  | 'LOGIN_RESET'
  | 'LOGOUT'
  | 'EXPORT'
  | 'PRINT'
  | 'POST'
  | 'REPLACE'
  | 'ACTIVATE'
  | 'DEACTIVATE'
  | 'PERMISSION'
  | 'LOCK'

/** Người thao tác (AuthContext thỏa giao diện này). */
export interface AuditActor {
  userId?: string | null
  branchId?: string | null
  deviceId?: string | null
  ip?: string | null
}

export interface AuditInput {
  module: string
  action: AuditAction
  entityType: string
  entityId?: string | null
  entityCode?: string | null
  before?: unknown
  after?: unknown
  branchId?: string | null
}

export interface AuditLogDto {
  id: string
  at: string
  userId: string | null
  /** Tên hiển thị người làm (KV-073). */
  userName: string | null
  /** Tên đăng nhập người làm (CR-040: lọc / xem theo tài khoản). */
  username: string | null
  branchId: string | null
  /** Tên chi nhánh (CR-040). */
  branchName: string | null
  deviceId: string | null
  ip: string | null
  module: string
  action: string
  entityType: string
  entityId: string | null
  entityCode: string | null
  before: unknown
  after: unknown
}

const j = (v: unknown) => (v === undefined ? null : JSON.stringify(v))

@Injectable()
export class AuditService {
  async write(db: Queryable, who: AuditActor | null, e: AuditInput) {
    await db.query(
      `INSERT INTO audit_logs(user_id, branch_id, device_id, ip, module, action, entity_type, entity_id, entity_code, before, after)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        who?.userId ?? null,
        e.branchId !== undefined ? e.branchId : (who?.branchId ?? null),
        who?.deviceId ?? null,
        who?.ip ?? null,
        e.module,
        e.action,
        e.entityType,
        e.entityId ?? null,
        e.entityCode ?? null,
        j(e.before),
        j(e.after),
      ],
    )
  }

  async list(
    db: Queryable,
    f: {
      entityType?: string
      entityId?: string
      userId?: string
      branchIds?: string[]
      module?: string
      action?: string
      /** CR-040: tìm theo mã, tên / tài khoản người làm, nội dung thay đổi (không dấu). */
      q?: string
      from?: string
      to?: string
      cursor?: string
      limit?: string
    },
  ): Promise<Page<AuditLogDto>> {
    const limit = pageLimit(f.limit)
    const cur = decodeCursor<{ id: string }>(f.cursor)
    const r = await db.query(
      `SELECT a.id::text, a.at, a.user_id, u.display_name AS user_name, u.username, a.branch_id, b.name AS branch_name, a.device_id, a.ip, a.module, a.action,
              a.entity_type, a.entity_id, a.entity_code, a.before, a.after
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN branches b ON b.id = a.branch_id
       WHERE ($1::text[] IS NULL OR a.entity_type = ANY($1)) AND ($2::uuid IS NULL OR a.entity_id = $2)
         AND ($3::uuid[] IS NULL OR a.user_id = ANY($3)) AND ($4::uuid[] IS NULL OR a.branch_id = ANY($4))
         AND ($5::text IS NULL OR a.module = $5) AND ($6::text[] IS NULL OR a.action = ANY($6))
         AND ($7::timestamptz IS NULL OR a.at >= $7) AND ($8::timestamptz IS NULL OR a.at < $8)
         AND ($9::bigint IS NULL OR a.id < $9)
         AND ($11::text IS NULL OR bo_dau(concat_ws(' ', a.entity_code, u.display_name, u.username, a.ip,
               a.after::text, a.before::text)) LIKE '%' || bo_dau($11) || '%')
       ORDER BY a.id DESC LIMIT $10`,
      [
        idList(f.entityType),
        f.entityId ?? null,
        idList(f.userId),
        f.branchIds ?? null,
        f.module ?? null,
        idList(f.action),
        f.from ?? null,
        f.to ?? null,
        cur?.id ?? null,
        limit + 1,
        f.q?.trim() ? f.q.trim() : null,
      ],
    )
    return toPage(
      r.rows,
      limit,
      (x): AuditLogDto => ({
        id: x.id,
        at: (x.at as Date).toISOString(),
        userId: x.user_id,
        userName: x.user_name ?? null,
        username: x.username ?? null,
        branchId: x.branch_id,
        branchName: x.branch_name ?? null,
        deviceId: x.device_id,
        ip: x.ip,
        module: x.module,
        action: x.action,
        entityType: x.entity_type,
        entityId: x.entity_id,
        entityCode: x.entity_code,
        before: x.before,
        after: x.after,
      }),
      (x) => ({ id: x.id }),
    )
  }
}
