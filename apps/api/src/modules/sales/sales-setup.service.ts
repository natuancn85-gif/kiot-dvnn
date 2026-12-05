/** Danh mục phụ của bán hàng (04 C3): loại thu khác, kênh bán. Đồng bộ xuống máy bán (txid do trigger gán). */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, PermissionService, newId } from '../platform'

export interface SurchargeTypeDto {
  id: string
  code: string
  name: string
  value: string | null
  valueRatio: string | null
  autoApply: boolean
  refundable: boolean
  branchIds: string[] | null
  status: 'ACTIVE' | 'INACTIVE'
}
export interface SurchargeTypeInput {
  code?: string | null
  name: string
  value?: string | null
  valueRatio?: string | null
  autoApply?: boolean
  refundable?: boolean
  branchIds?: string[] | null
  status?: 'ACTIVE' | 'INACTIVE'
}
export interface SaleChannelDto {
  id: string
  name: string
  isDefault: boolean
}

const toSurcharge = (r: Record<string, unknown>): SurchargeTypeDto => ({
  id: r.id as string,
  code: r.code as string,
  name: r.name as string,
  value: (r.value as string) ?? null,
  valueRatio: (r.value_ratio as string) ?? null,
  autoApply: r.auto_apply as boolean,
  refundable: r.refundable as boolean,
  branchIds: (r.branch_scope as string[]) ?? null,
  status: r.status as 'ACTIVE' | 'INACTIVE',
})

@Injectable()
export class SalesSetupService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /** CR-049: loại thu khác áp cho chi nhánh nào thì cần quyền ở mọi chi nhánh đó; không giới hạn = toàn chuỗi. */
  private scope(
    a: AuthContext,
    key: 'sales.surcharge.create' | 'sales.surcharge.update',
    ...scopes: (readonly string[] | null | undefined)[]
  ) {
    return this.perms.assertBranchScope(this.pool, a, key, ...scopes.map((s) => (s?.length ? s : null)))
  }

  async surchargeTypes(branchId?: string | null, activeOnly = false): Promise<SurchargeTypeDto[]> {
    const r = await this.pool.query(
      `SELECT id, code, name, value::text, value_ratio::text, auto_apply, refundable, branch_scope, status FROM surcharge_types
       WHERE ($1::uuid IS NULL OR branch_scope IS NULL OR $1 = ANY(branch_scope)) AND (NOT $2::bool OR status = 'ACTIVE')
       ORDER BY code`,
      [branchId ?? null, activeOnly],
    )
    return r.rows.map(toSurcharge)
  }

  private check(b: SurchargeTypeInput) {
    if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên loại thu')
    if (b.value && b.valueRatio)
      throw new DomainError('VALIDATION_FAILED', 'Chọn giá trị VNĐ hoặc %, không cả hai')
  }

  async createSurcharge(a: AuthContext, b: SurchargeTypeInput): Promise<SurchargeTypeDto> {
    this.check(b)
    await this.scope(a, 'sales.surcharge.create', b.branchIds)
    const id = newId()
    await withTx(this.pool, async (tx) => {
      const code =
        b.code?.trim() ||
        `THK${String(((await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM surcharge_types`)).rows[0]!.n ?? 0) + 1).padStart(3, '0')}`
      const dup = await tx.query(`SELECT 1 FROM surcharge_types WHERE code = $1`, [code])
      if (dup.rowCount) throw new DomainError('DUPLICATE_VALUE', `Mã ${code} đã tồn tại`)
      await tx.query(
        `INSERT INTO surcharge_types(id, created_by, updated_by, code, name, value, value_ratio, auto_apply, refundable, branch_scope, status, txid)
         VALUES ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10, pg_current_xact_id())`,
        [
          id,
          a.userId,
          code,
          b.name.trim(),
          b.value || null,
          b.valueRatio || null,
          b.autoApply ?? false,
          b.refundable ?? false,
          b.branchIds?.length ? b.branchIds : null,
          b.status ?? 'ACTIVE',
        ],
      )
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'CREATE',
        entityType: 'surcharge_types',
        entityId: id,
        after: b,
      })
    })
    return (await this.surchargeTypes()).find((x) => x.id === id)!
  }

  async updateSurcharge(a: AuthContext, id: string, b: SurchargeTypeInput): Promise<SurchargeTypeDto> {
    this.check(b)
    const old = await this.pool.query<{ branch_scope: string[] | null }>(
      `SELECT branch_scope FROM surcharge_types WHERE id = $1`,
      [id],
    )
    if (!old.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy loại thu khác')
    await this.scope(a, 'sales.surcharge.update', old.rows[0].branch_scope, b.branchIds)
    await withTx(this.pool, async (tx) => {
      const r = await tx.query(
        `UPDATE surcharge_types SET name = $2, value = $3, value_ratio = $4, auto_apply = $5, refundable = $6, branch_scope = $7,
           status = $8, updated_by = $9, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.value || null,
          b.valueRatio || null,
          b.autoApply ?? false,
          b.refundable ?? false,
          b.branchIds?.length ? b.branchIds : null,
          b.status ?? 'ACTIVE',
          a.userId,
        ],
      )
      if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy loại thu khác')
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'surcharge_types',
        entityId: id,
        after: b,
      })
    })
    return (await this.surchargeTypes()).find((x) => x.id === id)!
  }

  async saleChannels(): Promise<SaleChannelDto[]> {
    const r = await this.pool.query(
      `SELECT id, name, is_default FROM sale_channels ORDER BY is_default DESC, name`,
    )
    return r.rows.map((x) => ({
      id: x.id as string,
      name: x.name as string,
      isDefault: x.is_default as boolean,
    }))
  }

  async createChannel(a: AuthContext, name: string): Promise<SaleChannelDto> {
    if (!name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên kênh bán')
    const id = newId()
    await withTx(this.pool, async (tx) => {
      const dup = await tx.query(`SELECT 1 FROM sale_channels WHERE lower(name) = lower($1)`, [name.trim()])
      if (dup.rowCount) throw new DomainError('VALIDATION_FAILED', `Kênh ${name} đã có`)
      await tx.query(
        `INSERT INTO sale_channels(id, created_by, updated_by, name, is_default, txid) VALUES ($1,$2,$2,$3,false, pg_current_xact_id())`,
        [id, a.userId, name.trim()],
      )
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'CREATE',
        entityType: 'sale_channels',
        entityId: id,
        after: { name },
      })
    })
    return { id, name: name.trim(), isDefault: false }
  }
}
