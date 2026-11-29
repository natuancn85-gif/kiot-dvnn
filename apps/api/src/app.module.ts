import { Module } from '@nestjs/common'
import { DbModule } from './db.module'
import { HealthController } from './health/health.controller'
import { CashbookModule } from './modules/cashbook'
import { CatalogModule } from './modules/catalog'
import { PartnersModule } from './modules/partners'
import { PurchasingModule } from './modules/purchasing'
import { PlatformModule } from './modules/platform'

@Module({
  imports: [DbModule, PlatformModule, CatalogModule, PartnersModule, CashbookModule, PurchasingModule],
  controllers: [HealthController],
})
export class AppModule {}
