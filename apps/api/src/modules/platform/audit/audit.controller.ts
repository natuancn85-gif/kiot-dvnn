import { Controller, Get, Inject, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'
import { IsOptional, IsString, Matches } from 'class-validator'
import { DB_POOL, type DbPool } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidStr } from '../common/validation'
import { AuditService } from './audit.service'

class AuditQuery {
  @IsOptional() @IsString() entityType?: string
  @IsOptional() @IsUuidStr() entityId?: string
  @IsOptional() @IsUuidStr() userId?: string
  @IsOptional() @IsUuidStr() branchId?: string
  @IsOptional() @IsString() module?: string
  @IsOptional() @IsString() action?: string
  @IsOptional() @IsString() from?: string
  @IsOptional() @IsString() to?: string
  @IsOptional() @IsString() cursor?: string
  @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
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
