import { Module } from '@nestjs/common'
import { CashbookModule } from '../cashbook'
import { CatalogModule } from '../catalog'
import { PartnersModule } from '../partners'
import { PlatformModule } from '../platform'
import { InvoicesService } from './invoices.service'
import { SalesAlerts } from './sales-alerts'
import { OfflineInvoiceBuilder } from './offline-invoice.builder'
import { OrdersController } from './orders.controller'
import { OrdersService } from './orders.service'
import { ReturnsService } from './returns.service'
import { SalesController } from './sales.controller'
import { SalesSetupService } from './sales-setup.service'
import { ShiftsService } from './shifts.service'

/** Bán hàng (S11): hóa đơn bán, thu khác, kênh bán. Trả hàng / đổi hàng ở S13. Ca / kết ca ở S16. */
@Module({
  imports: [PlatformModule, CatalogModule, PartnersModule, CashbookModule],
  controllers: [SalesController, OrdersController],
  providers: [
    InvoicesService,
    SalesAlerts,
    OrdersService,
    SalesSetupService,
    ReturnsService,
    ShiftsService,
    OfflineInvoiceBuilder,
  ],
  exports: [
    InvoicesService,
    OrdersService,
    ReturnsService,
    ShiftsService,
    OfflineInvoiceBuilder,
    SalesAlerts,
  ],
})
export class SalesModule {}
