import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common'
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger'
import { IsBoolean, IsOptional } from 'class-validator'
import { DomainError } from '@kiot/contracts'
import type { AuthContext } from '../auth/context'
import { CurrentAuth } from '../auth/decorators'
import { InvariantsService, NIGHTLY_REPLAY_SAMPLE } from './invariants.service'

class RunInvariantsBody {
  @ApiPropertyOptional({
    description: 'true: chạy lại toàn bộ sổ kho (chậm); mặc định lấy mẫu 200 cặp hàng × chi nhánh',
  })
  @IsOptional()
  @IsBoolean()
  full?: boolean
}

const ownerOnly = (a: AuthContext) => {
  if (!a.isOwner) throw new DomainError('PERMISSION_DENIED', 'Chỉ Chủ cửa hàng xem / chạy kiểm tra số liệu')
}

/** Kiểm tra số liệu (bất biến) — S18. Chỉ Chủ cửa hàng. */
@ApiTags('admin/invariants')
@ApiBearerAuth()
@Controller('api/v1/admin/invariants')
export class InvariantsController {
  constructor(private readonly svc: InvariantsService) {}

  @Get('last-run')
  async lastRun(@CurrentAuth() a: AuthContext) {
    ownerOnly(a)
    return { run: await this.svc.lastRun() }
  }

  /** Bắt đầu kiểm (chạy nền) → trả lần kiểm (RUNNING); xem kết quả ở last-run. */
  @Post('run')
  @HttpCode(202)
  async run(@CurrentAuth() a: AuthContext, @Body() b: RunInvariantsBody) {
    ownerOnly(a)
    const { run } = await this.svc.start('MANUAL', {
      startedBy: a.userId,
      ...(b.full ? {} : { replaySample: NIGHTLY_REPLAY_SAMPLE }),
    })
    return { run }
  }
}
