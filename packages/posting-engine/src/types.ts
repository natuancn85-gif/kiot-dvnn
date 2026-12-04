/**
 * Kiểu công khai của bộ ghi sổ (hợp đồng tích hợp mục 4.1–4.2).
 * Tiền / SL / giá luôn là Decimal có nhãn (Money, Qty…) — không dùng number.
 */
import type pg from 'pg'
import type {
  DailyMetric,
  DocSource,
  DocType,
  ErrorCode,
  OutboxEvent,
  PartnerType,
  PaymentMethod,
  StockStepKind,
} from '@kiot/contracts'
import type { Decimal, Money, Qty, StockState, UnitCost, Value4 } from '@kiot/domain-core'

/** Kết nối đang mở giao dịch. Module dùng để ghi bảng chứng từ của mình (có thể bọc bằng drizzle). */
export type Tx = pg.PoolClient

/** Loại chứng từ: mã thật (contracts) hoặc loại `TEST_…` chỉ dùng trong test. */
export type EngineDocType = DocType | `TEST_${string}`

export interface HandlerCtx {
  actorId: string
  branchId: string
  source: DocSource
  deviceId?: string
  /** Giờ máy chủ lúc bắt đầu (trước khi khóa). Giờ ghi sổ thật nằm ở Snapshot.txnTime. */
  now: Date
}

// ───────────── Khóa ─────────────
export interface StockKey {
  branchId: string
  warehouseId: string
  productId: string
}
export interface LotKey {
  warehouseId: string
  productId: string
}
export interface SerialKey {
  warehouseId: string
  serialIds: string[]
  expectStatus: string
  setStatus: string
}
export interface PartnerKey {
  type: 'CUSTOMER' | 'SUPPLIER'
  id: string
}
export interface FundKey {
  fundId: string
  branchId: string
}
export interface LockKeys {
  stock: StockKey[]
  lots?: LotKey[]
  serials?: SerialKey[]
  /** Khách lẻ (customer_id NULL): không có ở đây (QĐ-13). */
  partners?: PartnerKey[]
  /** Chỉ khi bật chặn chi vượt tồn quỹ tiền mặt. */
  cashLimitFunds?: FundKey[]
}

// ───────────── Ảnh chụp số dư đã khóa ─────────────
export interface StockBalanceSnap {
  branchId: string
  warehouseId: string
  productId: string
  onHand: Qty
  reserved: Qty
}
export interface PartnerSnap {
  type: 'CUSTOMER' | 'SUPPLIER'
  id: string
  branchId: string
  /** Khách: nợ cần thu (> 0 khách nợ). NCC: nợ cần trả (> 0 cửa hàng nợ NCC). */
  debt: Money
  unallocatedCredit: Money
  points: Decimal
  debtLimit: Money | null
}

export interface Snapshot {
  /** Giờ ghi sổ: lấy SAU khi khóa (đơn điệu theo từng hàng × chi nhánh); hóa đơn offline: giờ bán ước tính. */
  readonly txnTime: Date
  /** Ngày nghiệp vụ của txnTime (Asia/Ho_Chi_Minh). */
  readonly businessDate: string
  stock(warehouseId: string, productId: string): StockBalanceSnap
  cost(branchId: string, productId: string): StockState
  lot(warehouseId: string, productId: string, lotId: string | null): Qty
  partner(type: 'CUSTOMER' | 'SUPPLIER', id: string): PartnerSnap
  /** Chỉ có cho quỹ đã khai trong LockKeys.cashLimitFunds. */
  fundBalance(fundId: string, branchId: string): Money
  /** Thiết lập "Cho phép giao dịch khi hết tồn kho" (CR-032) — checkStockAvailable bỏ qua khi bật. */
  readonly allowNegativeStock: boolean
}

// ───────────── Kế hoạch bút toán ─────────────
export interface PlanStockLine {
  warehouseId: string
  productId: string
  /** + nhập, − xuất (đơn vị cơ bản). */
  qtyChange: Qty
  kind: StockStepKind
  /** v của IN_PRICED / SUPPLIER_RETURN. */
  value?: Value4
  unitCost: UnitCost
  valueChange: Value4
  costAdjustment: Value4
  lotId?: string | null
  serialIds?: string[]
  docLineId: string | null
  reversesMovementId?: string
  partner?: { type: PartnerType; id: string }
}
export interface PlanPartnerLine {
  type: 'CUSTOMER' | 'SUPPLIER'
  partnerId: string
  /** Dương = tăng nợ (khách nợ thêm / cửa hàng nợ NCC thêm). */
  amountChange: Money
  docLineId?: string
  /** Chỉ bộ ghi sổ dùng (hủy): dòng sổ công nợ gốc bị đảo. Dòng đảo không tạo khoản nợ/khoản có mới. */
  reversesEntryId?: string
  /** Chỉ bộ ghi sổ dùng (hủy giữ phiếu): dòng này thuộc chứng từ khác (phiếu thu/chi được giữ lại). */
  asDoc?: { docType: string; docId: string; code: string; time: Date }
  /**
   * Ngày phát sinh gốc của khoản nợ (CR-033 — nợ chuyển từ KiotViet). Chỉ đổi thời điểm của khoản nợ mở (tính số ngày nợ, phân bổ
   * cũ trước); dòng sổ công nợ vẫn ghi giờ chứng từ. Phải ≤ giờ chứng từ.
   */
  openSince?: Date
}
/** Phân bổ chỉ định (vd. phiếu thu chọn trả cho hóa đơn nào). Phần còn lại bộ ghi sổ tự phân bổ: cũ trước. */
export interface PlanAllocation {
  partner: PartnerKey
  creditDocType: string
  creditDocId: string
  debitDocType: string
  debitDocId: string
  amount: Money
}
export interface PartnerRef {
  type: PartnerType
  id: string
  name?: string
}
export interface PlanCashLine {
  fundId: string
  direction: 'IN' | 'OUT'
  amount: Money
  method: PaymentMethod
  /** system_code của cash_voucher_types (SALE, SUPPLIER_PAYMENT, REFUND…). Phải có voucherType hoặc voucherTypeId. */
  voucherType?: string
  /** Loại thu/chi theo id (loại do người dùng tạo, không có system_code) — CR-005. */
  voucherTypeId?: string
  /** Tên người nộp / nhận khi không có đối tác trong hệ thống (CR-005). */
  payerPayeeName?: string
  /** Phiếu dùng luôn mã chứng từ (phiếu thu/chi tay PT/PC) thay vì sinh mã mới — CR-005. Tối đa 1 dòng mỗi chứng từ. */
  useDocCode?: boolean
  partner?: PartnerRef
  affectsPnl: boolean
  note?: string
  /** Chỉ bộ ghi sổ dùng (hủy): phiếu gốc bị đảo. */
  reversesVoucherId?: string
}
export interface PlanPointLine {
  customerId: string
  pointsChange: Decimal
  reason: string
  docLineId?: string
  /** Chỉ bộ ghi sổ dùng (hủy). */
  reversesEntryId?: string
}
/** Chỉ số mua hàng của khách (tổng bán, tổng bán trừ trả, số lần mua) — CR-008. Khách phải có trong lockKeys.partners. */
export interface PlanCustomerSale {
  customerId: string
  invoiced: Money
  net: Money
  count: number
  /** Chỉ bộ ghi sổ dùng (hủy). */
  reversesEntryId?: string
}
/**
 * Bảng dòng chứng từ nhận giá vốn dẫn xuất (cột ⚙) — bộ ghi sổ ghi sau dòng sổ kho, theo docLineId (CR-008, CR-009):
 * - `invoice_lines`: dòng xuất → unit_cost, cost_amount; thành phần combo → invoice_line_components.unit_cost;
 * - `sales_return_lines`: dòng nhập lại → unit_cost; thành phần → sales_return_line_components.unit_cost;
 * - `purchase_return_lines`: dòng trả NCC → unit_cost, value_change, cost_adjustment.
 * - `stocktake_lines` (CR-010): dòng lệch (thừa = nhập, thiếu = xuất) → unit_cost, diff_value (có dấu); đầu phiếu total_diff_value;
 * - `disposal_lines`, `internal_issue_lines` (CR-010): dòng xuất → unit_cost, value; đầu phiếu total_value.
 * - `transfer_lines` (CR-011): dòng gửi chuyển hàng → transfer_price (= giá vốn CN chuyển lúc gửi), value; đầu phiếu total_value.
 */
export const LINE_COST_TABLES = [
  'invoice_lines',
  'sales_return_lines',
  'purchase_return_lines',
  'stocktake_lines',
  'disposal_lines',
  'internal_issue_lines',
  'transfer_lines',
] as const
export type LineCostTable = (typeof LINE_COST_TABLES)[number]

/** Dòng gốc nhận lũy kế "đã trả" (cột ⚙ qty_returned, refunded_*) — CR-009. */
export const LINE_RETURN_TABLES = [
  'invoice_lines',
  'invoice_line_components',
  'purchase_receipt_lines',
] as const
export type LineReturnTable = (typeof LINE_RETURN_TABLES)[number]
export interface PlanLineReturn {
  table: LineReturnTable
  lineId: string
  /** SL trả (đơn vị của dòng gốc; thành phần combo: đơn vị cơ bản). */
  qty: Decimal
  /** Chỉ invoice_lines: tiền hoàn từng cột + điểm trừ lại. */
  gross?: Money
  preTax?: Money
  vat?: Money
  points?: Decimal
  /**
   * SL đã trả mà handler dùng để tính tiền hoàn (đọc trước khi khóa). Khác số trong CSDL lúc ghi → VERSION_CONFLICT
   * (2 phiếu trả cùng dòng song song — lần trả cuối dồn số dư phải tính trên số mới nhất).
   */
  expectQtyReturned?: Decimal
  /** Chỉ bộ ghi sổ dùng (hủy). */
  reversesEntryId?: string
}

export interface PlanMetric {
  metric: DailyMetric
  amount: Decimal
  method?: string
  /** Chỉ bộ ghi sổ dùng (hủy). */
  reversesId?: string
}
/** Cột của daily_product_stats do handler khai (cột kho do bộ ghi sổ tự tính từ dòng sổ kho). */
export const HANDLER_PRODUCT_COLUMNS = [
  'qty_sold',
  'goods_amount',
  'discount_amount',
  'revenue_pre_tax',
  'vat_amount',
  'gross_amount',
  'cogs',
  'qty_returned',
  'return_pre_tax',
  'return_vat',
  'return_cogs',
  'disposal_value',
  'internal_issue_value',
  'stocktake_gain_value',
  'stocktake_loss_value',
] as const
export type HandlerProductColumn = (typeof HANDLER_PRODUCT_COLUMNS)[number]
/** Cột của daily_product_stats bộ ghi sổ tự tính từ sổ kho. */
export const ENGINE_PRODUCT_COLUMNS = [
  'qty_in',
  'value_in',
  'qty_out',
  'value_out',
  'cost_adjustment',
] as const

export interface PlanProductStat {
  productId: string
  column: HandlerProductColumn
  amount: Decimal
  /** Chỉ bộ ghi sổ dùng (hủy). */
  reversesId?: string
}

export interface LedgerPlan {
  stock: PlanStockLine[]
  partner: PlanPartnerLine[]
  allocations: PlanAllocation[]
  cash: PlanCashLine[]
  points: PlanPointLine[]
  metrics: PlanMetric[]
  productStats: PlanProductStat[]
  outbox: OutboxEvent[]
  /** CR-008 */
  customerSales?: PlanCustomerSale[]
  /** CR-008: ghi giá vốn dòng (unit_cost = Σ giá trị xuất ÷ Σ SL, cost_amount) theo docLineId của dòng sổ kho xuất. */
  lineCostTable?: LineCostTable
  /** CR-009: cộng lũy kế "đã trả" vào dòng chứng từ gốc (hủy → trừ lại). */
  lineReturns?: PlanLineReturn[]
}

export const emptyPlan = (): LedgerPlan => ({
  stock: [],
  partner: [],
  allocations: [],
  cash: [],
  points: [],
  metrics: [],
  productStats: [],
  outbox: [],
  customerSales: [],
  lineReturns: [],
})

export interface Violation {
  code: ErrorCode
  message: string
  details?: Record<string, unknown>
}
export interface Warning {
  code: string
  message: string
  details?: Record<string, unknown>
}

/** Thông tin chứng từ đã ghi sổ (bảng posted_documents). */
export interface SavedDocRef {
  docType: string
  docId: string
  code: string
  version: number
  branchId: string
  txnTime: Date
  status: 'POSTED' | 'CANCELLED'
  source: DocSource
  createdBy: string
}

export interface DocumentHandler<TDoc> {
  readonly docType: EngineDocType
  /** Cách đặt mã khi sửa: hóa đơn `.01/.02` (QĐ-08); phiếu nhập giữ mã + tăng phiên bản. */
  readonly replaceCodePolicy?: 'SUFFIX' | 'KEEP_WITH_VERSION'
  validateStatic(doc: TDoc, ctx: HandlerCtx): void
  lockKeys(doc: TDoc): LockKeys
  /** HÀM THUẦN — gọi applyStockStep (qua buildStockLines) trên snapshot đã khóa. */
  buildLedgerPlan(doc: TDoc, snap: Snapshot, ctx: HandlerCtx): LedgerPlan
  /** HÀM THUẦN. */
  checkConstraints(doc: TDoc, plan: LedgerPlan, snap: Snapshot, ctx: HandlerCtx): Violation[]
  /** Ghi bảng chứng từ của module, trong cùng giao dịch. */
  saveDocument(
    tx: Tx,
    doc: TDoc,
    assigned: {
      id: string
      code: string
      version: number
      txnTime: Date
      replacesDocId?: string
      /** S16 (CR-012): ca chứa chứng từ (null = không gắn ca). */
      shiftId?: string | null
    },
  ): Promise<void>
  /** Mã có sẵn (hóa đơn offline HDO-<máy>-<số>); không có → lấy từ CodeProvider. */
  presetCode?(doc: TDoc): string | undefined
  /** Id có sẵn (chứng từ module tự sinh id trước); không có → bộ ghi sổ sinh UUID. */
  presetId?(doc: TDoc): string | undefined
  /** Điều kiện hủy riêng (HĐĐT, tuổi chứng từ…) — kiểm SAU khi khóa. */
  checkCancel?(saved: SavedDocRef, snap: Snapshot, ctx: HandlerCtx): Violation[]
  /** S18: đổi thời gian giao dịch (QĐ-02) — cập nhật cột txn_time của bảng chứng từ module. */
  onTimeChanged?(tx: Tx, saved: SavedDocRef, newTime: Date): Promise<void>
  /** Cập nhật trạng thái chứng từ của module khi bị hủy / bị thay. */
  onCancelled?(
    tx: Tx,
    saved: SavedDocRef,
    info: { at: Date; reason: string; replacedByDocId?: string },
  ): Promise<void>
}

export interface PostMeta {
  clientUuid: string
  actorId: string
  branchId: string
  deviceId?: string
  deviceSeq?: number
  source: DocSource
  /** Chỉ hóa đơn offline: giờ bán ước tính (12 §6.3). */
  txnTime?: Date
  /** S16 (CR-012): bắt buộc có ca đang mở (máy bán + thiết lập shift_required). */
  requireShift?: boolean
  /**
   * CR-044: băm nội dung lệnh gốc (thân HTTP) — lưu vào processed_client_events.body_hash để tầng API so khi gửi lại
   * cùng khóa (chứng từ được dựng lại có thể khác do giá đổi nên request_hash không dùng được).
   */
  bodyHash?: string
}
export interface CancelMeta {
  clientUuid: string
  actorId: string
  reason: string
  /** true: hủy kèm phiếu thu/chi tự động (phiếu đảo mang ngày hủy). false: tiền giữ lại thành khoản có / khoản nợ của đối tác. */
  cancelLinkedVouchers: boolean
  deviceId?: string
}
export interface PostResult {
  docId: string
  code: string
  status: string
  version: number
  txnTime: string
  warnings: Warning[]
  /** S18: kết quả đổi thời gian giao dịch. */
  timeChange?: import('./time-change').TimeChangeInfo
  /** postMany (CR-009): các chứng từ ghi kèm trong cùng giao dịch (vd. hóa đơn đổi hàng). */
  related?: { docType: string; docId: string; code: string }[]
}
