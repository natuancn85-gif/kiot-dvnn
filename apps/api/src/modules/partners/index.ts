/** Giao diện công khai của module partners. Module khác CHỈ import từ file này. */
export { PartnersModule } from './partners.module'
export { PartnerDirectory, type PartnerInfo } from './partner-directory'
export { SuppliersService, type SupplierDto, type SupplierInput } from './suppliers.service'
export { CustomersService, type CustomerDto, type CustomerInput, normPhone } from './customers.service'
export { CustomerQuery, type CustomerForSale, type DebtLimitCheck } from './customer.query'
export {
  CustomerGroupsService,
  matches as groupConditionMatches,
  type GroupCondition,
  type GroupDto,
} from './customer-groups.service'
export { canSeePhone, maskPhone } from './phone-mask'
