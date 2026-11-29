import { Controller, Get, Inject } from '@nestjs/common'
import { ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { DB_POOL, type DbPool } from '../db.provider'
import { Public } from '../modules/platform'

@ApiTags('Hệ thống')
@Public()
@Controller()
export class HealthController {
  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}

  @Get('health')
  @ApiOkResponse({ description: 'Trạng thái máy chủ và CSDL' })
  async health(): Promise<{ status: 'ok' | 'degraded'; db: boolean; time: string }> {
    let db = false
    try {
      await this.pool.query('SELECT 1')
      db = true
    } catch {
      db = false
    }
    return { status: db ? 'ok' : 'degraded', db, time: new Date().toISOString() }
  }

  @Get('api/v1/time')
  @ApiOkResponse({ description: 'Giờ máy chủ (máy bán đo lệch đồng hồ — 12 §6.3)' })
  time(): { serverTime: string } {
    return { serverTime: new Date().toISOString() }
  }
}
