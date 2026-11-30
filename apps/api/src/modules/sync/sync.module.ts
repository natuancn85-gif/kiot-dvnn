import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { CatalogSyncService } from './catalog-sync.service'
import { SyncController } from './sync.controller'

/** Đồng bộ máy bán (S11: danh mục gia tăng; S19: hóa đơn offline). */
@Module({
  imports: [PlatformModule],
  controllers: [SyncController],
  providers: [CatalogSyncService],
  exports: [CatalogSyncService],
})
export class SyncModule {}
