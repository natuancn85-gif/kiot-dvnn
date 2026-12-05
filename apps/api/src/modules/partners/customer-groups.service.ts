/**
 * Nhóm khách hàng (06): dùng chung toàn chuỗi (giới hạn chi nhánh tùy chọn), giảm giá mặc định, điều kiện tự xếp nhóm.
 * Thêm tay → luôn ở trong nhóm; gỡ tay → không tự thêm lại. Cập nhật nhóm: hằng đêm + khi khách vừa mua (customer.purchase_recorded).
 */
import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { type CustomerStatsView, PartnerQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, EventBus, PermissionService, newId } from '../platform'

export const CONDITION_FIELDS = [
  'invoiceCount',
  'totalNet',
  'totalInvoiced',
  'debt',
  'points',
  'totalPoints',
  'age',
  'birthMonth',
  'gender',
  'area',
  'type',
] as const
export type ConditionField = (typeof CONDITION_FIELDS)[number]
export const CONDITION_OPS = ['>=', '<=', '>', '<', '=', '!='] as const
export interface GroupCondition {
  field: ConditionField
  op: (typeof CONDITION_OPS)[number]
  value: string
}
export interface GroupInput {
  name: string
  discount?: string | null
  discountRatio?: string | null
  ownerUserId?: string | null
  autoUpdate?: boolean
  conditions?: GroupCondition[] | null
  branchScope?: string[] | null
  note?: string | null
  /** Thêm ngay khách hiện có đủ điều kiện. */
  applyNow?: boolean
}
export interface GroupDto {
  id: string
  name: string
  discount: string | null
  discountRatio: string | null
  ownerUserId: string | null
  autoUpdate: boolean
  conditions: GroupCondition[]
  branchScope: string[] | null
  note: string | null
  memberCount: number
}

const NUMERIC = new Set<ConditionField>([
  'invoiceCount',
  'totalNet',
  'totalInvoiced',
  'debt',
  'points',
  'totalPoints',
  'age',
  'birthMonth',
])

interface CustomerRow {
  id: string
  branch_id: string
  birth_date: Date | null
  gender: string | null
  area: string | null
  type: string
}

/** Khách có khớp mọi điều kiện không (hàm thuần — test đơn vị). */
export function matches(
  c: CustomerRow,
  st: CustomerStatsView,
  conds: GroupCondition[],
  today = new Date(),
): boolean {
  if (!conds.length) return false
  return conds.every((k) => {
    let v: string | null
    switch (k.field) {
      case 'invoiceCount':
        v = String(st.invoiceCount)
        break
      case 'totalNet':
      case 'totalInvoiced':
      case 'debt':
      case 'points':
      case 'totalPoints':
        v = st[k.field].toString()
        break
      case 'age':
        if (!c.birth_date) return false
        v = String(
          today.getFullYear() -
            c.birth_date.getFullYear() -
            (today.getMonth() < c.birth_date.getMonth() ||
            (today.getMonth() === c.birth_date.getMonth() && today.getDate() < c.birth_date.getDate())
              ? 1
              : 0),
        )
        break
      case 'birthMonth':
        if (!c.birth_date) return false
        v = String(c.birth_date.getMonth() + 1)
        break
      case 'gender':
        v = c.gender
        break
      case 'area':
        v = c.area
        break
      case 'type':
        v = c.type
        break
    }
    if (v === null) return false
    if (NUMERIC.has(k.field)) {
      const a = toD(v)
      const b = toD(k.value)
      return k.op === '>='
        ? a.gte(b)
        : k.op === '<='
          ? a.lte(b)
          : k.op === '>'
            ? a.gt(b)
            : k.op === '<'
              ? a.lt(b)
              : k.op === '='
                ? a.eq(b)
                : !a.eq(b)
    }
    const eq = v.trim().toLowerCase() === k.value.trim().toLowerCase()
    return k.op === '!=' ? !eq : k.op === '=' ? eq : false
  })
}

function validate(b: GroupInput) {
  if (!b.name?.trim()) throw new DomainError('VALIDATION_FAILED', 'Nhập tên nhóm')
  if (b.discount && b.discountRatio)
    throw new DomainError('VALIDATION_FAILED', 'Giảm giá nhóm: chọn VNĐ hoặc %')
  if (b.discountRatio && toD(b.discountRatio).gt(100))
    throw new DomainError('VALIDATION_FAILED', 'Giảm giá không quá 100%')
  for (const [i, k] of (b.conditions ?? []).entries()) {
    if (!CONDITION_FIELDS.includes(k.field) || !CONDITION_OPS.includes(k.op))
      throw new DomainError('VALIDATION_FAILED', `Điều kiện ${i + 1} không hợp lệ`)
    if (k.value === undefined || k.value === null || String(k.value).trim() === '')
      throw new DomainError('VALIDATION_FAILED', `Điều kiện ${i + 1} chưa nhập giá trị`)
    if (NUMERIC.has(k.field) && !/^-?\d+(\.\d+)?$/.test(String(k.value).trim()))
      throw new DomainError('VALIDATION_FAILED', `Điều kiện ${i + 1}: giá trị phải là số`)
  }
  if (b.autoUpdate && !(b.conditions ?? []).length)
    throw new DomainError('VALIDATION_FAILED', 'Tự cập nhật cần ít nhất 1 điều kiện')
}

@Injectable()
export class CustomerGroupsService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('CustomerGroups')
  private timer: NodeJS.Timeout | null = null

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly events: EventBus,
    private readonly perms: PermissionService,
  ) {}

  /** CR-049: nhóm khách (có chiết khấu) áp cho chi nhánh nào thì cần quyền ở mọi chi nhánh đó; không giới hạn = toàn chuỗi. */
  private scope(a: AuthContext, key: string, ...scopes: (readonly string[] | null | undefined)[]) {
    return this.perms.assertBranchScope(this.pool, a, key, ...scopes.map((s) => (s?.length ? s : null)))
  }

  /** Nhóm phải áp cho chi nhánh đang làm (xem thành viên / thêm bớt tay / tính lại). */
  async getAt(a: AuthContext, id: string): Promise<GroupDto> {
    const g = await this.get(id)
    if (!a.isOwner && g.branchScope && !g.branchScope.includes(a.branchId!))
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Nhóm khách không áp dụng cho chi nhánh này')
    return g
  }

  onModuleInit(): void {
    this.events.on('customer.purchase_recorded', 'partners.customer-groups', async (e) => {
      const id = e.payload.customerId
      if (typeof id === 'string') await this.recomputeCustomer(id)
    })
    // Hằng đêm (máy chạy worker): mỗi giờ kiểm, chạy 1 lần khi sang ngày mới lúc 1–2 giờ sáng giờ VN.
    if (process.env.OUTBOX_WORKER === '1') {
      let lastDay = ''
      this.timer = setInterval(() => {
        const vn = new Date(Date.now() + 7 * 3_600_000)
        const day = vn.toISOString().slice(0, 10)
        if (vn.getUTCHours() === 1 && day !== lastDay) {
          lastDay = day
          void this.recomputeAll().catch((err) => this.log.error(`Cập nhật nhóm khách lỗi: ${String(err)}`))
        }
      }, 3_600_000)
    }
  }
  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer)
  }

  private toDto(x: Record<string, unknown>): GroupDto {
    return {
      id: x.id as string,
      name: x.name as string,
      discount: x.discount === null ? null : toD(x.discount as string).toString(),
      discountRatio: x.discount_ratio === null ? null : toD(x.discount_ratio as string).toString(),
      ownerUserId: (x.owner_user_id as string) ?? null,
      autoUpdate: x.auto_update as boolean,
      conditions: (x.conditions as GroupCondition[]) ?? [],
      branchScope: (x.branch_scope as string[]) ?? null,
      note: (x.note as string) ?? null,
      memberCount: Number.parseInt(String(x.member_count ?? '0'), 10),
    }
  }

  async list(branchId?: string): Promise<GroupDto[]> {
    const r = await this.pool.query(
      `SELECT g.*, (SELECT count(*) FROM customer_group_members m JOIN customers c ON c.id = m.customer_id
                    WHERE m.group_id = g.id AND NOT m.removed AND c.deleted_at IS NULL
                      AND ($1::uuid IS NULL OR c.branch_id = $1))::text AS member_count
       FROM customer_groups g WHERE g.deleted_at IS NULL
         AND ($1::uuid IS NULL OR g.branch_scope IS NULL OR $1 = ANY(g.branch_scope))
       ORDER BY lower(g.name)`,
      [branchId ?? null],
    )
    return r.rows.map((x) => this.toDto(x))
  }

  async get(id: string): Promise<GroupDto> {
    const r = await this.pool.query(
      `SELECT g.*, (SELECT count(*) FROM customer_group_members m WHERE m.group_id = g.id AND NOT m.removed)::text AS member_count
       FROM customer_groups g WHERE g.id = $1 AND g.deleted_at IS NULL`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy nhóm khách')
    return this.toDto(r.rows[0])
  }

  async create(a: AuthContext, b: GroupInput): Promise<string> {
    validate(b)
    await this.scope(a, 'partners.customer_group.create', b.branchScope)
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO customer_groups(id, name, discount, discount_ratio, owner_user_id, auto_update, conditions, branch_scope, note,
           created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
        [
          id,
          b.name.trim(),
          b.discount || null,
          b.discountRatio || null,
          b.ownerUserId ?? null,
          b.autoUpdate ?? false,
          JSON.stringify(b.conditions ?? []),
          b.branchScope?.length ? b.branchScope : null,
          b.note ?? null,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'CREATE',
        entityType: 'customer_group',
        entityId: id,
        entityCode: b.name,
        after: b,
      })
    })
    if (b.applyNow || b.autoUpdate) await this.recomputeGroup(id)
    return id
  }

  async update(a: AuthContext, id: string, b: GroupInput): Promise<void> {
    validate(b)
    const before = await this.get(id)
    await this.scope(a, 'partners.customer_group.update', before.branchScope, b.branchScope)
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE customer_groups SET name = $2, discount = $3, discount_ratio = $4, owner_user_id = $5, auto_update = $6,
           conditions = $7, branch_scope = $8, note = $9, updated_by = $10, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.discount || null,
          b.discountRatio || null,
          b.ownerUserId ?? null,
          b.autoUpdate ?? false,
          JSON.stringify(b.conditions ?? []),
          b.branchScope?.length ? b.branchScope : null,
          b.note ?? null,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'UPDATE',
        entityType: 'customer_group',
        entityId: id,
        entityCode: b.name,
        before,
        after: b,
      })
    })
    if (b.applyNow || b.autoUpdate) await this.recomputeGroup(id)
  }

  async remove(a: AuthContext, id: string): Promise<void> {
    const g = await this.get(id)
    await this.scope(a, 'partners.customer_group.delete', g.branchScope)
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `UPDATE customer_groups SET deleted_at = now(), name = name || ' {DEL ' || left(id::text, 8) || '}', updated_by = $2 WHERE id = $1`,
        [id, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'DELETE',
        entityType: 'customer_group',
        entityId: id,
        entityCode: g.name,
      })
    })
  }

  /** Thành viên (removed = đã gỡ tay — khôi phục được). */
  async members(id: string, o: { branchId?: string; removed?: boolean } = {}) {
    const r = await this.pool.query(
      `SELECT c.id, c.code, c.name, c.phone, c.branch_id, m.source, m.removed FROM customer_group_members m
       JOIN customers c ON c.id = m.customer_id
       WHERE m.group_id = $1 AND m.removed = $2 AND c.deleted_at IS NULL AND ($3::uuid IS NULL OR c.branch_id = $3)
       ORDER BY c.code LIMIT 1000`,
      [id, o.removed ?? false, o.branchId ?? null],
    )
    return r.rows.map((x) => ({
      customerId: x.id as string,
      code: x.code as string,
      name: x.name as string,
      phone: (x.phone as string) ?? null,
      branchId: x.branch_id as string,
      source: x.source as 'AUTO' | 'MANUAL',
      removed: x.removed as boolean,
    }))
  }

  /** Thêm / gỡ tay (gỡ tay → removed, không tự thêm lại; thêm tay lại = khôi phục). */
  async setMembers(a: AuthContext, id: string, add: string[], remove: string[]): Promise<void> {
    await this.getAt(a, id)
    // CR-049: chỉ thêm / gỡ khách của chi nhánh đang làm (khách riêng từng chi nhánh — QĐ-09).
    const ids = [...new Set([...add, ...remove])]
    if (!a.isOwner && ids.length) {
      const own = await this.pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM customers WHERE id = ANY($1::uuid[]) AND branch_id = $2 AND deleted_at IS NULL`,
        [ids, a.branchId],
      )
      if (own.rows[0]!.n !== ids.length)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Có khách hàng thuộc chi nhánh khác')
    }
    await withTx(this.pool, async (tx) => {
      for (const c of add)
        await tx.query(
          `INSERT INTO customer_group_members(group_id, customer_id, source) VALUES ($1,$2,'MANUAL')
           ON CONFLICT (group_id, customer_id) DO UPDATE SET source = 'MANUAL', removed = false`,
          [id, c],
        )
      for (const c of remove)
        await tx.query(
          `INSERT INTO customer_group_members(group_id, customer_id, source, removed) VALUES ($1,$2,'MANUAL', true)
           ON CONFLICT (group_id, customer_id) DO UPDATE SET source = 'MANUAL', removed = true`,
          [id, c],
        )
      await this.audit.write(tx, a, {
        module: 'partners',
        action: 'UPDATE',
        entityType: 'customer_group_members',
        entityId: id,
        after: { add, remove },
      })
    })
  }

  /** Xem trước số khách khớp điều kiện (trước khi lưu nhóm). */
  async previewCount(conditions: GroupCondition[], branchScope?: string[] | null): Promise<number> {
    validate({ name: 'x', conditions })
    let n = 0
    await this.scan(branchScope ?? null, async (rows, st) => {
      for (const c of rows) if (matches(c, st.get(c.id)!, conditions)) n++
    })
    return n
  }

  private async scan(
    branchScope: string[] | null,
    fn: (rows: CustomerRow[], st: Map<string, CustomerStatsView>) => Promise<void>,
    onlyCustomer?: string,
  ) {
    let after = '00000000-0000-0000-0000-000000000000'
    for (;;) {
      const r = await this.pool.query<CustomerRow>(
        `SELECT id, branch_id, birth_date, gender, area, type FROM customers
         WHERE deleted_at IS NULL AND merged_into_id IS NULL AND id > $1
           AND ($2::uuid[] IS NULL OR branch_id = ANY($2)) AND ($3::uuid IS NULL OR id = $3)
         ORDER BY id LIMIT 1000`,
        [after, branchScope, onlyCustomer ?? null],
      )
      if (!r.rows.length) return
      const st = await PartnerQuery.customerStats(
        this.pool,
        r.rows.map((x) => x.id),
      )
      await fn(r.rows, st)
      after = r.rows[r.rows.length - 1]!.id
      if (r.rows.length < 1000) return
    }
  }

  /** Áp điều kiện của 1 nhóm cho mọi khách: thêm khách mới đủ điều kiện (AUTO), gỡ khách AUTO không còn đủ. Không đụng dòng MANUAL. */
  async recomputeGroup(id: string, onlyCustomer?: string): Promise<{ added: number; removed: number }> {
    const g = await this.get(id)
    let added = 0
    let removed = 0
    if (!g.conditions.length) return { added, removed }
    await this.scan(
      g.branchScope,
      async (rows, st) => {
        await withTx(this.pool, async (tx: DbClient) => {
          const cur = await tx.query<{ customer_id: string; source: string; removed: boolean }>(
            `SELECT customer_id, source, removed FROM customer_group_members WHERE group_id = $1 AND customer_id = ANY($2::uuid[])`,
            [id, rows.map((x) => x.id)],
          )
          const m = new Map(cur.rows.map((x) => [x.customer_id, x]))
          for (const c of rows) {
            const ok = matches(c, st.get(c.id)!, g.conditions)
            const e = m.get(c.id)
            if (ok && !e) {
              await tx.query(
                `INSERT INTO customer_group_members(group_id, customer_id, source) VALUES ($1,$2,'AUTO') ON CONFLICT DO NOTHING`,
                [id, c.id],
              )
              added++
            } else if (!ok && e && e.source === 'AUTO' && !e.removed && g.autoUpdate) {
              await tx.query(
                `DELETE FROM customer_group_members WHERE group_id = $1 AND customer_id = $2 AND source = 'AUTO'`,
                [id, c.id],
              )
              removed++
            }
          }
        })
      },
      onlyCustomer,
    )
    return { added, removed }
  }

  /** Khách vừa giao dịch: áp mọi nhóm tự cập nhật cho riêng khách đó. */
  async recomputeCustomer(customerId: string): Promise<void> {
    const r = await this.pool.query<{ id: string }>(
      `SELECT id FROM customer_groups WHERE deleted_at IS NULL AND auto_update`,
    )
    for (const g of r.rows) await this.recomputeGroup(g.id, customerId)
  }

  /** Job hằng đêm. */
  async recomputeAll(): Promise<void> {
    const r = await this.pool.query<{ id: string }>(
      `SELECT id FROM customer_groups WHERE deleted_at IS NULL AND auto_update ORDER BY id`,
    )
    for (const g of r.rows) {
      const x = await this.recomputeGroup(g.id)
      this.log.log(`Nhóm ${g.id}: +${x.added} / −${x.removed}`)
    }
  }
}
