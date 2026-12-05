/**
 * Bảng hoa hồng (NV1 — CR-038, học theo KiotViet "Nhân viên → Thiết lập hoa hồng"): mỗi bảng gồm các dòng theo hàng hóa
 * hoặc nhóm hàng, mức % doanh thu hoặc số tiền / 1 đơn vị bán. Nhân viên gắn 1 bảng trong thiết lập lương.
 * Tìm mức cho 1 hàng: dòng theo hàng trước, không có thì theo nhóm hàng gần nhất (nhóm của hàng → nhóm cha…).
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, PermissionService, newId } from '../platform'
import { type Db, moneyStr } from './common'

export interface CommissionItemInput {
  productId?: string | null
  categoryId?: string | null
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}
export interface CommissionTableInput {
  name: string
  status?: 'ACTIVE' | 'INACTIVE'
  branchIds?: string[] | null
  note?: string | null
  items: CommissionItemInput[]
}
export interface CommissionItemDto {
  id: string
  productId: string | null
  productCode: string | null
  productName: string | null
  categoryId: string | null
  categoryName: string | null
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}
export interface CommissionTableDto {
  id: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  branchIds: string[] | null
  note: string | null
  itemCount: number
  employeeCount: number
  items?: CommissionItemDto[]
}
export type CommissionRule = { kind: 'PERCENT' | 'AMOUNT'; value: string }

@Injectable()
export class CommissionService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
  ) {}

  /** CR-048: bảng áp cho chi nhánh nào thì chỉ người có quyền ở mọi chi nhánh đó sửa được (toàn chuỗi → mọi chi nhánh). */
  private scope(
    a: AuthContext,
    key: 'hr.commission.create' | 'hr.commission.update' | 'hr.commission.delete',
    ...scopes: (readonly string[] | null | undefined)[]
  ) {
    return this.perms.assertBranchScope(this.pool, a, key, ...scopes.map((s) => (s?.length ? s : null)))
  }

  /** Xem 1 bảng: chỉ bảng áp cho chi nhánh đang làm (như danh sách). */
  async getAt(a: AuthContext, id: string): Promise<CommissionTableDto> {
    const t = await this.get(id)
    if (!a.isOwner && t.branchIds && !t.branchIds.includes(a.branchId!))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bảng hoa hồng không áp dụng cho chi nhánh này')
    return t
  }

  async list(branchId: string): Promise<CommissionTableDto[]> {
    const r = await this.pool.query(
      `SELECT t.*, (SELECT count(*)::int FROM commission_table_items i WHERE i.table_id = t.id) AS item_count,
              (SELECT count(*)::int FROM employees e WHERE e.commission_table_id = t.id AND e.deleted_at IS NULL) AS employee_count
         FROM commission_tables t WHERE t.branch_ids IS NULL OR $1 = ANY(t.branch_ids)
        ORDER BY t.status, t.name`,
      [branchId],
    )
    return r.rows.map((x) => ({
      id: x.id,
      name: x.name,
      status: x.status,
      branchIds: x.branch_ids ?? null,
      note: x.note ?? null,
      itemCount: x.item_count,
      employeeCount: x.employee_count,
    }))
  }

  async get(id: string): Promise<CommissionTableDto> {
    const r = await this.pool.query(
      `SELECT t.*, (SELECT count(*)::int FROM employees e WHERE e.commission_table_id = t.id AND e.deleted_at IS NULL) AS employee_count
         FROM commission_tables t WHERE t.id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng hoa hồng')
    const items = await this.pool.query(
      `SELECT i.id, i.product_id, p.code AS product_code, p.name AS product_name, i.category_id, c.name AS category_name,
              i.kind, COALESCE(i.commission_ratio, i.amount)::text AS value
         FROM commission_table_items i
         LEFT JOIN products p ON p.id = i.product_id
         LEFT JOIN categories c ON c.id = i.category_id
        WHERE i.table_id = $1 ORDER BY c.name NULLS LAST, p.code`,
      [id],
    )
    return {
      id: x.id,
      name: x.name,
      status: x.status,
      branchIds: x.branch_ids ?? null,
      note: x.note ?? null,
      itemCount: items.rowCount ?? 0,
      employeeCount: x.employee_count,
      items: items.rows.map((i) => ({
        id: i.id,
        productId: i.product_id ?? null,
        productCode: i.product_code ?? null,
        productName: i.product_name ?? null,
        categoryId: i.category_id ?? null,
        categoryName: i.category_name ?? null,
        kind: i.kind,
        value: toD(i.value).toString(),
      })),
    }
  }

  private normalize(b: CommissionTableInput) {
    if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên bảng hoa hồng')
    if ((b.items ?? []).length > 5000) throw new DomainError('VALIDATION_FAILED', 'Tối đa 5.000 dòng')
    const seen = new Set<string>()
    return (b.items ?? []).map((i) => {
      if (!!i.productId === !!i.categoryId)
        throw new DomainError('VALIDATION_FAILED', 'Mỗi dòng hoa hồng chọn 1 hàng hóa HOẶC 1 nhóm hàng')
      const key = i.productId ? `p:${i.productId}` : `c:${i.categoryId}`
      if (seen.has(key)) throw new DomainError('VALIDATION_FAILED', 'Một hàng / nhóm hàng chỉ có 1 dòng')
      seen.add(key)
      if (i.kind !== 'PERCENT' && i.kind !== 'AMOUNT')
        throw new DomainError('VALIDATION_FAILED', 'Loại hoa hồng không hợp lệ')
      return {
        productId: i.productId ?? null,
        categoryId: i.categoryId ?? null,
        kind: i.kind,
        value:
          i.kind === 'PERCENT'
            ? moneyStr(i.value, '% hoa hồng', { integer: false, max: '100' })
            : moneyStr(i.value, 'Tiền hoa hồng'),
      }
    })
  }

  private async save(a: AuthContext, b: CommissionTableInput, id: string | null): Promise<string> {
    const items = this.normalize(b)
    const tid = id ?? newId()
    if (id) await this.scope(a, 'hr.commission.update', (await this.get(id)).branchIds, b.branchIds)
    else await this.scope(a, 'hr.commission.create', b.branchIds)
    await withTx(this.pool, async (tx) => {
      const pids = items.flatMap((i) => (i.productId ? [i.productId] : []))
      const cids = items.flatMap((i) => (i.categoryId ? [i.categoryId] : []))
      if (pids.length) {
        const r = await tx.query(
          `SELECT id FROM products WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
          [pids],
        )
        if (r.rowCount !== pids.length)
          throw new DomainError('VALIDATION_FAILED', 'Có hàng không tồn tại / đã xóa')
      }
      if (cids.length) {
        const r = await tx.query(`SELECT id FROM categories WHERE id = ANY($1::uuid[])`, [cids])
        if (r.rowCount !== cids.length)
          throw new DomainError('VALIDATION_FAILED', 'Có nhóm hàng không tồn tại')
      }
      const branchIds = b.branchIds?.length ? b.branchIds : null
      if (id) {
        const r = await tx.query(
          `UPDATE commission_tables SET name = $2, status = $3, branch_ids = $4, note = $5, updated_at = now() WHERE id = $1`,
          [id, b.name.trim(), b.status ?? 'ACTIVE', branchIds, b.note?.trim() || null],
        )
        if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Không tìm thấy bảng hoa hồng')
        await tx.query(`DELETE FROM commission_table_items WHERE table_id = $1`, [id])
      } else
        await tx.query(
          `INSERT INTO commission_tables(id, name, status, branch_ids, note) VALUES ($1,$2,$3,$4,$5)`,
          [tid, b.name.trim(), b.status ?? 'ACTIVE', branchIds, b.note?.trim() || null],
        )
      if (items.length)
        await tx.query(
          `INSERT INTO commission_table_items(id, table_id, product_id, category_id, kind, commission_ratio, amount)
           SELECT gen_random_uuid(), $1, x.p, x.c, x.k, CASE WHEN x.k = 'PERCENT' THEN x.v END, CASE WHEN x.k = 'AMOUNT' THEN x.v END
             FROM unnest($2::uuid[], $3::uuid[], $4::text[], $5::numeric[]) AS x(p, c, k, v)`,
          [
            tid,
            items.map((i) => i.productId),
            items.map((i) => i.categoryId),
            items.map((i) => i.kind),
            items.map((i) => i.value),
          ],
        )
      await this.audit.write(tx, a, {
        module: 'hr',
        action: id ? 'UPDATE' : 'CREATE',
        entityType: 'commission_table',
        entityId: tid,
        entityCode: b.name.trim(),
        after: { ...b, items },
      })
    })
    return tid
  }

  async create(a: AuthContext, b: CommissionTableInput) {
    return this.get(await this.save(a, b, null))
  }

  async update(a: AuthContext, id: string, b: CommissionTableInput) {
    return this.get(await this.save(a, b, id))
  }

  async remove(a: AuthContext, id: string) {
    const t = await this.get(id)
    await this.scope(a, 'hr.commission.delete', t.branchIds)
    if (t.employeeCount > 0)
      throw new DomainError(
        'ENTITY_IN_USE',
        `Bảng đang gắn cho ${t.employeeCount} nhân viên — gỡ khỏi nhân viên trước`,
      )
    await withTx(this.pool, async (tx) => {
      await tx.query(`DELETE FROM commission_tables WHERE id = $1`, [id])
      await this.audit.write(tx, a, {
        module: 'hr',
        action: 'DELETE',
        entityType: 'commission_table',
        entityId: id,
        entityCode: t.name,
        before: t,
      })
    })
  }

  /**
   * Mức hoa hồng cho từng hàng (theo bảng): hàng → nhóm hàng gần nhất. Bảng ngừng áp dụng → không có hoa hồng.
   * Trả Map productId → mức (thiếu = không có hoa hồng).
   */
  async rulesFor(
    db: Db,
    tableId: string,
    productIds: readonly string[],
  ): Promise<Map<string, CommissionRule>> {
    const out = new Map<string, CommissionRule>()
    if (!productIds.length) return out
    const r = await db.query<{ product_id: string; kind: 'PERCENT' | 'AMOUNT'; value: string }>(
      `WITH RECURSIVE chain AS (
         SELECT p.id AS product_id, p.category_id AS cat, 0 AS depth FROM products p WHERE p.id = ANY($2::uuid[])
         UNION ALL
         SELECT ch.product_id, c.parent_id, ch.depth + 1 FROM chain ch JOIN categories c ON c.id = ch.cat
          WHERE c.parent_id IS NOT NULL AND ch.depth < 20
       ), cand AS (
         SELECT i.product_id, i.kind, COALESCE(i.commission_ratio, i.amount) AS value, -1 AS depth FROM commission_table_items i
          WHERE i.table_id = $1 AND i.product_id = ANY($2::uuid[])
         UNION ALL
         SELECT ch.product_id, i.kind, COALESCE(i.commission_ratio, i.amount) AS value, ch.depth FROM chain ch
           JOIN commission_table_items i ON i.table_id = $1 AND i.category_id = ch.cat
       )
       SELECT DISTINCT ON (cand.product_id) cand.product_id, cand.kind, cand.value::text AS value
         FROM cand JOIN commission_tables t ON t.id = $1 AND t.status = 'ACTIVE'
        ORDER BY cand.product_id, cand.depth`,
      [tableId, productIds],
    )
    for (const x of r.rows) out.set(x.product_id, { kind: x.kind, value: x.value })
    return out
  }
}
