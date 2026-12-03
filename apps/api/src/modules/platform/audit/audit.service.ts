/** Nhật ký thao tác (01 A4): chỉ thêm, không sửa/xóa. Ghi trong cùng giao dịch với thay đổi. */
import { Injectable } from '@nestjs/common'
import type { Queryable } from '@kiot/posting-engine'
import { decodeCursor, type Page, pageLimit, toPage } from '../common/pagination'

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
  branchId: string | null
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
      from?: string
      to?: string
      cursor?: string
      limit?: string
    },
  ): Promise<Page<AuditLogDto>> {
    const limit = pageLimit(f.limit)
    const cur = decodeCursor<{ id: string }>(f.cursor)
    const r = await db.query(
      `SELECT id::text, at, user_id, branch_id, device_id, ip, module, action, entity_type, entity_id, entity_code, before, after
       FROM audit_logs
       WHERE ($1::text IS NULL OR entity_type = $1) AND ($2::uuid IS NULL OR entity_id = $2)
         AND ($3::uuid IS NULL OR user_id = $3) AND ($4::uuid[] IS NULL OR branch_id = ANY($4))
         AND ($5::text IS NULL OR module = $5) AND ($6::text IS NULL OR action = $6)
         AND ($7::timestamptz IS NULL OR at >= $7) AND ($8::timestamptz IS NULL OR at < $8)
         AND ($9::bigint IS NULL OR id < $9)
       ORDER BY id DESC LIMIT $10`,
      [
        f.entityType ?? null,
        f.entityId ?? null,
        f.userId ?? null,
        f.branchIds ?? null,
        f.module ?? null,
        f.action ?? null,
        f.from ?? null,
        f.to ?? null,
        cur?.id ?? null,
        limit + 1,
      ],
    )
    return toPage(
      r.rows,
      limit,
      (x): AuditLogDto => ({
        id: x.id,
        at: (x.at as Date).toISOString(),
        userId: x.user_id,
        branchId: x.branch_id,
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
