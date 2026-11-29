/** Chi phí nhập hàng (05 C4c): trả NCC / trả bên khác, VNĐ hoặc %, tự thêm vào phiếu nhập, phạm vi chi nhánh. */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, newId } from '../platform'

export interface CostTypeDto {
  id: string
  code: string
  name: string
  kind: 'SUPPLIER' | 'OTHER'
  value: string | null
  valueRatio: string | null
  autoApply: boolean
  refundable: boolean
  status: 'ACTIVE' | 'INACTIVE'
  sortOrder: number
  /** Trống = áp mọi chi nhánh. */
  branchIds: string[]
}
export interface CostTypeInput {
  code?: string | null
  name: string
  kind: 'SUPPLIER' | 'OTHER'
  value?: string | null
  valueRatio?: string | null
  autoApply?: boolean
  refundable?: boolean
  sortOrder?: number
  branchIds?: string[]
  status?: 'ACTIVE' | 'INACTIVE'
}

const SELECT = `SELECT c.*, c.value::text AS v, c.value_ratio::text AS vr,
  COALESCE((SELECT json_agg(b.branch_id) FROM purchase_cost_type_branches b WHERE b.cost_type_id = c.id), '[]'::json) AS branch_ids
  FROM purchase_cost_types c`
const toDto = (x: Record<string, unknown>): CostTypeDto => ({
  id: x.id as string,
  code: x.code as string,
  name: x.name as string,
  kind: x.kind as CostTypeDto['kind'],
  value: x.v === null ? null : toD(x.v as string).toString(),
  valueRatio: x.vr === null ? null : toD(x.vr as string).toString(),
  autoApply: x.auto_apply as boolean,
  refundable: x.refundable as boolean,
  status: x.status as CostTypeDto['status'],
  sortOrder: x.sort_order as number,
  branchIds: x.branch_ids as string[],
})

@Injectable()
export class CostTypesService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
  ) {}

  /** branchId: chỉ loại áp được ở chi nhánh này (không giới hạn chi nhánh hoặc có trong danh sách). */
  async list(o: { branchId?: string; activeOnly?: boolean } = {}): Promise<CostTypeDto[]> {
    const r = await this.pool.query(`${SELECT} ORDER BY c.sort_order, c.name`)
    return r.rows
      .map(toDto)
      .filter(
        (c) =>
          (!o.activeOnly || c.status === 'ACTIVE') &&
          (!o.branchId || !c.branchIds.length || c.branchIds.includes(o.branchId)),
      )
  }

  async get(id: string): Promise<CostTypeDto> {
    const r = await this.pool.query(`${SELECT} WHERE c.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi phí nhập')
    return toDto(r.rows[0])
  }

  private check(b: CostTypeInput) {
    if ((b.value == null || b.value === '') === (b.valueRatio == null || b.valueRatio === ''))
      throw new DomainError('VALIDATION_FAILED', 'Nhập giá trị VNĐ hoặc % (chỉ 1 trong 2)')
    if (b.valueRatio != null && b.valueRatio !== '' && toD(b.valueRatio).gt(100))
      throw new DomainError('VALIDATION_FAILED', 'Tỷ lệ không quá 100%')
  }

  async create(a: AuthContext, b: CostTypeInput): Promise<string> {
    this.check(b)
    return withTx(this.pool, async (tx) => {
      const id = newId()
      const next = await tx.query<{ n: string }>(
        `SELECT (COALESCE(MAX(substring(code from '^CPN(\\d+)$')::int), 0) + 1)::text AS n FROM purchase_cost_types`,
      )
      const code = b.code?.trim() || `CPN${next.rows[0]!.n.padStart(3, '0')}`
      await tx.query(
        `INSERT INTO purchase_cost_types(id, code, name, kind, value, value_ratio, auto_apply, refundable, sort_order, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
        [
          id,
          code,
          b.name.trim(),
          b.kind,
          b.value || null,
          b.valueRatio || null,
          b.autoApply ?? false,
          b.refundable ?? false,
          b.sortOrder ?? 0,
          a.userId,
        ],
      )
      for (const br of b.branchIds ?? [])
        await tx.query(`INSERT INTO purchase_cost_type_branches(cost_type_id, branch_id) VALUES ($1,$2)`, [
          id,
          br,
        ])
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'CREATE',
        entityType: 'purchase_cost_type',
        entityId: id,
        entityCode: code,
        after: b,
      })
      return id
    })
  }

  async update(a: AuthContext, id: string, b: CostTypeInput): Promise<void> {
    this.check(b)
    const before = await this.get(id)
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE purchase_cost_types SET name = $2, kind = $3, value = $4, value_ratio = $5, auto_apply = $6, refundable = $7,
           sort_order = $8, status = $9, updated_by = $10, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.kind,
          b.value || null,
          b.valueRatio || null,
          b.autoApply ?? before.autoApply,
          b.refundable ?? before.refundable,
          b.sortOrder ?? before.sortOrder,
          b.status ?? before.status,
          a.userId,
        ],
      )
      if (b.branchIds) {
        await tx.query(`DELETE FROM purchase_cost_type_branches WHERE cost_type_id = $1`, [id])
        for (const br of b.branchIds)
          await tx.query(`INSERT INTO purchase_cost_type_branches(cost_type_id, branch_id) VALUES ($1,$2)`, [
            id,
            br,
          ])
      }
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'UPDATE',
        entityType: 'purchase_cost_type',
        entityId: id,
        entityCode: before.code,
        before,
        after: b,
      })
    })
  }

  /** Chỉ xóa khi chưa dùng trên phiếu nhập nào (05 C4c). */
  async remove(a: AuthContext, id: string): Promise<void> {
    const before = await this.get(id)
    const used = await this.pool.query(
      `SELECT 1 FROM purchase_receipt_costs WHERE cost_type_id = $1 LIMIT 1`,
      [id],
    )
    if (used.rowCount)
      throw new DomainError('ENTITY_IN_USE', 'Chi phí đã dùng trên phiếu nhập — chỉ ngừng được')
    await withTx(this.pool, async (tx) => {
      await tx.query(`DELETE FROM purchase_cost_type_branches WHERE cost_type_id = $1`, [id])
      await tx.query(`DELETE FROM purchase_cost_types WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'DELETE',
        entityType: 'purchase_cost_type',
        entityId: id,
        entityCode: before.code,
        before,
      })
    })
  }
}
