import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { PromotionsController } from './promotions.controller'
import { PromotionsService } from './promotions.service'

/** Khuyến mại + voucher (Gói 2 — CR-020). */
@Module({
  imports: [PlatformModule],
  controllers: [PromotionsController],
  providers: [PromotionsService],
  exports: [PromotionsService],
})
export class PromotionsModule {}
