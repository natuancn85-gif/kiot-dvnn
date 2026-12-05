import { Controller, Get, Inject, Res } from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { DB_POOL, type DbPool } from '../db.provider'
import { Public } from '../modules/platform'
import { type ClockStatus, ClockCheckService } from './clock-check'
import { isDraining } from './drain'

@ApiTags('Hệ thống')
@Public()
@Controller()
export class HealthController {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly clock: ClockCheckService,
  ) {}

  @Get('health')
  @ApiOkResponse({ description: 'Trạng thái máy chủ và CSDL (503 khi đang dừng để cập nhật)' })
  async health(
    @Res({ passthrough: true }) res: { status(n: number): unknown },
  ): Promise<{ status: 'ok' | 'degraded' | 'draining'; db: boolean; time: string; clock: ClockStatus }> {
    const clock = this.clock.current()
    if (isDraining()) {
      res.status(503)
      return { status: 'draining', db: false, time: new Date().toISOString(), clock }
    }
    let db = false
    try {
      await this.pool.query('SELECT 1')
      db = true
    } catch {
      db = false
    }
    return { status: db ? 'ok' : 'degraded', db, time: new Date().toISOString(), clock }
  }

  @Get('api/v1/time')
  @ApiOkResponse({ description: 'Giờ máy chủ (máy bán đo lệch đồng hồ — 12 §6.3)' })
  time(): { serverTime: string } {
    return { serverTime: new Date().toISOString() }
  }
}
