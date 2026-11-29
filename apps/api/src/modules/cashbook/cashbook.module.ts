import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { CashDocsService } from './cash-docs.service'
import { CashbookController } from './cashbook.controller'
import { FundsService } from './funds.service'

/** Sổ quỹ (S08): quỹ, loại thu/chi, phiếu thu/chi tay, chuyển quỹ, thanh toán / chiết khấu / điều chỉnh công nợ. */
@Module({
  imports: [PlatformModule],
  controllers: [CashbookController],
  providers: [FundsService, CashDocsService],
  exports: [FundsService, CashDocsService],
})
export class CashbookModule {}
