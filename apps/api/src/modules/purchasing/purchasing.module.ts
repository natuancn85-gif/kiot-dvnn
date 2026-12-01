import { Module } from '@nestjs/common'
import { CashbookModule } from '../cashbook'
import { CatalogModule } from '../catalog'
import { PlatformModule } from '../platform'
import { CostTypesService } from './cost-types.service'
import { PurchasingController } from './purchasing.controller'
import { PurchaseReceiptsService } from './receipts.service'
import { PurchaseReturnsService } from './returns.service'

/** Nhập hàng (S09): phiếu nhập, chi phí nhập; cài nguồn "giá nhập cuối" cho bảng giá. */
@Module({
  imports: [PlatformModule, CatalogModule, CashbookModule],
  controllers: [PurchasingController],
  providers: [PurchaseReceiptsService, CostTypesService, PurchaseReturnsService],
  exports: [PurchaseReceiptsService],
})
export class PurchasingModule {}
