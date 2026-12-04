import { Controller, Get, Inject, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { DB_POOL, type DbPool } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidList, IsUuidStr } from '../common/validation'
import { PermissionService } from '../permissions/permission.service'
import { AuditService } from './audit.service'

class AuditQuery {
  @ApiPropertyOptional({ description: 'Tính năng — 1 hoặc nhiều, cách dấu phẩy' })
  @IsOptional()
  @IsString()
  entityType?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() entityId?: string
  @ApiPropertyOptional({ description: 'Người dùng — 1 hoặc nhiều id cách dấu phẩy' })
  @IsOptional()
  @IsUuidList()
  userId?: string
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
  @ApiPropertyOptional({
    description:
      'CR-040: chi nhánh — `all` hoặc nhiều id cách dấu phẩy; xét quyền xem lịch sử ở từng chi nhánh',
  })
  @IsOptional()
  @IsString()
  branchIds?: string
  @ApiPropertyOptional({ description: 'CR-040: tìm theo mã, người làm, nội dung (không dấu)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string
  @ApiPropertyOptional() @IsOptional() @IsString() module?: string
  @ApiPropertyOptional({ description: 'Thao tác — 1 hoặc nhiều, cách dấu phẩy' })
  @IsOptional()
  @IsString()
  action?: string
  @ApiPropertyOptional() @IsOptional() @IsString() from?: string
  @ApiPropertyOptional() @IsOptional() @IsString() to?: string
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}

@ApiTags('platform/audit')
@ApiBearerAuth()
@Controller('api/v1/platform/audit-logs')
export class AuditController {
  constructor(
    private readonly audit: AuditService,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /**
   * CR-040: chọn nhiều chi nhánh (`branchIds`), mỗi chi nhánh cần quyền xem lịch sử ở đó. Không chọn: chi nhánh đang
   * làm (như KiotViet). Chủ cửa hàng chọn `all`: mọi chi nhánh, kể cả thao tác không gắn chi nhánh (đăng nhập…).
   */
  @Get()
  @RequirePermission('platform.audit.view')
  async list(@CurrentAuth() a: AuthContext, @Query() q: AuditQuery) {
    const raw = q.branchIds ?? q.branchId
    const branchIds =
      a.isOwner && (raw === 'all' || (!raw && !a.branchId))
        ? undefined
        : await this.perms.branchesWith(this.pool, a, 'platform.audit.view', raw)
    return this.audit.list(this.pool, { ...q, branchIds })
  }
}
