/**
 * Chi nhánh, kho, máy bán (01 A2; QĐ-08). Tạo chi nhánh → tự có kho mặc định (+ việc module khác đăng ký
 * qua BranchHooks, vd. quỹ tiền mặt — S08). Không xóa chi nhánh (chỉ Ngừng hoạt động). Xóa kho = ẩn, chỉ khi tồn = 0.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool } from '../../../db.provider'
import { AuditService } from '../audit/audit.service'
import type { AuthContext } from '../auth/context'
import { newId } from '../common/ids'
import { PlatformCodes } from '../engine/providers'
import { BranchHooks } from './branch-hooks'

export interface BranchDto {
  id: string
  code: string
  name: string
  phone: string | null
  address: string | null
  area: string | null
  ward: string | null
  pickupAddress: string | null
  status: string
  lockDate: string | null
}
export interface WarehouseDto {
  id: string
  branchId: string
  code: string
  name: string
  allowsDirectSale: boolean
  isDefault: boolean
  status: string
}
export interface DeviceDto {
  id: string
  code: string
  branchId: string
  name: string
  status: string
  lastSeenAt: string | null
  lastClockOffsetMs: string | null
  lastDeviceSeq: string
}

export interface BranchInput {
  code: string
  name: string
  phone?: string | null
  address?: string | null
  area?: string | null
  ward?: string | null
  pickupAddress?: string | null
}

const B_COLS = `id, code, name, phone, address, area, ward, pickup_address, status, to_char(lock_date, 'YYYY-MM-DD') AS lock_date`
const toBranch = (x: Record<string, unknown>): BranchDto => ({
  id: x.id as string,
  code: x.code as string,
  name: x.name as string,
  phone: (x.phone as string) ?? null,
  address: (x.address as string) ?? null,
  area: (x.area as string) ?? null,
  ward: (x.ward as string) ?? null,
  pickupAddress: (x.pickup_address as string) ?? null,
  status: x.status as string,
  lockDate: (x.lock_date as string) ?? null,
})
const toWarehouse = (x: Record<string, unknown>): WarehouseDto => ({
  id: x.id as string,
  branchId: x.branch_id as string,
  code: x.code as string,
  name: x.name as string,
  allowsDirectSale: x.allows_direct_sale as boolean,
  isDefault: x.is_default as boolean,
  status: x.status as string,
})
const toDevice = (x: Record<string, unknown>): DeviceDto => ({
  id: x.id as string,
  code: x.code as string,
  branchId: x.branch_id as string,
  name: x.name as string,
  status: x.status as string,
  lastSeenAt: x.last_seen_at ? (x.last_seen_at as Date).toISOString() : null,
  lastClockOffsetMs: x.last_clock_offset_ms === null ? null : String(x.last_clock_offset_ms),
  lastDeviceSeq: String(x.last_device_seq),
})

@Injectable()
export class BranchesService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly hooks: BranchHooks,
    private readonly codes: PlatformCodes,
  ) {}

  // ───────────── Chi nhánh ─────────────
  async list(a: AuthContext, q: { status?: string } = {}): Promise<BranchDto[]> {
    const r = await this.pool.query(
      `SELECT ${B_COLS} FROM branches b
       WHERE ($1::bool OR EXISTS (SELECT 1 FROM user_branch_roles x WHERE x.user_id = $2 AND x.branch_id = b.id))
         AND ($3::text IS NULL OR status = $3)
       ORDER BY code`,
      [a.isOwner, a.userId, q.status ?? null],
    )
    return r.rows.map(toBranch)
  }

  async get(id: string, db: DbPool | DbClient = this.pool): Promise<BranchDto> {
    const r = await db.query(`SELECT ${B_COLS} FROM branches WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi nhánh')
    return toBranch(r.rows[0])
  }

  async create(
    tx: DbClient,
    a: AuthContext,
    b: BranchInput,
  ): Promise<{ branchId: string; warehouseId: string }> {
    const id = newId()
    const code = b.code.trim().toUpperCase()
    await tx.query(
      `INSERT INTO branches(id, code, name, phone, address, area, ward, pickup_address, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
      [
        id,
        code,
        b.name.trim(),
        b.phone ?? null,
        b.address ?? null,
        b.area ?? null,
        b.ward ?? null,
        b.pickupAddress ?? null,
        a.userId,
      ],
    )
    const whId = newId()
    await tx.query(
      `INSERT INTO warehouses(id, branch_id, code, name, allows_direct_sale, is_default, created_by, updated_by)
       VALUES ($1,$2,'K1','Kho mặc định',true,true,$3,$3)`,
      [whId, id, a.userId],
    )
    // Người tạo (không phải Chủ cửa hàng) được làm việc ở chi nhánh mới với vai trò hiện tại của mình.
    if (!a.isOwner && a.branchId)
      await tx.query(
        `INSERT INTO user_branch_roles(user_id, branch_id, role_id)
         SELECT user_id, $2, role_id FROM user_branch_roles WHERE user_id = $1 AND branch_id = $3`,
        [a.userId, id, a.branchId],
      )
    await this.hooks.runCreated(tx, { id, code, name: b.name, defaultWarehouseId: whId }, a.userId)
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'CREATE',
      entityType: 'branch',
      entityId: id,
      entityCode: code,
      branchId: id,
      after: { ...b, code, defaultWarehouseId: whId },
    })
    return { branchId: id, warehouseId: whId }
  }

  async update(
    tx: DbClient,
    a: AuthContext,
    id: string,
    b: Partial<Omit<BranchInput, 'code'>>,
  ): Promise<void> {
    const before = await this.get(id, tx)
    await tx.query(
      `UPDATE branches SET name = COALESCE($2, name),
         phone = CASE WHEN $3::bool THEN $4 ELSE phone END, address = CASE WHEN $5::bool THEN $6 ELSE address END,
         area = CASE WHEN $7::bool THEN $8 ELSE area END, ward = CASE WHEN $9::bool THEN $10 ELSE ward END,
         pickup_address = CASE WHEN $11::bool THEN $12 ELSE pickup_address END,
         updated_by = $13, updated_at = now() WHERE id = $1`,
      [
        id,
        b.name?.trim() ?? null,
        b.phone !== undefined,
        b.phone ?? null,
        b.address !== undefined,
        b.address ?? null,
        b.area !== undefined,
        b.area ?? null,
        b.ward !== undefined,
        b.ward ?? null,
        b.pickupAddress !== undefined,
        b.pickupAddress ?? null,
        a.userId,
      ],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'UPDATE',
      entityType: 'branch',
      entityId: id,
      entityCode: before.code,
      branchId: id,
      before,
      after: b,
    })
  }

  async setStatus(tx: DbClient, a: AuthContext, id: string, status: 'ACTIVE' | 'INACTIVE'): Promise<void> {
    const before = await this.get(id, tx)
    if (before.status === status) return
    await tx.query(`UPDATE branches SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
      id,
      status,
      a.userId,
    ])
    await this.audit.write(tx, a, {
      module: 'platform',
      action: status === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
      entityType: 'branch',
      entityId: id,
      entityCode: before.code,
      branchId: id,
    })
  }

  /** Ngày khóa sổ (chỉ Chủ cửa hàng — quyền platform.period_lock.manage). null = mở khóa. */
  async setLockDate(tx: DbClient, a: AuthContext, id: string, lockDate: string | null): Promise<void> {
    const before = await this.get(id, tx)
    await tx.query(`UPDATE branches SET lock_date = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [
      id,
      lockDate,
      a.userId,
    ])
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'LOCK',
      entityType: 'branch',
      entityId: id,
      entityCode: before.code,
      branchId: id,
      before: { lockDate: before.lockDate },
      after: { lockDate },
    })
  }

  // ───────────── Kho ─────────────
  async listWarehouses(branchIds: string[] | null, q: { status?: string } = {}): Promise<WarehouseDto[]> {
    const r = await this.pool.query(
      `SELECT id, branch_id, code, name, allows_direct_sale, is_default, status FROM warehouses
       WHERE ($1::uuid[] IS NULL OR branch_id = ANY($1)) AND ($2::text IS NULL OR status = $2)
       ORDER BY branch_id, is_default DESC, code`,
      [branchIds, q.status ?? null],
    )
    return r.rows.map(toWarehouse)
  }

  async getWarehouse(id: string, db: DbPool | DbClient = this.pool): Promise<WarehouseDto> {
    const r = await db.query(
      `SELECT id, branch_id, code, name, allows_direct_sale, is_default, status FROM warehouses WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy kho')
    return toWarehouse(r.rows[0])
  }

  async createWarehouse(
    tx: DbClient,
    a: AuthContext,
    branchId: string,
    b: { code: string; name: string; allowsDirectSale?: boolean },
  ): Promise<string> {
    const id = newId()
    await tx.query(
      `INSERT INTO warehouses(id, branch_id, code, name, allows_direct_sale, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$6)`,
      [id, branchId, b.code.trim().toUpperCase(), b.name.trim(), b.allowsDirectSale ?? true, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'CREATE',
      entityType: 'warehouse',
      entityId: id,
      entityCode: b.code,
      branchId,
      after: b,
    })
    return id
  }

  async updateWarehouse(
    tx: DbClient,
    a: AuthContext,
    id: string,
    b: { name?: string; allowsDirectSale?: boolean; status?: 'ACTIVE' | 'INACTIVE'; isDefault?: boolean },
  ): Promise<void> {
    const before = await this.getWarehouse(id, tx)
    if (before.isDefault && b.status === 'INACTIVE')
      throw new DomainError(
        'VALIDATION_FAILED',
        'Không ngừng hoạt động kho mặc định — chọn kho mặc định khác trước',
      )
    // CR-058 (W1): ngừng kho cũng kiểm như xóa kho — còn tồn / còn phiếu chuyển đang đi thì chặn.
    if (b.status === 'INACTIVE' && before.status !== 'INACTIVE') await this.assertWarehouseIdle(tx, id)
    if (b.isDefault === false && before.isDefault)
      throw new DomainError('VALIDATION_FAILED', 'Chọn kho khác làm mặc định thay vì bỏ mặc định')
    if (b.isDefault && !before.isDefault)
      await tx.query(
        `UPDATE warehouses SET is_default = false, updated_at = now() WHERE branch_id = $1 AND is_default`,
        [before.branchId],
      )
    await tx.query(
      `UPDATE warehouses SET name = COALESCE($2, name), allows_direct_sale = COALESCE($3, allows_direct_sale),
         status = COALESCE($4, status), is_default = COALESCE($5, is_default), updated_by = $6, updated_at = now() WHERE id = $1`,
      [
        id,
        b.name?.trim() ?? null,
        b.allowsDirectSale ?? null,
        b.status ?? null,
        b.isDefault ?? null,
        a.userId,
      ],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'UPDATE',
      entityType: 'warehouse',
      entityId: id,
      entityCode: before.code,
      branchId: before.branchId,
      before,
      after: b,
    })
  }

  /** Xóa kho (01 A2 [ĐX]): chỉ khi mọi hàng tồn = 0; kho mặc định không xóa. Xóa = ẩn (giữ thẻ kho). */
  private async assertWarehouseIdle(tx: DbClient, id: string): Promise<void> {
    await tx.query(`SELECT 1 FROM warehouses WHERE id = $1 FOR UPDATE`, [id])
    const n = await StockQuery.nonZeroCount(tx, id)
    if (n > 0)
      throw new DomainError(
        'WAREHOUSE_HAS_STOCK',
        `Kho còn ${n} mặt hàng có tồn khác 0 — kiểm kho đưa về 0 trước khi xóa / ngừng`,
        { items: n },
      )
    const t = await tx.query<{ code: string }>(
      `SELECT code FROM transfers WHERE status = 'IN_TRANSIT' AND (from_warehouse_id = $1 OR to_warehouse_id = $1) LIMIT 3`,
      [id],
    )
    if (t.rowCount)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Kho còn phiếu chuyển đang đi (${t.rows.map((x) => x.code).join(', ')}) — nhận / hủy phiếu chuyển trước`,
      )
  }

  async removeWarehouse(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const w = await this.getWarehouse(id, tx)
    if (w.isDefault) throw new DomainError('VALIDATION_FAILED', 'Không xóa kho mặc định của chi nhánh')
    await tx.query(`SELECT 1 FROM warehouses WHERE id = $1 FOR UPDATE`, [id])
    await this.assertWarehouseIdle(tx, id)
    await tx.query(
      `UPDATE warehouses SET status = 'INACTIVE', allows_direct_sale = false, updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'DELETE',
      entityType: 'warehouse',
      entityId: id,
      entityCode: w.code,
      branchId: w.branchId,
      before: w,
    })
  }

  // ───────────── Máy bán ─────────────
  async listDevices(branchIds: string[] | null): Promise<DeviceDto[]> {
    const r = await this.pool.query(
      `SELECT * FROM devices WHERE ($1::uuid[] IS NULL OR branch_id = ANY($1)) ORDER BY code`,
      [branchIds],
    )
    return r.rows.map(toDevice)
  }

  async getDevice(id: string, db: DbPool | DbClient = this.pool): Promise<DeviceDto> {
    const r = await db.query(`SELECT * FROM devices WHERE id = $1`, [id])
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy máy bán')
    return toDevice(r.rows[0])
  }

  /** Đăng ký máy bán → cấp mã M… duy nhất toàn chuỗi (dùng trong mã HDO-<mã máy>-<số>, QĐ-08). */
  async registerDevice(tx: DbClient, a: AuthContext, branchId: string, name: string): Promise<string> {
    const id = newId()
    const code = await this.codes.next(tx, 'M')
    await tx.query(
      `INSERT INTO devices(id, code, branch_id, name, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$5)`,
      [id, code, branchId, name.trim(), a.userId],
    )
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'CREATE',
      entityType: 'device',
      entityId: id,
      entityCode: code,
      branchId,
    })
    return id
  }

  async revokeDevice(tx: DbClient, a: AuthContext, id: string): Promise<void> {
    const d = await this.getDevice(id, tx)
    await tx.query(
      `UPDATE devices SET status = 'REVOKED', updated_by = $2, updated_at = now() WHERE id = $1`,
      [id, a.userId],
    )
    await tx.query(`UPDATE sessions SET revoked_at = now() WHERE device_id = $1 AND revoked_at IS NULL`, [id])
    await this.audit.write(tx, a, {
      module: 'platform',
      action: 'DEACTIVATE',
      entityType: 'device',
      entityId: id,
      entityCode: d.code,
      branchId: d.branchId,
    })
  }
}
