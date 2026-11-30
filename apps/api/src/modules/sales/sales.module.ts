import { Module } from '@nestjs/common'
import { CashbookModule } from '../cashbook'
import { CatalogModule } from '../catalog'
import { PartnersModule } from '../partners'
import { PlatformModule } from '../platform'
import { InvoicesService } from './invoices.service'
import { ReturnsService } from './returns.service'
import { SalesController } from './sales.controller'
import { SalesSetupService } from './sales-setup.service'

/** Bán hàng (S11): hóa đơn bán, thu khác, kênh bán. Trả hàng / đổi hàng ở S13. */
@Module({
  imports: [PlatformModule, CatalogModule, PartnersModule, CashbookModule],
  controllers: [SalesController],
  providers: [InvoicesService, SalesSetupService, ReturnsService],
  exports: [InvoicesService, ReturnsService],
})
export class SalesModule {}
