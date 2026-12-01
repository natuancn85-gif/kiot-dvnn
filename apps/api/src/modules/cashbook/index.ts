/** Giao diện công khai của module cashbook (S08). Module khác CHỈ import từ file này. */
export { CashbookModule } from './cashbook.module'
/** FundsService cài FundResolver của posting-engine: cashFund(tx, branchId), fundFor(tx, method, accountId, branchId). */
export { FundsService, ensureCashFund, type FundDto, type VoucherTypeDto } from './funds.service'
export { CashDocsService, type CashDocInput } from './cash-docs.service'
export { debtSign, type AllocationInput, type AllocationMode } from './handlers'
