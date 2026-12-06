/** Kiểu dữ liệu trả về của API bán hàng (S11, S13) dùng ở màn hình web. Số tiền / SL dạng CHUỖI. */
export interface InvoiceListItem {
  id: string
  code: string
  status: string
  txnTime: string
  customer: { id: string; code: string; name: string } | null
  totalGoods: string
  discount: string
  total: string
  paid: string
  debt: string
  soldBy: string
  soldByName: string | null
  source: string
  editedFromCode: string | null
  /** Vòng 5 (KV-028): mã phiếu trả hàng của hóa đơn (nối bằng dấu phẩy). */
  returnCodes: string | null
  /** Vòng 7 (KV-026): chi nhánh của hóa đơn (lọc nhiều chi nhánh). */
  branchId?: string
  branchName?: string | null
}
export interface InvoiceDetail {
  id: string
  code: string
  status: string
  txnTime: string
  customer: { id: string; code: string; name: string; phone: string | null } | null
  branchId: string
  promotions: { id: string; code: string; name: string }[]
  pointsEarned: string
  pointsUsed: string
  soldBy: string
  soldByName: string | null
  cashierName: string | null
  saleChannelId: string | null
  saleChannelName: string | null
  orderId: string | null
  returns: { id: string; code: string; status: string }[]
  taxMode: string
  note: string | null
  source: string
  eInvoiceStatus: string
  editedFromCode: string | null
  replaces: { id: string; code: string } | null
  replacedBy: { id: string; code: string } | null
  cancelledAt: string | null
  cancelReason: string | null
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    preTaxTotal: string
    vatTotal: string
    grossTotal: string
    surchargeTotal: string
    cashRounding: string
    total: string
    paid: string
    debt: string
    customerGiven: string | null
    change: string
  }
  lines: {
    id: string
    lineNo: number
    productCode: string
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    lineDiscount: string
    grossAmount: string
    qtyReturned: string
    unitCost?: string
    /** CR-035: Serial/IMEI đã bán ở dòng. */
    serials?: string[] | null
    components: { code: string; name: string; qtyBase: string }[]
  }[]
  surcharges: { name: string; amount: string }[]
  payments: { method: string; amount: string }[]
  vouchers: {
    id: string
    code: string
    method: string
    amount: string
    txnTime: string
    isReversal: boolean
  }[]
}
export interface Returnable {
  invoice: {
    id: string
    code: string
    status: string
    txnTime: string
    customer: { id: string; code: string; name: string; phone: string | null } | null
    taxMode: string
  }
  lines: {
    invoiceLineId: string
    lineNo: number
    productId: string
    code: string
    name: string
    unitName: string
    qty: string
    qtyReturned: string
    remaining: string
    netUnitPrice: string
    refundIfAll: string
  }[]
  surcharges: { surchargeTypeId: string; name: string; amount: string; refundable: boolean }[]
  warnings: { code: string; message: string }[]
}
export interface ReturnQuote {
  lines: {
    invoiceLineId: string | null
    productId: string
    qty: string
    refundGross: string
    isFinal: boolean
  }[]
  totals: {
    totalReturn: string
    returnFee: string
    discount: string
    surchargeRefund: string
    payable: string
  }
  /** CR-057: tiền tối đa được chi ra cho khách (khách còn nợ → trừ nợ trước). */
  maxCashRefund?: string
  exchange: { payable: string; total: string } | null
  difference: string | null
  warnings: { code: string; message: string }[]
}
export interface ReturnListItem {
  id: string
  code: string
  status: string
  type: string
  txnTime: string
  invoice: { id: string; code: string } | null
  customer: { id: string; name: string } | null
  totalReturn: string
  /** H10 (KV-060): giảm giá, phí trả hàng, cần trả khách, người tạo / nhận trả. */
  returnFee?: string
  discount?: string
  payable?: string
  createdByName?: string | null
  receivedByName?: string | null
  refundAmount: string
  debtChange: string
  exchangeInvoice: { id: string; code: string } | null
}
export interface ReturnDetail {
  id: string
  code: string
  status: string
  type: string
  txnTime: string
  invoice: { id: string; code: string } | null
  customer: { id: string; code: string; name: string } | null
  exchangeInvoice: { id: string; code: string } | null
  branchId: string
  createdByName: string | null
  receivedByName: string | null
  note: string | null
  cancelledAt: string | null
  cancelReason: string | null
  totals: {
    totalReturn: string
    returnFee: string
    discount: string
    surchargeRefund: string
    refundAmount: string
    debtChange: string
  }
  lines: {
    id: string
    productCode: string
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    refundGross: string
    isFinal: boolean
    serials?: string[] | null
  }[]
  vouchers: {
    id: string
    code: string
    method: string
    amount: string
    txnTime: string
    isReversal: boolean
  }[]
}

export const INVOICE_STATUS: Record<string, string> = { COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy' }
export const RETURN_TYPE: Record<string, string> = {
  BY_INVOICE: 'Theo hóa đơn',
  QUICK: 'Trả nhanh',
  EXCHANGE: 'Đổi hàng',
  DELIVERY_RETURN: 'Chuyển hoàn',
}
export const METHOD: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví',
  QR: 'QR',
  VOUCHER: 'Voucher',
  POINTS: 'Điểm',
  DEPOSIT: 'Tiền cọc',
}

/** Phiếu bàn giao ca (S16) — GET /api/v1/sales/shifts. */
export interface ShiftListItem {
  id: string
  code: string
  userId: string
  userName: string
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  openingCash: string
  expectedCash: string | null
  actualCash: string | null
  difference: string | null
  confirmed: boolean
}
/** GET /api/v1/sales/shifts/:id/summary */
export interface ShiftDetail {
  id: string
  code: string
  branchName: string
  userId: string
  userName: string
  deviceId: string | null
  status: 'OPEN' | 'CLOSED'
  openedAt: string
  closedAt: string | null
  openingCash: string
  expectedCash: string
  actualCash: string | null
  difference: string | null
  differenceReason: string | null
  note: string | null
  confirmedBy: string | null
  confirmedByName: string | null
  totals: { kind: string; method: string; amount: string }[]
  cashIn: string
  cashOut: string
  invoiceCount: number
  invoiceTotal: string
  invoiceDebt: string
  returnCount: number
  returnTotal: string
  cashCounts: { denomination: number; count: number }[]
  cancelledAfterClose: { docType: string; code: string; at: string }[]
  arrivedAfterClose: { docType: string; code: string; at: string }[]
  diffThreshold: string
}
export const SHIFT_KIND: Record<string, string> = {
  SALE: 'Bán hàng',
  RETURN: 'Trả hàng',
  RECEIPT: 'Thu khác',
  PAYMENT: 'Chi',
}
