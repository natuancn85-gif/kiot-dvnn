/** Giao diện công khai của module sales (S11). Module khác CHỈ import từ file này. */
export { SalesModule } from './sales.module'
export {
  InvoicesService,
  type InvoiceInput,
  type QuoteResult,
  type SaleLineInput,
  type PaymentInput,
} from './invoices.service'
export {
  OfflineInvoiceBuilder,
  type OfflineInvoiceBody,
  type OfflineLineInput,
  type ReviewReason,
} from './offline-invoice.builder'
export { OfflineInvoiceDto, OfflineInvoiceBodyDto, TempCustomerDto } from './offline-invoice.dto'
export { SalesAlerts, manualDiscountOf } from './sales-alerts'
export { SalesSetupService, type SurchargeTypeDto, type SaleChannelDto } from './sales-setup.service'
export {
  invoiceHandler,
  partnerChange,
  stockInputs,
  type SaleDoc,
  type SaleLine,
  type SalePayment,
} from './invoice.handler'
export {
  OrdersService,
  type OrderInput,
  type OrderSummaryDto,
  type OrderDetailDto,
  type OrderState,
} from './orders.service'
export { orderHandler, type OrderDoc, type OrderLine } from './order.handler'
export { ReturnsService, type ReturnInput, type ReturnLineInput } from './returns.service'
export { returnHandler, type ReturnDoc, type ReturnLine } from './return.handler'
export {
  ShiftsService,
  summarizeVouchers,
  type ShiftDto,
  type ShiftTotalDto,
  type ShiftKind,
  type OpenShiftInput,
  type CloseShiftInput,
} from './shifts.service'
// CR-037: dữ liệu hóa đơn để lập hóa đơn điện tử (module accounting).
export {
  readInvoiceForEInvoice,
  listInvoicesForEInvoice,
  type EInvoiceListRow,
  type EInvoiceSource,
  type EInvoiceSourceLine,
  type EInvoiceBuyer,
} from './einvoice-source'
