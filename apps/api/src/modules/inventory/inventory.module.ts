import { Module } from '@nestjs/common'
import { CatalogModule } from '../catalog'
import { PlatformModule } from '../platform'
import { InventoryController } from './inventory.controller'
import { IssuesService } from './issues.service'
import { StockService } from './stock.service'
import { StocktakesService } from './stocktakes.service'

/** Kho (S14): tồn kho, thẻ kho, kiểm kho, xuất hủy, xuất dùng nội bộ. Chuyển hàng: S15. */
@Module({
  imports: [PlatformModule, CatalogModule],
  controllers: [InventoryController],
  providers: [StockService, StocktakesService, IssuesService],
  exports: [StocktakesService, IssuesService],
})
export class InventoryModule {}
