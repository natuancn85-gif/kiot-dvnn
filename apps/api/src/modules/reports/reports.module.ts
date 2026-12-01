import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { ReportsController } from './reports.controller'
import { ReportsService } from './reports.service'

/** Báo cáo (S17, đặc tả 10): chỉ đọc — Tổng quan, Cuối ngày, Chứng từ đã hủy, Bán hàng. */
@Module({
  imports: [PlatformModule],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
