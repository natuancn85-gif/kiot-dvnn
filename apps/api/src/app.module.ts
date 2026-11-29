import { Module } from '@nestjs/common'
import { DbModule } from './db.module'
import { HealthController } from './health/health.controller'
import { CatalogModule } from './modules/catalog'
import { PlatformModule } from './modules/platform'

@Module({
  imports: [DbModule, PlatformModule, CatalogModule],
  controllers: [HealthController],
})
export class AppModule {}
