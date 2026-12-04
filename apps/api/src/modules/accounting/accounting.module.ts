import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { ReportsModule } from '../reports'
import { AccountingController } from './accounting.controller'
import { EInvoiceService } from './einvoice.service'
import { TaxService } from './tax.service'

/** Thuế & Kế toán (CR-037): sổ sách hộ kinh doanh, tờ khai thuế, hóa đơn điện tử. */
@Module({
  imports: [PlatformModule, ReportsModule],
  controllers: [AccountingController],
  providers: [TaxService, EInvoiceService],
  exports: [TaxService, EInvoiceService],
})
export class AccountingModule {}
