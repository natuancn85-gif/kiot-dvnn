import { Module } from '@nestjs/common'
import { DbModule } from './db.module'
import { DomainExpiryService } from './health/domain-expiry'
import { HealthController } from './health/health.controller'
import { AccountingModule } from './modules/accounting'
import { CashbookModule } from './modules/cashbook'
import { CatalogModule } from './modules/catalog'
import { HrModule } from './modules/hr'
import { InventoryModule } from './modules/inventory'
import { PartnersModule } from './modules/partners'
import { PromotionsModule } from './modules/promotions'
import { PurchasingModule } from './modules/purchasing'
import { PlatformModule } from './modules/platform'
import { ReportsModule } from './modules/reports'
import { SalesModule } from './modules/sales'
import { SyncModule } from './modules/sync'

@Module({
  imports: [
    DbModule,
    PlatformModule,
    CatalogModule,
    PartnersModule,
    CashbookModule,
    PurchasingModule,
    PromotionsModule,
    SalesModule,
    InventoryModule,
    SyncModule,
    ReportsModule,
    AccountingModule,
    HrModule,
  ],
  controllers: [HealthController],
  providers: [DomainExpiryService],
})
export class AppModule {}
