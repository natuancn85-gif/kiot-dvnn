import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator'
import { SYNC_TABLES } from '@kiot/db-schema'
import { type AuthContext, CurrentAuth, IsUuidStr, RequirePermission, UuidPipe } from '../platform'
import { OfflineInvoiceDto } from '../sales'
import { CatalogSyncService } from './catalog-sync.service'
import { OfflineInvoicesService } from './offline-invoices.service'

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

class OfflineBatchBody {
  @ApiProperty({
    type: [OfflineInvoiceDto],
    description:
      'Theo deviceSeq tăng dần; ≤ 50 hóa đơn / lần. Kiểm từng hóa đơn — hóa đơn hỏng không chặn hóa đơn sau.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @IsObject({ each: true })
  items!: OfflineInvoiceDto[]
}
class OfflineRescueBody extends OfflineBatchBody {
  @ApiProperty({ description: 'Máy bán ghi trong file dự phòng' }) @IsUuidStr() deviceId!: string
}
const ISSUE_KINDS = ['ERROR', 'REVIEW', 'CLOCK_SUSPECT', 'CUSTOMER_MERGED'] as const
class IssuesQuery {
  @ApiPropertyOptional({ enum: ISSUE_KINDS }) @IsOptional() @IsIn(ISSUE_KINDS) kind?: string
  @ApiPropertyOptional({ enum: ['OPEN', 'RESOLVED'] })
  @IsOptional()
  @IsIn(['OPEN', 'RESOLVED'])
  status?: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) cursor?: string
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{1,3}$/) limit?: string
}
class OfflineIssueResolveBody {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) note!: string
}

/** Đồng bộ danh mục xuống máy bán (12 §6.5). Hóa đơn offline (S19) thêm vào đây. */
@ApiTags('sync')
@ApiBearerAuth()
@Controller('api/v1/sync')
export class SyncController {
  constructor(
    private readonly catalog: CatalogSyncService,
    private readonly offline: OfflineInvoicesService,
  ) {}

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

  /** Hóa đơn offline (S19): Idempotency-Key = clientUuid của từng hóa đơn. */
  @Post('offline-invoices')
  @RequirePermission('sales.invoice.create')
  @HttpCode(200)
  receive(@CurrentAuth() a: AuthContext, @Body() b: OfflineBatchBody) {
    return this.offline.receive(a, b.items)
  }

  /** TM1: nhập file dự phòng hóa đơn chờ gửi của máy bán hỏng / bị xóa dữ liệu (trang quản lý › Hóa đơn offline). */
  @Post('offline-invoices/rescue')
  @RequirePermission('sync.offline_issue.manage')
  @HttpCode(200)
  rescue(@CurrentAuth() a: AuthContext, @Body() b: OfflineRescueBody) {
    return this.offline.rescue(a, b.deviceId, b.items)
  }

  @Get('offline-issues')
  @RequirePermission('sync.offline_issue.manage')
  issues(@CurrentAuth() a: AuthContext, @Query() q: IssuesQuery) {
    return this.offline.listIssues(a, {
      kind: q.kind,
      status: q.status,
      cursor: q.cursor,
      ...(q.limit ? { limit: Number.parseInt(q.limit, 10) } : {}),
    })
  }

  @Post('offline-issues/:id/resolve')
  @RequirePermission('sync.offline_issue.manage')
  @HttpCode(200)
  resolve(
    @CurrentAuth() a: AuthContext,
    @Param('id', UuidPipe) id: string,
    @Body() b: OfflineIssueResolveBody,
  ) {
    return this.offline.resolveIssue(a, id, b.note)
  }
}
