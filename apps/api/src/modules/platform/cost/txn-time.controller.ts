/**
 * Đổi thời gian giao dịch (S18 — QĐ-02): chỉ Chủ cửa hàng (quyền platform.txn_time.change không gán được cho vai trò khác).
 * Xem trước: số dòng sổ cần tính lại, tính ngay hay chạy nền, chứng từ bị đổi giá vốn — không ghi gì.
 */
import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsIn, IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import { type PostingEngine, TIME_CHANGE_DOC_TYPES } from '@kiot/posting-engine'
import type { AuthContext } from '../auth/context'
import { ApiIdempotency, CurrentAuth, IdempotencyKey, RequirePermission } from '../auth/decorators'
import { IsUuidStr } from '../common/validation'
import { POSTING_ENGINE } from '../engine/engine.provider'
import { SettingsService } from '../settings/settings.service'
import { assertTxnTimeChangeable } from '../settings/txn-time-lock'

class TxnTimeBody {
  @ApiProperty({ enum: TIME_CHANGE_DOC_TYPES }) @IsIn(TIME_CHANGE_DOC_TYPES) docType!: string
  @ApiProperty() @IsUuidStr() docId!: string
  @ApiProperty({ description: 'Giờ mới (ISO 8601, không ở tương lai)' }) @IsISO8601() newTime!: string
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string
}

class TimeChangeDocDto {
  @ApiProperty() docType!: string
  @ApiProperty() docId!: string
  @ApiProperty() code!: string
}
class TimeChangeInfoDto {
  @ApiProperty() docType!: string
  @ApiProperty() docId!: string
  @ApiProperty() code!: string
  @ApiProperty() oldTime!: string
  @ApiProperty() newTime!: string
  @ApiProperty({ description: 'Số dòng sổ kho cần tính lại' }) rows!: number
  @ApiProperty({ description: 'true: tính lại chạy nền (> 500 dòng)' }) background!: boolean
  @ApiProperty({ type: [TimeChangeDocDto] }) changedDocs!: TimeChangeDocDto[]
  @ApiProperty({ type: [String] }) propagatedBranches!: string[]
}

const parseTime = (s: string): Date => {
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) throw new DomainError('VALIDATION_FAILED', 'Giờ mới không hợp lệ')
  return d
}

@ApiTags('platform/txn-time')
@ApiBearerAuth()
@Controller('api/v1/platform/txn-time')
export class TxnTimeController {
  constructor(
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly settings: SettingsService,
  ) {}

  @Post('preview')
  @RequirePermission('platform.txn_time.change')
  @HttpCode(200)
  async preview(@CurrentAuth() a: AuthContext, @Body() b: TxnTimeBody): Promise<TimeChangeInfoDto> {
    await assertTxnTimeChangeable(this.settings, b.docType)
    return this.engine.previewTxnTime(b.docType, b.docId, parseTime(b.newTime), a.userId)
  }

  @Post('change')
  @RequirePermission('platform.txn_time.change')
  @HttpCode(200)
  @ApiIdempotency()
  async change(
    @CurrentAuth() a: AuthContext,
    @IdempotencyKey() key: string,
    @Body() b: TxnTimeBody,
  ): Promise<TimeChangeInfoDto> {
    await assertTxnTimeChangeable(this.settings, b.docType)
    const r = await this.engine.changeTxnTime(b.docType, b.docId, parseTime(b.newTime), {
      clientUuid: key,
      actorId: a.userId,
      ...(b.reason ? { reason: b.reason } : {}),
    })
    return r.timeChange!
  }
}
