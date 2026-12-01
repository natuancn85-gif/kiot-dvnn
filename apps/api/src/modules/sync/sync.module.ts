import { Module } from '@nestjs/common'
import { PartnersModule } from '../partners'
import { PlatformModule } from '../platform'
import { SalesModule } from '../sales'
import { CatalogSyncService } from './catalog-sync.service'
import { OfflineInvoicesService } from './offline-invoices.service'
import { SyncController } from './sync.controller'

/** Đồng bộ máy bán (S11: danh mục gia tăng; S19: hóa đơn offline). */
@Module({
  imports: [PlatformModule, SalesModule, PartnersModule],
  controllers: [SyncController],
  providers: [CatalogSyncService, OfflineInvoicesService],
  exports: [CatalogSyncService],
})
export class SyncModule {}
