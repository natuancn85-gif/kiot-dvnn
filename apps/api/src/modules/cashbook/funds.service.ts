/**
 * Quỹ tiền (07): tiền mặt theo chi nhánh (tự tạo khi tạo chi nhánh), tài khoản ngân hàng / ví dùng cho nhiều chi nhánh.
 * Loại thu / chi. FundResolver cho bộ ghi sổ (hợp đồng mục 4.4).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import type { FundResolver, Queryable, Tx } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, BranchHooks, PermissionService, newId } from '../platform'

export type FundType = 'CASH' | 'BANK' | 'WALLET'
export interface FundDto {
  id: string
  type: FundType
  branchId: string | null
  name: string
  bankName: string | null
  accountNumber: string | null
  accountName: string | null
  status: 'ACTIVE' | 'INACTIVE'
  branchIds: string[]
  /** CR-041: phạm vi "Toàn hệ thống" — mọi chi nhánh, kể cả chi nhánh tạo sau. */
  allBranches: boolean
  /** CR-041: chỉ người trong `userIds` (và chủ cửa hàng) thấy / dùng tài khoản. */
  restrictUsers: boolean
  userIds: string[]
  note: string | null
}
export interface FundInput {
  type: 'BANK' | 'WALLET'
  name: string
  bankName?: string | null
  accountNumber?: string | null
  accountName?: string | null
  branchIds: string[]
  status?: 'ACTIVE' | 'INACTIVE'
  allBranches?: boolean
  restrictUsers?: boolean
  userIds?: string[]
  note?: string | null
}

/** Người đang xem tài khoản (để xét phân quyền từng tài khoản — CR-041). */
export interface FundViewer {
  userId: string
  isOwner: boolean
}
export interface VoucherTypeDto {
  id: string
  name: string
  direction: 'IN' | 'OUT'
  systemCode: string | null
  defaultBusinessResult: boolean
  status: 'ACTIVE' | 'INACTIVE'
}

const FUND_SELECT = `SELECT f.*, COALESCE((SELECT json_agg(b.branch_id) FROM cash_fund_branches b WHERE b.fund_id = f.id), '[]'::json) AS branch_ids,
  COALESCE((SELECT json_agg(u.user_id) FROM cash_fund_users u WHERE u.fund_id = f.id), '[]'::json) AS user_ids FROM cash_funds f`
/** Điều kiện SQL "người $n thấy tài khoản f" (chủ cửa hàng truyền NULL → thấy hết). */
const VISIBLE_SQL = (n: number) =>
  `($${n}::uuid IS NULL OR NOT f.restrict_users OR EXISTS (SELECT 1 FROM cash_fund_users u WHERE u.fund_id = f.id AND u.user_id = $${n}))`
const toFund = (x: Record<string, unknown>): FundDto => ({
  id: x.id as string,
  type: x.type as FundType,
  branchId: (x.branch_id as string) ?? null,
  name: x.name as string,
  bankName: (x.bank_name as string) ?? null,
  accountNumber: (x.account_number as string) ?? null,
  accountName: (x.account_name as string) ?? null,
  status: x.status as FundDto['status'],
  branchIds: x.type === 'CASH' ? [x.branch_id as string] : (x.branch_ids as string[]),
  allBranches: x.type !== 'CASH' && !!x.all_branches,
  restrictUsers: x.type !== 'CASH' && !!x.restrict_users,
  userIds: (x.user_ids as string[] | undefined) ?? [],
  note: (x.note as string) ?? null,
})

/** Người này có thấy / dùng được tài khoản không (tiền mặt: luôn — quyền theo chi nhánh lo). */
export const fundVisibleTo = (f: FundDto, v: FundViewer | null | undefined): boolean =>
  !v || v.isOwner || !f.restrictUsers || f.userIds.includes(v.userId)
const toType = (x: Record<string, unknown>): VoucherTypeDto => ({
  id: x.id as string,
  name: x.name as string,
  direction: x.direction as 'IN' | 'OUT',
  systemCode: (x.system_code as string) ?? null,
  defaultBusinessResult: x.default_business_result as boolean,
  status: x.status as VoucherTypeDto['status'],
})

/** Tạo quỹ tiền mặt của chi nhánh (gọi khi tạo chi nhánh — cùng giao dịch). */
export async function ensureCashFund(
  tx: Queryable,
  branchId: string,
  branchName: string,
  actorId: string | null,
): Promise<string> {
  const ex = await tx.query<{ id: string }>(
    `SELECT id FROM cash_funds WHERE type = 'CASH' AND branch_id = $1`,
    [branchId],
  )
  if (ex.rows[0]) return ex.rows[0].id
  const id = newId()
  await tx.query(
    `INSERT INTO cash_funds(id, type, branch_id, name, created_by, updated_by) VALUES ($1,'CASH',$2,$3,$4,$4)`,
    [id, branchId, `Tiền mặt — ${branchName}`, actorId],
  )
  return id
}

@Injectable()
export class FundsService implements OnModuleInit, FundResolver {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly hooks: BranchHooks,
    private readonly perms: PermissionService,
  ) {}

  onModuleInit(): void {
    this.hooks.onCreated('cashbook.cash-fund', async (tx, b, actorId) => {
      await ensureCashFund(tx, b.id, b.name, actorId)
      // CR-041: tài khoản "Toàn hệ thống" tự dùng được ở chi nhánh mới.
      await tx.query(
        `INSERT INTO cash_fund_branches(fund_id, branch_id) SELECT id, $1 FROM cash_funds WHERE all_branches AND type <> 'CASH'
         ON CONFLICT DO NOTHING`,
        [b.id],
      )
    })
  }

  // ───────────── FundResolver (posting-engine) ─────────────
  async cashFund(tx: Queryable, branchId: string): Promise<string> {
    const r = await tx.query<{ id: string }>(
      `SELECT id FROM cash_funds WHERE type = 'CASH' AND branch_id = $1 AND status = 'ACTIVE'`,
      [branchId],
    )
    if (!r.rows[0]) throw new DomainError('VALIDATION_FAILED', 'Chi nhánh chưa có quỹ tiền mặt')
    return r.rows[0].id
  }

  async fundFor(tx: Tx, method: string, accountId: string | undefined, branchId: string): Promise<string> {
    if (method === 'CASH') return this.cashFund(tx, branchId)
    if (!accountId)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Chọn tài khoản nhận tiền cho phương thức không phải tiền mặt',
      )
    await this.assertUsable(tx, accountId, branchId)
    return accountId
  }

  /** Quỹ dùng được ở chi nhánh: tiền mặt của chính chi nhánh, hoặc TK ngân hàng / ví gắn với chi nhánh. Trả loại quỹ. */
  /** Rà bảo mật 04/12/2026: tài khoản bị phân quyền (CR-041) — người không có tên không xem / hủy được phiếu của tài khoản đó. */
  async assertVisible(db: Queryable, fundId: string, viewer: FundViewer): Promise<void> {
    if (viewer.isOwner) return
    const r = await db.query(`${FUND_SELECT} WHERE f.id = $1`, [fundId])
    const f = r.rows[0] ? toFund(r.rows[0]) : null
    if (f && !fundVisibleTo(f, viewer))
      throw new DomainError('PERMISSION_DENIED', `Bạn không được phân quyền dùng tài khoản ${f.name}`)
  }

  async assertUsable(db: Queryable, fundId: string, branchId: string, viewer?: FundViewer): Promise<FundDto> {
    const r = await db.query(`${FUND_SELECT} WHERE f.id = $1`, [fundId])
    const f = r.rows[0] ? toFund(r.rows[0]) : null
    if (!f) throw new DomainError('NOT_FOUND', 'Không tìm thấy quỹ')
    if (!fundVisibleTo(f, viewer))
      throw new DomainError('PERMISSION_DENIED', `Bạn không được phân quyền dùng tài khoản ${f.name}`)
    if (f.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', `Quỹ ${f.name} đã ngừng`)
    if (!f.branchIds.includes(branchId))
      throw new DomainError('BRANCH_SCOPE_DENIED', `Quỹ ${f.name} không dùng ở chi nhánh này`)
    return f
  }

  // ───────────── Quỹ ─────────────
  /**
   * Quỹ dùng ở chi nhánh (`branchId`; mảng = ở bất kỳ chi nhánh nào trong đó; null = mọi quỹ).
   * `viewer` có → bỏ tài khoản bị phân quyền mà người này không có tên (CR-041).
   */
  async list(
    branchId: string | string[] | null,
    includeInactive = false,
    viewer?: FundViewer,
  ): Promise<FundDto[]> {
    const ids = branchId === null ? null : Array.isArray(branchId) ? branchId : [branchId]
    const r = await this.pool.query(
      `${FUND_SELECT}
       WHERE ($1::uuid[] IS NULL OR f.branch_id = ANY($1) OR EXISTS (SELECT 1 FROM cash_fund_branches b WHERE b.fund_id = f.id AND b.branch_id = ANY($1)))
         AND ($2::bool OR f.status = 'ACTIVE') AND ${VISIBLE_SQL(3)}
       ORDER BY CASE f.type WHEN 'CASH' THEN 0 WHEN 'BANK' THEN 1 ELSE 2 END, f.name`,
      [ids, includeInactive, viewer && !viewer.isOwner ? viewer.userId : null],
    )
    return r.rows.map(toFund)
  }

  /** Mọi chi nhánh đang hoạt động (tài khoản "Toàn hệ thống"). */
  private async allBranchIds(db: Queryable): Promise<string[]> {
    return (await db.query<{ id: string }>(`SELECT id FROM branches`)).rows.map((x) => x.id)
  }

  private async setUsers(tx: DbClient, id: string, userIds: string[]) {
    await tx.query(`DELETE FROM cash_fund_users WHERE fund_id = $1 AND NOT (user_id = ANY($2::uuid[]))`, [
      id,
      userIds,
    ])
    if (userIds.length)
      await tx.query(
        `INSERT INTO cash_fund_users(fund_id, user_id) SELECT $1, u FROM unnest($2::uuid[]) u
         WHERE EXISTS (SELECT 1 FROM users WHERE id = u) ON CONFLICT DO NOTHING`,
        [id, userIds],
      )
  }

  /** Người có thể chọn khi phân quyền tài khoản: tài khoản đang hoạt động (chỉ tên). */
  async userOptions(): Promise<{ id: string; displayName: string; username: string }[]> {
    const r = await this.pool.query<{ id: string; display_name: string; username: string }>(
      `SELECT id, display_name, username FROM users WHERE status = 'ACTIVE' ORDER BY display_name, username`,
    )
    return r.rows.map((x) => ({ id: x.id, displayName: x.display_name, username: x.username }))
  }

  async get(id: string, db: Queryable = this.pool): Promise<FundDto> {
    const r = await db.query(`${FUND_SELECT} WHERE f.id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy quỹ')
    return toFund(r.rows[0])
  }

  private async setBranches(tx: DbClient, id: string, branchIds: string[]) {
    await tx.query(
      `DELETE FROM cash_fund_branches WHERE fund_id = $1 AND NOT (branch_id = ANY($2::uuid[]))`,
      [id, branchIds],
    )
    for (const b of branchIds)
      await tx.query(
        `INSERT INTO cash_fund_branches(fund_id, branch_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
        [id, b],
      )
  }

  /** CR-045: tên không trống, không trùng (không phân biệt hoa thường) trong cùng loại. */
  private async assertName(
    db: DbClient | DbPool,
    what: string,
    sql: string,
    params: unknown[],
    name: string | undefined | null,
  ): Promise<void> {
    if (name === undefined || name === null) return
    if (!name.trim()) throw new DomainError('VALIDATION_FAILED', `Tên ${what} không được để trống`)
    const r = await db.query(sql, [name.trim(), ...params])
    if (r.rowCount) throw new DomainError('DUPLICATE_VALUE', `Đã có ${what} tên "${name.trim()}"`)
  }

  async create(a: AuthContext, b: FundInput): Promise<string> {
    if (!b.allBranches && !b.branchIds.length)
      throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 chi nhánh dùng tài khoản')
    await this.assertName(
      this.pool,
      'tài khoản',
      `SELECT 1 FROM cash_funds WHERE type <> 'CASH' AND lower(name) = lower($1)`,
      [],
      b.name,
    )
    // CR-049: tài khoản dùng cho chi nhánh nào thì cần quyền quản lý tài khoản ở mọi chi nhánh đó (toàn hệ thống = mọi chi nhánh).
    await this.perms.assertBranchScope(
      this.pool,
      a,
      'cashbook.fund.create',
      b.allBranches ? null : b.branchIds,
    )
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO cash_funds(id, type, name, bank_name, account_number, account_name, all_branches, restrict_users, note, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
        [
          id,
          b.type,
          b.name.trim(),
          b.bankName ?? null,
          b.accountNumber ?? null,
          b.accountName ?? null,
          !!b.allBranches,
          !!b.restrictUsers,
          b.note?.trim() || null,
          a.userId,
        ],
      )
      await this.setBranches(tx, id, b.allBranches ? await this.allBranchIds(tx) : b.branchIds)
      // Người lập luôn có tên trong tài khoản bị giới hạn (không tự khóa mình ra ngoài).
      if (b.restrictUsers) await this.setUsers(tx, id, [...new Set([...(b.userIds ?? []), a.userId])])
      await this.audit.write(tx, a, {
        module: 'cashbook',
        action: 'CREATE',
        entityType: 'cash_fund',
        entityId: id,
        entityCode: b.name,
        after: b,
      })
    })
    return id
  }

  async update(a: AuthContext, id: string, b: Partial<FundInput> & { name: string }): Promise<void> {
    await withTx(this.pool, async (tx) => {
      const f = await this.get(id, tx)
      if (!fundVisibleTo(f, a))
        throw new DomainError('PERMISSION_DENIED', `Bạn không được phân quyền tài khoản ${f.name}`)
      const isCash = f.type === 'CASH'
      // CR-049: xét cả phạm vi chi nhánh cũ lẫn mới — không sửa số tài khoản / phạm vi của tài khoản chi nhánh khác.
      const oldScope = f.allBranches
        ? null
        : f.branchIds.length
          ? f.branchIds
          : f.branchId
            ? [f.branchId]
            : null
      const willAll = isCash ? false : (b.allBranches ?? f.allBranches)
      const newScope = isCash ? oldScope : willAll ? null : (b.branchIds ?? oldScope)
      await this.perms.assertBranchScope(tx, a, 'cashbook.fund.update', oldScope, newScope)
      if (!isCash)
        await this.assertName(
          tx,
          'tài khoản',
          `SELECT 1 FROM cash_funds WHERE type <> 'CASH' AND lower(name) = lower($1) AND id <> $2`,
          [id],
          b.name,
        )
      const allBranches = isCash ? false : (b.allBranches ?? f.allBranches)
      const restrict = isCash ? false : (b.restrictUsers ?? f.restrictUsers)
      await tx.query(
        `UPDATE cash_funds SET name = $2, bank_name = $3, account_number = $4, account_name = $5, status = $6, updated_by = $7,
           all_branches = $8, restrict_users = $9, note = $10, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.bankName === undefined ? f.bankName : b.bankName,
          b.accountNumber === undefined ? f.accountNumber : b.accountNumber,
          b.accountName === undefined ? f.accountName : b.accountName,
          b.status ?? f.status,
          a.userId,
          allBranches,
          restrict,
          b.note === undefined ? f.note : b.note?.trim() || null,
        ],
      )
      if (!isCash && allBranches) await this.setBranches(tx, id, await this.allBranchIds(tx))
      else if (!isCash && b.branchIds) {
        if (!b.branchIds.length)
          throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 chi nhánh dùng tài khoản')
        await this.setBranches(tx, id, b.branchIds)
      }
      if (!isCash && restrict && (b.userIds || !f.restrictUsers)) {
        const keep = a.isOwner ? [] : [a.userId]
        await this.setUsers(tx, id, [...new Set([...(b.userIds ?? f.userIds), ...keep])])
      }
      await this.audit.write(tx, a, {
        module: 'cashbook',
        action: 'UPDATE',
        entityType: 'cash_fund',
        entityId: id,
        entityCode: f.name,
        before: f,
        after: b,
      })
    })
  }

  // ───────────── Loại thu / chi ─────────────
  async voucherTypes(direction?: 'IN' | 'OUT'): Promise<VoucherTypeDto[]> {
    const r = await this.pool.query(
      `SELECT * FROM cash_voucher_types WHERE ($1::text IS NULL OR direction = $1) ORDER BY direction, system_code NULLS LAST, name`,
      [direction ?? null],
    )
    return r.rows.map(toType)
  }

  async voucherType(id: string, db: Queryable = this.pool): Promise<VoucherTypeDto> {
    const r = await db.query(`SELECT * FROM cash_voucher_types WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy loại thu/chi')
    return toType(r.rows[0])
  }

  /** Loại hệ thống (system_code) — tạo nếu chưa có (vd. FUND_TRANSFER_IN cho chiều nhận của chuyển quỹ). */
  async systemType(db: Queryable, code: string, name: string, direction: 'IN' | 'OUT'): Promise<string> {
    const r = await db.query<{ id: string }>(`SELECT id FROM cash_voucher_types WHERE system_code = $1`, [
      code,
    ])
    if (r.rows[0]) return r.rows[0].id
    const id = newId()
    await db.query(
      `INSERT INTO cash_voucher_types(id, name, direction, system_code) VALUES ($1,$2,$3,$4) ON CONFLICT (system_code) DO NOTHING`,
      [id, name, direction, code],
    )
    return (
      await db.query<{ id: string }>(`SELECT id FROM cash_voucher_types WHERE system_code = $1`, [code])
    ).rows[0]!.id
  }

  async createType(
    a: AuthContext,
    b: { name: string; direction: 'IN' | 'OUT'; defaultBusinessResult?: boolean },
  ): Promise<string> {
    await this.assertName(
      this.pool,
      `loại ${b.direction === 'IN' ? 'thu' : 'chi'}`,
      `SELECT 1 FROM cash_voucher_types WHERE direction = $2 AND lower(name) = lower($1)`,
      [b.direction],
      b.name,
    )
    const id = newId()
    await this.pool.query(
      `INSERT INTO cash_voucher_types(id, name, direction, default_business_result, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5)`,
      [id, b.name.trim(), b.direction, b.defaultBusinessResult ?? true, a.userId],
    )
    // CR-058 (CV1): loại thu / chi có ghi lịch sử thao tác.
    await this.audit.write(this.pool, a, {
      module: 'cashbook',
      action: 'CREATE',
      entityType: 'cash_voucher_type',
      entityId: id,
      entityCode: b.name.trim(),
      after: b,
    })
    return id
  }

  async updateType(
    a: AuthContext,
    id: string,
    b: { name?: string; defaultBusinessResult?: boolean; status?: 'ACTIVE' | 'INACTIVE' },
  ) {
    const t = await this.voucherType(id)
    if (t.systemCode && b.status === 'INACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Không ngừng loại thu/chi của hệ thống')
    await this.assertName(
      this.pool,
      `loại ${t.direction === 'IN' ? 'thu' : 'chi'}`,
      `SELECT 1 FROM cash_voucher_types WHERE direction = $2 AND lower(name) = lower($1) AND id <> $3`,
      [t.direction, id],
      b.name,
    )
    await this.pool.query(
      `UPDATE cash_voucher_types SET name = COALESCE($2, name), default_business_result = COALESCE($3, default_business_result),
         status = COALESCE($4, status), updated_by = $5, updated_at = now() WHERE id = $1`,
      [id, b.name?.trim() ?? null, b.defaultBusinessResult ?? null, b.status ?? null, a.userId],
    )
    await this.audit.write(this.pool, a, {
      module: 'cashbook',
      action: 'UPDATE',
      entityType: 'cash_voucher_type',
      entityId: id,
      entityCode: t.name,
      before: { name: t.name, defaultBusinessResult: t.defaultBusinessResult, status: t.status },
      after: b,
    })
  }
}
