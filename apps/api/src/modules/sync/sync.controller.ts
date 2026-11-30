import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { SYNC_TABLES } from '@kiot/db-schema'
import { type AuthContext, CurrentAuth, IsUuidStr, UuidPipe } from '../platform'
import { CatalogSyncService } from './catalog-sync.service'

class StartBody {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Trống = máy của phiên đăng nhập' })
  @IsOptional()
  @IsUuidStr()
  deviceId?: string | null
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Mốc cũ (xid8 dạng chuỗi số); trống = tải toàn bộ',
  })
  @IsOptional()
  @Matches(/^\d{1,20}$/)
  fromTxid?: string | null
}
class ChangesQuery {
  @ApiProperty({ enum: SYNC_TABLES }) @IsIn([...SYNC_TABLES]) entity!: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) cursor?: string
  @ApiPropertyOptional({ description: '≤ 1000' }) @IsOptional() @Matches(/^\d{1,4}$/) limit?: string
}

/** Đồng bộ danh mục xuống máy bán (12 §6.5). Hóa đơn offline (S19) thêm vào đây. */
@ApiTags('sync')
@ApiBearerAuth()
@Controller('api/v1/sync')
export class SyncController {
  constructor(private readonly catalog: CatalogSyncService) {}

  @Post('sessions')
  start(@CurrentAuth() a: AuthContext, @Body() b: StartBody) {
    return this.catalog.start(a, b)
  }

  @Get('sessions/:id/changes')
  changes(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string, @Query() q: ChangesQuery) {
    return this.catalog.changes(a, id, {
      entity: q.entity,
      cursor: q.cursor ?? null,
      ...(q.limit ? { limit: Number.parseInt(q.limit, 10) } : {}),
    })
  }

  @Post('sessions/:id/finish')
  @HttpCode(200)
  finish(@CurrentAuth() a: AuthContext, @Param('id', UuidPipe) id: string) {
    return this.catalog.finish(a, id)
  }
}
