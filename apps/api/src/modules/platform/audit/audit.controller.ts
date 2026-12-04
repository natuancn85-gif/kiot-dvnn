import { Controller, Get, Inject, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsOptional, IsString, Matches } from 'class-validator'
import { DB_POOL, type DbPool } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidList, IsUuidStr } from '../common/validation'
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
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /** Chủ cửa hàng: mọi chi nhánh (lọc branchId nếu có). Người khác: chi nhánh đang làm việc. */
  @Get()
  @RequirePermission('platform.audit.view')
  list(@CurrentAuth() a: AuthContext, @Query() q: AuditQuery) {
    const branchIds = a.isOwner ? (q.branchId ? [q.branchId] : undefined) : [a.branchId!]
    return this.audit.list(this.pool, { ...q, branchIds })
  }
}
