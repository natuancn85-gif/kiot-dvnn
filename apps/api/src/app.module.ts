import { Module } from '@nestjs/common'
import { DbModule } from './db.module'
import { HealthController } from './health/health.controller'
import { PlatformModule } from './modules/platform'

@Module({
  imports: [DbModule, PlatformModule],
  controllers: [HealthController],
})
export class AppModule {}
