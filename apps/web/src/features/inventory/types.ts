/** Kiểu dữ liệu màn hình kho (S14) — khớp phản hồi /api/v1/inventory. Số luôn là CHUỖI. */
export interface StockRow {
  productId: string
  code: string
  name: string
  unitName: string
  categoryName: string | null
  status: string
  onHand: string
  reserved: string
  available: string
  chainOnHand: string
  minQty: string | null
  maxQty: string | null
  belowMin: boolean
  aboveMax: boolean
  cost?: string
  value?: string
}
export interface StockBreakdown {
  productId: string
  code: string
  name: string
  unitName: string
  minQty: string | null
  maxQty: string | null
  chainOnHand: string
  branches: {
    branchId: string
    branchName: string
    onHand: string
    reserved: string
    avgCost?: string
    value?: string
    isRecalculating?: boolean
    warehouses: {
      warehouseId: string
      warehouseName: string
      onHand: string
      reserved: string
      available: string
    }[]
  }[]
}
export interface CardRow {
  id: string
  txnTime: string
  docType: string
  docId: string
  docCode: string
  warehouseId: string
  warehouseName: string
  qtyChange: string
  onHandAfter: string
  isReversal: boolean
  partnerType: string | null
  partnerName: string | null
  unitCost?: string
  valueChange?: string
}

export interface StocktakeListItem {
  id: string
  code: string
  status: string
  txnTime: string
  balancedAt: string | null
  isOpening: boolean
  warehouseId: string
  warehouseName: string
  lineCount: number
  totalActual: string
  totalIncrease: string
  totalDecrease: string
  totalDiffValue?: string
  note: string | null
  cancelReason: string | null
  createdByName: string | null
  /** H11 (KV-058). */
  countedByName?: string | null
}
export interface StocktakeLine {
  id: string
  lineNo: number
  productId: string
  productCode: string
  productName: string
  unitName: string
  snapshotQty: string
  currentQty: string | null
  actualQty: string | null
  diffQty: string | null
  countedAt: string | null
  countedByName: string | null
  hasInterleavedDocs: boolean
  unitCost?: string
  diffValue?: string | null
  openingUnitCost?: string | null
}
export interface StocktakeDetail extends Omit<StocktakeListItem, 'lineCount'> {
  countAll: boolean
  draftRev: number
  countedByName: string | null
  mergedFrom: { id: string; code: string }[]
  cancelledAt: string | null
  lines: StocktakeLine[]
}
export interface InterleavedInfo {
  lines: {
    lineId: string
    productId: string
    productCode: string
    productName: string
    countedAt: string
    snapshotQty: string
    currentQty: string
    actualQty: string
    docs: {
      docType: string
      docId: string
      docCode: string
      txnTime: string
      qtyChange: string
      isReversal: boolean
    }[]
  }[]
  blankCount: number
  countAllZeroCount: number
}

export type IssueKind = 'XH' | 'XD'
export interface IssueListItem {
  id: string
  code: string
  status: string
  txnTime: string
  warehouseId: string
  warehouseName: string
  categoryId: string
  categoryName: string
  totalQty: string
  totalValue?: string
  handledByName: string | null
  /** H11 (KV-059). */
  createdByName?: string | null
  relatedDoc: { type: string; id: string; code: string } | null
  note: string | null
}
export interface IssueDetail {
  id: string
  kind: IssueKind
  code: string
  /** S21: gửi lại trong header If-Match khi lưu phiếu tạm. */
  updatedAt: string
  status: string
  txnTime: string
  warehouseId: string
  warehouseName: string
  categoryId: string
  categoryName: string
  handledBy: string | null
  handledByName: string | null
  receiverUserId: string | null
  receiverName: string | null
  createdByName: string | null
  relatedDoc: { type: string; id: string; code: string } | null
  note: string | null
  cancelledAt: string | null
  cancelReason: string | null
  totalValue?: string
  lines: {
    id: string
    lineNo: number
    productId: string
    productCode: string
    productName: string
    unitName: string
    qty: string
    note: string | null
    /** CR-035. */
    isSerialTracked?: boolean
    serials?: string[] | null
    unitCost?: string
    value?: string
  }[]
}
export interface NamedItem {
  id: string
  name: string
  systemCode?: string | null
}
export interface BranchUser {
  id: string
  displayName: string
  username: string
}

/** Loại chứng từ trên thẻ kho → nhãn + màn hình mở chứng từ gốc. */
export const DOC_TYPES: Record<string, { label: string; open: (id: string, code: string) => string }> = {
  HD: { label: 'Bán hàng', open: (_i, c) => `/invoices?q=${encodeURIComponent(c)}` },
  TH: { label: 'Khách trả hàng', open: (_i, c) => `/returns?q=${encodeURIComponent(c)}` },
  PN: { label: 'Nhập hàng', open: (_i, c) => `/purchase-receipts?q=${encodeURIComponent(c)}` },
  THN: { label: 'Trả hàng nhập', open: (_i, c) => `/purchase-returns?q=${encodeURIComponent(c)}` },
  KK: { label: 'Kiểm kho', open: (i) => `/stocktakes/${i}` },
  XH: { label: 'Xuất hủy', open: (i) => `/disposals?open=${i}` },
  XD: { label: 'Xuất dùng nội bộ', open: (i) => `/internal-issues?open=${i}` },
  CH: { label: 'Chuyển hàng', open: (i) => `/transfers?open=${i}` },
  CHN: { label: 'Nhận hàng', open: (i) => `/transfers?open=${i}` },
  SX: { label: 'Sản xuất', open: () => '' },
}
