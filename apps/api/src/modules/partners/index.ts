/** Giao diện công khai của module partners. Module khác CHỈ import từ file này. */
export { PartnersModule } from './partners.module'
export { PartnerDirectory, type PartnerInfo } from './partner-directory'
export { SuppliersService, type SupplierDto, type SupplierInput } from './suppliers.service'
