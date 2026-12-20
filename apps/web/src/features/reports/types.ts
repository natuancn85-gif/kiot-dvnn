/** Kiểu dữ liệu báo cáo (S17) — GET /api/v1/reports/*. Tiền / SL dạng chuỗi. */
export interface PeriodSummary {
  revenue: string
  returnValue: string
  netRevenue: string
  invoiceCount: string
  returnCount: string
  cancelledCount: string
  discount: string
  surcharge: string
  cogs?: string
  grossProfit?: string
}
export interface DashboardDto {
  date: string
  /** CR-043: khoảng ngày của biểu đồ / danh sách; custom = người dùng tự chọn (kỳ trước = cùng độ dài liền trước). */
  range: { from: string; to: string; prevFrom: string; prevTo: string; custom: boolean }
  prevPeriod: PeriodSummary | null
  branchIds: string[]
  showCost: boolean
  /** S18: còn tính lại giá vốn chạy nền → giá vốn / lợi nhuận chưa cuối cùng. */
  costRecalculating: boolean
  today: PeriodSummary
  yesterday: PeriodSummary
  month: PeriodSummary
  hourly: { hour: number; revenue: string; netRevenue: string; invoiceCount: string }[]
  daily: { date: string; netRevenue: string }[]
  /** 12/2026: tháng trước theo ngày, theo chi nhánh (khi xem nhiều chi nhánh), theo nhóm hàng, theo cách thanh toán (tháng này). */
  prevDaily: { date: string; netRevenue: string }[]
  byBranch: { branchId: string; name: string; netRevenue: string }[]
  byCategory: { name: string; netRevenue: string }[]
  payments: { method: string; amount: string }[]
  topProducts: { productId: string; code: string; name: string; qty: string; netRevenue: string }[]
  /** KV-042 */
  topCustomers: { customerId: string; code: string; name: string; netRevenue: string }[]
  receivable: { amount: string; customerCount: number }
  alerts: {
    transferDiscrepancies: {
      transferId: string
      code: string
      fromBranchName: string
      toBranchName: string
      note: string
      reportedAt: string
    }[]
    overLimitCustomers: {
      customerId: string
      code: string
      name: string
      branchName: string
      debt: string
      debtLimit: string
    }[]
  }
}
export interface EodSummaryDto {
  costRecalculating: boolean
  date: string
  sales: PeriodSummary & { debtIncrease: string }
  payments: { method: string; amount: string }[]
  cash: {
    in: { method: string; amount: string }[]
    out: { method: string; amount: string }[]
    totalIn: string
    totalOut: string
    net: string
  }
  products: { productCount: string; qtySold: string; qtyReturned: string }
}
export interface EodSalesRow {
  docType: string
  docId: string
  code: string
  kind: 'POSTED' | 'CANCEL'
  at: string
  userName: string | null
  customerName: string
  revenue: string
  returnValue: string
  netRevenue: string
  total: string | null
}
export interface EodProductRow {
  productId: string
  code: string
  name: string
  unitName: string
  qtySold: string
  qtyReturned: string
  netQty: string
  revenue: string
  returnValue: string
  netRevenue: string
  cogs?: string
  grossProfit?: string
}
export interface EodCashRow {
  id: string
  code: string
  direction: 'IN' | 'OUT'
  method: string
  amount: string
  isReversal: boolean
  txnTime: string
  fundName: string
  voucherTypeName: string | null
  payerPayeeName: string | null
  sourceDocCode: string | null
  userName: string | null
}
export interface CancelledDocRow {
  docType: string
  docId: string
  code: string
  branchName: string
  txnTime: string
  originalDate: string
  cancelledAt: string
  cancelDate: string
  cancelledByName: string | null
  createdByName: string | null
  reason: string | null
  replacedByCode: string | null
  value: string | null
}
export interface SalesReportRow {
  key: string
  label: string
  unitName?: string | null
  categoryName?: string | null
  productCount?: string
  qty?: string
  invoiceCount?: string
  returnCount?: string
  /** KV-065: giảm giá hóa đơn (theo ngày / chi nhánh). */
  discount?: string
  revenue: string
  returnValue: string
  netRevenue: string
  cogs?: string
  grossProfit?: string
}

export const METHOD_NAMES: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  QR: 'QR',
  VOUCHER: 'Voucher',
  POINTS: 'Điểm',
  DEPOSIT: 'Tiền cọc',
  COUPON: 'Phiếu giảm giá',
  OTHER: 'Khác',
}
export const DOC_NAMES: Record<string, string> = {
  HD: 'Hóa đơn',
  HDO: 'Hóa đơn offline',
  TH: 'Trả hàng',
  PN: 'Nhập hàng',
  THN: 'Trả hàng nhập',
  CH: 'Chuyển hàng',
  KK: 'Kiểm kho',
  XH: 'Xuất hủy',
  XD: 'Xuất dùng nội bộ',
  PT: 'Phiếu thu',
  PC: 'Phiếu chi',
  CKTT: 'Chiết khấu thanh toán',
  DCN: 'Điều chỉnh công nợ',
}

/** S18: băng báo giá vốn đang được tính lại (sau khi đổi giờ chứng từ / hóa đơn offline đến muộn nhiều dòng). */
export const RECALC_NOTE = 'Đang tính lại giá vốn — số giá vốn, lợi nhuận có thể còn thay đổi trong ít phút.'
