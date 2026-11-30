import { Module } from '@nestjs/common'
import { CatalogModule } from '../catalog'
import { PlatformModule } from '../platform'
import { InventoryController } from './inventory.controller'
import { IssuesService } from './issues.service'
import { StockService } from './stock.service'
import { StocktakesService } from './stocktakes.service'
import { TransfersService } from './transfers.service'

/** Kho (S14–S15): tồn kho, thẻ kho, kiểm kho, xuất hủy, xuất dùng nội bộ, chuyển hàng + báo lệch. */
@Module({
  imports: [PlatformModule, CatalogModule],
  controllers: [InventoryController],
  providers: [StockService, StocktakesService, IssuesService, TransfersService],
  exports: [StocktakesService, IssuesService, TransfersService],
})
export class InventoryModule {}
