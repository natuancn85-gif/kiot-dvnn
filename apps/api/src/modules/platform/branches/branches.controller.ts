import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { DomainError } from '@kiot/contracts'
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator'
import { DB_POOL, type DbPool, withTx } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidStr, UuidPipe, Trim } from '../common/validation'
import { PermissionService } from '../permissions/permission.service'
import { BranchesService } from './branches.service'

class CreateBranchDto {
  @ApiProperty({ description: 'Mã chi nhánh 2–4 ký tự (A-Z, 0-9)' })
  @Matches(/^[A-Za-z0-9]{2,4}$/)
  code!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) address?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) area?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) ward?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) pickupAddress?: string
}
class UpdateBranchDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) phone?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) address?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) area?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) ward?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) pickupAddress?: string
}
class LockDateDto {
  @ApiProperty({ type: String, nullable: true, example: '2026-10-31' })
  @ValidateIf((o) => o.lockDate !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  lockDate!: string | null
}
class CreateWarehouseDto {
  @ApiPropertyOptional({ description: 'Mặc định: chi nhánh đang làm việc' })
  @IsOptional()
  @IsUuidStr()
  branchId?: string
  @ApiProperty() @Matches(/^[A-Za-z0-9_-]{1,20}$/) code!: string
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name!: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowsDirectSale?: boolean
}
class UpdateWarehouseDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(200) name?: string
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowsDirectSale?: boolean
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean
  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE'] }) @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?:
    'ACTIVE' | 'INACTIVE'
}
class BranchFilter {
  @ApiPropertyOptional() @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: string
}
class WarehouseFilter {
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
  @ApiPropertyOptional() @IsOptional() @IsIn(['ACTIVE', 'INACTIVE']) status?: string
}
class DeviceFilter {
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
}
class RegisterDeviceDto {
  @ApiProperty() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) name!: string
}

@ApiTags('platform/branches')
@ApiBearerAuth()
@Controller('api/v1/platform')
export class BranchesController {
  constructor(
    private readonly branches: BranchesService,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /** Chi nhánh khác chi nhánh đang làm việc: phải có cùng quyền ở chi nhánh đó. */
  private async assertIn(a: AuthContext, branchId: string, perm: string) {
    if (a.isOwner || branchId === a.branchId) return
    const acc = await this.perms.branchAccess(this.pool, a.userId, branchId, false)
    if (!acc.exists) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi nhánh')
    if (!acc.member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này', { branchId })
    if (!acc.permissions.has(perm))
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền ở chi nhánh này', { missing: [perm] })
  }

  @Get('branches')
  @RequirePermission('platform.branch.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: BranchFilter) {
    return { items: await this.branches.list(a, q), nextCursor: null }
  }

  @Get('branches/:id')
  @RequirePermission('platform.branch.view')
  async get(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.assertIn(a, id, 'platform.branch.view')
    return this.branches.get(id)
  }

  /** Tạo chi nhánh → tự tạo kho mặc định (+ quỹ tiền mặt khi có module sổ quỹ). */
  @Post('branches')
  @RequirePermission('platform.branch.create')
  async create(@CurrentAuth() a: AuthContext, @Body() b: CreateBranchDto) {
    const r = await withTx(this.pool, (tx) => this.branches.create(tx, a, b))
    return { ...(await this.branches.get(r.branchId)), defaultWarehouseId: r.warehouseId }
  }

  @Put('branches/:id')
  @RequirePermission('platform.branch.update')
  async update(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: UpdateBranchDto) {
    await this.assertIn(a, id, 'platform.branch.update')
    await withTx(this.pool, (tx) => this.branches.update(tx, a, id, b))
    return this.branches.get(id)
  }

  @Post('branches/:id/deactivate')
  @RequirePermission('platform.branch.update')
  @HttpCode(200)
  async deactivate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.assertIn(a, id, 'platform.branch.update')
    await withTx(this.pool, (tx) => this.branches.setStatus(tx, a, id, 'INACTIVE'))
    return this.branches.get(id)
  }

  @Post('branches/:id/activate')
  @RequirePermission('platform.branch.update')
  @HttpCode(200)
  async activate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    await this.assertIn(a, id, 'platform.branch.update')
    await withTx(this.pool, (tx) => this.branches.setStatus(tx, a, id, 'ACTIVE'))
    return this.branches.get(id)
  }

  @Put('branches/:id/lock-date')
  @RequirePermission('platform.period_lock.manage')
  async lockDate(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Body() b: LockDateDto) {
    await withTx(this.pool, (tx) => this.branches.setLockDate(tx, a, id, b.lockDate))
    return this.branches.get(id)
  }

  // ───────────── Kho ─────────────
  @Get('warehouses')
  @RequirePermission('platform.warehouse.view')
  async warehouses(@CurrentAuth() a: AuthContext, @Query() q: WarehouseFilter) {
    const branchId = q.branchId ?? a.branchId!
    await this.assertIn(a, branchId, 'platform.warehouse.view')
    return { items: await this.branches.listWarehouses([branchId], q), nextCursor: null }
  }

  @Post('warehouses')
  @RequirePermission('platform.warehouse.create')
  async createWarehouse(@CurrentAuth() a: AuthContext, @Body() b: CreateWarehouseDto) {
    const branchId = b.branchId ?? a.branchId!
    await this.assertIn(a, branchId, 'platform.warehouse.create')
    const id = await withTx(this.pool, (tx) => this.branches.createWarehouse(tx, a, branchId, b))
    return this.branches.getWarehouse(id)
  }

  @Get('warehouses/:id')
  @RequirePermission('platform.warehouse.view')
  async getWarehouse(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const w = await this.branches.getWarehouse(id)
    await this.assertIn(a, w.branchId, 'platform.warehouse.view')
    return w
  }

  @Put('warehouses/:id')
  @RequirePermission('platform.warehouse.update')
  async updateWarehouse(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: UpdateWarehouseDto,
  ) {
    const w = await this.branches.getWarehouse(id)
    await this.assertIn(a, w.branchId, 'platform.warehouse.update')
    await withTx(this.pool, (tx) => this.branches.updateWarehouse(tx, a, id, b))
    return this.branches.getWarehouse(id)
  }

  @Delete('warehouses/:id')
  @RequirePermission('platform.warehouse.delete')
  @HttpCode(204)
  async removeWarehouse(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const w = await this.branches.getWarehouse(id)
    await this.assertIn(a, w.branchId, 'platform.warehouse.delete')
    await withTx(this.pool, (tx) => this.branches.removeWarehouse(tx, a, id))
  }

  // ───────────── Máy bán (kỹ thuật) ─────────────
  // CR-040: không còn quản lý máy bán trên giao diện (quản lý theo tài khoản). Máy tự tạo khi đăng nhập màn hình
  // bán (CR-017) — chỉ dùng cho mã hóa đơn offline. Các route dưới giữ cho công cụ / test, cần quyền sửa người dùng.
  @Get('devices')
  @RequirePermission('platform.user.update')
  async devices(@CurrentAuth() a: AuthContext, @Query() q: DeviceFilter) {
    const branchId = q.branchId ?? a.branchId!
    await this.assertIn(a, branchId, 'platform.user.update')
    return { items: await this.branches.listDevices([branchId]), nextCursor: null }
  }

  /** Đăng ký máy bán ở chi nhánh đang làm việc → cấp mã M… */
  @Post('devices')
  @RequirePermission('platform.user.update')
  async registerDevice(@CurrentAuth() a: AuthContext, @Body() b: RegisterDeviceDto) {
    const id = await withTx(this.pool, (tx) => this.branches.registerDevice(tx, a, a.branchId!, b.name))
    return this.branches.getDevice(id)
  }

  @Post('devices/:id/revoke')
  @RequirePermission('platform.user.update')
  @HttpCode(200)
  async revokeDevice(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    const d = await this.branches.getDevice(id)
    await this.assertIn(a, d.branchId, 'platform.user.update')
    await withTx(this.pool, (tx) => this.branches.revokeDevice(tx, a, id))
    return this.branches.getDevice(id)
  }
}
