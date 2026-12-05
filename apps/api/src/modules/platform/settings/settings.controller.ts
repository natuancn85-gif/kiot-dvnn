import { Body, Controller, Get, Inject, ParseArrayPipe, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiBody, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { Allow, IsIn, IsOptional, IsString } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { DB_POOL, type DbPool, withTx } from '../../../db.provider'
import type { AuthContext } from '../auth/context'
import { CurrentAuth, RequirePermission } from '../auth/decorators'
import { IsUuidStr, validationExceptionFactory } from '../common/validation'
import { PermissionService } from '../permissions/permission.service'
import { SettingsService } from './settings.service'

class SettingItemDto {
  @ApiProperty({ enum: ['SYSTEM', 'BRANCH'] }) @IsIn(['SYSTEM', 'BRANCH']) scope!: 'SYSTEM' | 'BRANCH'
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
  @ApiProperty() @IsString() key!: string
  @ApiProperty({ description: 'true/false, số nguyên hoặc chuỗi theo khóa' }) @Allow() value!: unknown
}
class SettingsQuery {
  @ApiPropertyOptional() @IsOptional() @IsIn(['SYSTEM', 'BRANCH']) scope?: 'SYSTEM' | 'BRANCH'
  @ApiPropertyOptional() @IsOptional() @IsUuidStr() branchId?: string
}

@ApiTags('platform/settings')
@ApiBearerAuth()
@Controller('api/v1/platform/settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly perms: PermissionService,
    @Inject(DB_POOL) private readonly pool: DbPool,
  ) {}

  /** Đọc thiết lập (mọi người đã đăng nhập — giao diện cần để hiện/ẩn chức năng). */
  @Get()
  async list(@CurrentAuth() a: AuthContext, @Query() q: SettingsQuery) {
    const scope = q.scope ?? 'SYSTEM'
    const branchId = scope === 'BRANCH' ? (q.branchId ?? a.branchId) : null
    if (scope === 'BRANCH' && branchId && !a.isOwner) {
      const acc = await this.perms.branchAccess(this.pool, a.userId, branchId, false)
      if (!acc.member) throw new DomainError('BRANCH_SCOPE_DENIED', 'Bạn không làm việc ở chi nhánh này')
    }
    return { items: await this.settings.list(scope, branchId), nextCursor: null }
  }

  /** Sửa thiết lập; thiết lập chi nhánh cần quyền ở chi nhánh đó. Mỗi thay đổi có nhật ký. */
  @Put()
  @RequirePermission('platform.settings.update')
  @ApiBody({ type: [SettingItemDto] })
  async update(
    @CurrentAuth() a: AuthContext,
    @Body(
      new ParseArrayPipe({
        items: SettingItemDto,
        whitelist: true,
        forbidNonWhitelisted: true,
        exceptionFactory: validationExceptionFactory as never,
      }),
    )
    items: SettingItemDto[],
  ) {
    // CR-048: thiết lập toàn hệ thống áp cho mọi chi nhánh → cần quyền sửa thiết lập ở mọi chi nhánh.
    if (!a.isOwner && items.some((i) => i.scope === 'SYSTEM'))
      await this.perms.assertBranchScope(this.pool, a, 'platform.settings.update', null)
    if (!a.isOwner)
      for (const b of new Set(
        items.filter((i) => i.scope === 'BRANCH' && i.branchId !== a.branchId).map((i) => i.branchId!),
      )) {
        const acc = await this.perms.branchAccess(this.pool, a.userId, b, false)
        if (!acc.permissions.has('platform.settings.update'))
          throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền sửa thiết lập chi nhánh này', {
            branchId: b,
          })
      }
    return { items: await withTx(this.pool, (tx) => this.settings.update(tx, a, items)), nextCursor: null }
  }
}
