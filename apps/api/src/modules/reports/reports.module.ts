import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'
import { TaxBooksQuery } from './tax-books.query'

/** Báo cáo (S17, đặc tả 10): chỉ đọc — Tổng quan, Cuối ngày, Chứng từ đã hủy, Bán hàng. */
@Module({
  imports: [PlatformModule],
  controllers: [ReportsController],
  providers: [ReportsService, TaxBooksQuery],
  exports: [ReportsService, TaxBooksQuery],
})
export class ReportsModule {}
