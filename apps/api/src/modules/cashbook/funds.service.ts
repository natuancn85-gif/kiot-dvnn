/**
 * Quỹ tiền (07): tiền mặt theo chi nhánh (tự tạo khi tạo chi nhánh), tài khoản ngân hàng / ví dùng cho nhiều chi nhánh.
 * Loại thu / chi. FundResolver cho bộ ghi sổ (hợp đồng mục 4.4).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import type { FundResolver, Queryable, Tx } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, BranchHooks, newId } from '../platform'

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
}
export interface FundInput {
  type: 'BANK' | 'WALLET'
  name: string
  bankName?: string | null
  accountNumber?: string | null
  accountName?: string | null
  branchIds: string[]
  status?: 'ACTIVE' | 'INACTIVE'
}
export interface VoucherTypeDto {
  id: string
  name: string
  direction: 'IN' | 'OUT'
  systemCode: string | null
  defaultBusinessResult: boolean
  status: 'ACTIVE' | 'INACTIVE'
}

const FUND_SELECT = `SELECT f.*, COALESCE((SELECT json_agg(b.branch_id) FROM cash_fund_branches b WHERE b.fund_id = f.id), '[]'::json) AS branch_ids FROM cash_funds f`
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
})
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
  ) {}

  onModuleInit(): void {
    this.hooks.onCreated('cashbook.cash-fund', async (tx, b, actorId) => {
      await ensureCashFund(tx, b.id, b.name, actorId)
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
  async assertUsable(db: Queryable, fundId: string, branchId: string): Promise<FundDto> {
    const r = await db.query(`${FUND_SELECT} WHERE f.id = $1`, [fundId])
    const f = r.rows[0] ? toFund(r.rows[0]) : null
    if (!f) throw new DomainError('NOT_FOUND', 'Không tìm thấy quỹ')
    if (f.status !== 'ACTIVE') throw new DomainError('VALIDATION_FAILED', `Quỹ ${f.name} đã ngừng`)
    if (!f.branchIds.includes(branchId))
      throw new DomainError('BRANCH_SCOPE_DENIED', `Quỹ ${f.name} không dùng ở chi nhánh này`)
    return f
  }

  // ───────────── Quỹ ─────────────
  async list(branchId: string | null, includeInactive = false): Promise<FundDto[]> {
    const r = await this.pool.query(
      `${FUND_SELECT}
       WHERE ($1::uuid IS NULL OR f.branch_id = $1 OR EXISTS (SELECT 1 FROM cash_fund_branches b WHERE b.fund_id = f.id AND b.branch_id = $1))
         AND ($2::bool OR f.status = 'ACTIVE')
       ORDER BY CASE f.type WHEN 'CASH' THEN 0 WHEN 'BANK' THEN 1 ELSE 2 END, f.name`,
      [branchId, includeInactive],
    )
    return r.rows.map(toFund)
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

  async create(a: AuthContext, b: FundInput): Promise<string> {
    if (!b.branchIds.length)
      throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 chi nhánh dùng tài khoản')
    const id = newId()
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO cash_funds(id, type, name, bank_name, account_number, account_name, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`,
        [
          id,
          b.type,
          b.name.trim(),
          b.bankName ?? null,
          b.accountNumber ?? null,
          b.accountName ?? null,
          a.userId,
        ],
      )
      await this.setBranches(tx, id, b.branchIds)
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
      await tx.query(
        `UPDATE cash_funds SET name = $2, bank_name = $3, account_number = $4, account_name = $5, status = $6, updated_by = $7, updated_at = now() WHERE id = $1`,
        [
          id,
          b.name.trim(),
          b.bankName === undefined ? f.bankName : b.bankName,
          b.accountNumber === undefined ? f.accountNumber : b.accountNumber,
          b.accountName === undefined ? f.accountName : b.accountName,
          b.status ?? f.status,
          a.userId,
        ],
      )
      if (f.type !== 'CASH' && b.branchIds) {
        if (!b.branchIds.length)
          throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 1 chi nhánh dùng tài khoản')
        await this.setBranches(tx, id, b.branchIds)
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
    const id = newId()
    await this.pool.query(
      `INSERT INTO cash_voucher_types(id, name, direction, default_business_result, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5)`,
      [id, b.name.trim(), b.direction, b.defaultBusinessResult ?? true, a.userId],
    )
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
    await this.pool.query(
      `UPDATE cash_voucher_types SET name = COALESCE($2, name), default_business_result = COALESCE($3, default_business_result),
         status = COALESCE($4, status), updated_by = $5, updated_at = now() WHERE id = $1`,
      [id, b.name?.trim() ?? null, b.defaultBusinessResult ?? null, b.status ?? null, a.userId],
    )
  }
}
