/** Giao diện công khai của module purchasing (S09). Module khác CHỈ import từ file này. */
export { PurchasingModule } from './purchasing.module'
export { PurchaseReceiptsService, type ReceiptInput } from './receipts.service'
export { PurchaseQuery, type SupplierReceiptRow } from './purchase.query'
export { computeReceipt, type ReceiptAmounts, type ComputedLine, type ReceiptLineInput } from './calc'
export { purchaseReceiptHandler, type PurchaseDoc } from './handler'
export { PurchaseReturnsService, type PurchaseReturnInput } from './returns.service'
export { purchaseReturnHandler, type PurchaseReturnDoc } from './return.handler'
