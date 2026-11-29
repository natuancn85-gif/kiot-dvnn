import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { SuppliersController } from './suppliers.controller'
import { SuppliersService } from './suppliers.service'

/** Đối tác (S08: nhà cung cấp; S10 thêm khách hàng). */
@Module({
  imports: [PlatformModule],
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class PartnersModule {}
