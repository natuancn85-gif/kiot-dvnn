import { Module } from '@nestjs/common'
import { PlatformModule } from '../platform'
import { CustomerGroupsService } from './customer-groups.service'
import { CustomersController } from './customers.controller'
import { CustomersService } from './customers.service'
import { SuppliersController } from './suppliers.controller'
import { SuppliersService } from './suppliers.service'

/** Đối tác: nhà cung cấp (S08), khách hàng + nhóm khách (S10). */
@Module({
  imports: [PlatformModule],
  controllers: [SuppliersController, CustomersController],
  providers: [SuppliersService, CustomersService, CustomerGroupsService],
  exports: [SuppliersService, CustomersService, CustomerGroupsService],
})
export class PartnersModule {}
