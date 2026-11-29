/**
 * Thiết lập (01 A3, 01-csdl-gd1 §14): chỉ lưu & đọc. Module khác gọi get(key, branchId).
 * Thứ tự: dòng BRANCH của chi nhánh (khóa phạm vi BRANCH) → dòng SYSTEM → mặc định trong contracts.
 * Mọi thay đổi ghi nhật ký (before/after).
 */
import { Inject, Injectable } from '@nestjs/common'
import {
  DomainError,
  SETTING_DEFS,
  SETTING_KEYS,
  type SettingKey,
  type SettingScope,
  isSettingKey,
  validateSettingValue,
} from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import type { AuthContext } from '../auth/context'
import { newId } from '../common/ids'

export interface SettingDto {
  key: SettingKey
  scope: SettingScope
  branchId: string | null
  value: unknown
  isDefault: boolean
}

export interface SettingUpdate {
  scope: SettingScope
  branchId?: string | null
  key: string
  value: unknown
}

@Injectable()
export class SettingsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
  ) {}

  /** Giá trị hiệu lực của khóa (branchId bắt buộc với khóa phạm vi BRANCH, bỏ qua với khóa SYSTEM). */
  async get<T = unknown>(key: SettingKey, branchId?: string | null, db: Queryable = this.pool): Promise<T> {
    const def = SETTING_DEFS[key]
    const useBranch = def.scope === 'BRANCH'
    if (useBranch && !branchId) throw new Error(`Thiết lập ${key} cần branchId`)
    const r = await db.query<{ value: unknown }>(
      `SELECT value FROM settings WHERE key = $1 AND scope = $2 AND branch_id IS NOT DISTINCT FROM $3`,
      [key, def.scope, useBranch ? branchId : null],
    )
    return (r.rows.length ? r.rows[0]!.value : def.default) as T
  }

  async list(scope: SettingScope, branchId?: string | null): Promise<SettingDto[]> {
    if (scope === 'BRANCH' && !branchId) throw new DomainError('VALIDATION_FAILED', 'Thiếu branchId')
    const keys = SETTING_KEYS.filter((k) => SETTING_DEFS[k].scope === scope)
    const r = await this.pool.query<{ key: string; value: unknown }>(
      `SELECT key, value FROM settings WHERE scope = $1 AND branch_id IS NOT DISTINCT FROM $2`,
      [scope, scope === 'BRANCH' ? branchId : null],
    )
    const stored = new Map(r.rows.map((x) => [x.key, x.value]))
    return keys.map((key) => ({
      key,
      scope,
      branchId: scope === 'BRANCH' ? branchId! : null,
      value: stored.has(key) ? stored.get(key) : SETTING_DEFS[key].default,
      isDefault: !stored.has(key),
    }))
  }

  /** Kiểm hết rồi mới ghi; mỗi khóa đổi giá trị → 1 dòng nhật ký. */
  async update(tx: DbClient, who: AuthContext, items: SettingUpdate[]): Promise<SettingDto[]> {
    for (const it of items) {
      if (!isSettingKey(it.key)) throw new DomainError('VALIDATION_FAILED', `Không có thiết lập ${it.key}`)
      const def = SETTING_DEFS[it.key]
      if (def.scope !== it.scope)
        throw new DomainError('VALIDATION_FAILED', `${it.key} là thiết lập phạm vi ${def.scope}`)
      if (it.scope === 'BRANCH' && !it.branchId)
        throw new DomainError('VALIDATION_FAILED', `${it.key}: thiếu branchId`)
      const err = validateSettingValue(it.key, it.value)
      if (err) throw new DomainError('VALIDATION_FAILED', err)
    }
    const out: SettingDto[] = []
    for (const it of items) {
      const key = it.key as SettingKey
      const branchId = it.scope === 'BRANCH' ? it.branchId! : null
      const before = await this.get(key, branchId, tx)
      await tx.query(
        `INSERT INTO settings(id, scope, branch_id, key, value, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6)
         ON CONFLICT (scope, branch_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [newId(), it.scope, branchId, key, JSON.stringify(it.value), who.userId],
      )
      if (JSON.stringify(before) !== JSON.stringify(it.value))
        await this.audit.write(tx, who, {
          module: 'platform',
          action: 'UPDATE',
          entityType: 'setting',
          entityCode: key,
          branchId,
          before: { [key]: before },
          after: { [key]: it.value },
        })
      out.push({ key, scope: it.scope, branchId, value: it.value, isDefault: false })
    }
    return out
  }
}
