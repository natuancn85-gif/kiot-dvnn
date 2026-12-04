/** Giao diện công khai của module accounting (CR-037). Module khác CHỈ import từ file này. */
export { AccountingModule } from './accounting.module'
export {
  TaxService,
  BOOKS,
  BOOK_TITLES,
  type BookCode,
  type TaxProfileDto,
  type DeclarationDto,
} from './tax.service'
export {
  EInvoiceService,
  MAX_ATTEMPTS,
  type EInvoiceAccountDto,
  type EInvoiceDocDto,
  type IssueOutcome,
} from './einvoice.service'
export {
  PROVIDERS,
  ProviderError,
  type EInvoiceProvider,
  type EInvoicePayload,
  type ProviderInfo,
} from './einvoice/providers'
