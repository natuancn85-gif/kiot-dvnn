/**
 * Kiểu dữ liệu TRẢ VỀ của API. Phần gửi lên (body, query) sinh tự động trong generated/schema.ts;
 * phần trả về khai tay ở đây cho tới khi API khai @ApiOkResponse (nợ kỹ thuật ghi ở bàn giao S06).
 * Tiền / SL / giá luôn là chuỗi.
 */
export interface Page<T> {
  items: T[]
  nextCursor: string | null
  /** Vòng 5 (KV-021): tổng số dòng theo bộ lọc — chỉ trang đầu, chỉ ở danh sách có hỗ trợ. */
  total?: number
  /** Vòng 5 (KV-021): dòng tổng (tiền / SL dạng chuỗi) — chỉ trang đầu. */
  sums?: Record<string, string>
}

export interface BranchOfUser {
  id: string
  code: string
  name: string
  status: 'ACTIVE' | 'INACTIVE'
  roleId: string | null
  roleName: string | null
}
export interface LoginResult {
  accessToken: string
  refreshToken: string
  expiresIn: number
  user: { id: string; username: string; displayName: string; isOwner: boolean; twoFactorEnabled: boolean }
  branches: BranchOfUser[]
  device: { id: string; code: string; branchId: string; name: string } | null
}
export interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: number
}
export interface MeDto {
  user: {
    id: string
    username: string
    displayName: string
    phone: string | null
    email: string | null
    isOwner: boolean
    twoFactorEnabled: boolean
  }
  /** S21: Chủ cửa hàng chưa bật 2 lớp mà máy chủ bắt buộc → chỉ dùng được trang Tài khoản. */
  twoFactorRequired?: boolean
  branches: BranchOfUser[]
  branchId: string | null
  deviceId: string | null
  permissions: string[]
}

export interface BranchRoleDto {
  branchId: string
  branchName: string
  roleId: string
  roleName: string
  overrides: { key: string; granted: boolean }[]
}
export interface UserDto {
  id: string
  username: string
  displayName: string
  phone: string | null
  email: string | null
  status: 'ACTIVE' | 'INACTIVE'
  isOwner: boolean
  twoFactorEnabled: boolean
  branchRoles: BranchRoleDto[]
}
export interface UserDetailDto extends UserDto {
  accessWindows: { weekday: number; startTime: string; endTime: string }[]
  productGroupIds: string[]
  customerStaffIds: string[]
}
export interface RoleDto {
  id: string
  name: string
  isSystem: boolean
  permissions: string[]
  userCount: number
}
/** 1 ô quyền trong ma trận (CR-050): `label` = câu đầy đủ, `short` = chữ trong ô, `column` = cột Xem / Tạo / … */
export interface PermissionNode {
  key: string
  label: string
  short: string
  column: 'view' | 'create' | 'update' | 'delete' | 'other'
  ownerOnly: boolean
}
/** 1 dòng của ma trận quyền (như KiotViet): mục lớn → thẻ (`card`) → nhóm. Mục `other_tab` = tab "Phân quyền khác". */
export interface PermissionGroup {
  group: string
  label: string
  section: string
  sectionLabel: string
  card: string
  hint?: string
  /** Tên cột thứ 4: "Xóa" hoặc "Hủy". */
  deleteLabel: string
  /** Nhóm 1 dòng không chia cột (vd. Tổng quan, Thiết lập). */
  flat: boolean
  permissions: PermissionNode[]
}
export interface BranchDto {
  id: string
  code: string
  name: string
  phone: string | null
  address: string | null
  area: string | null
  ward: string | null
  pickupAddress: string | null
  status: 'ACTIVE' | 'INACTIVE'
  lockDate: string | null
}
export interface WarehouseDto {
  id: string
  branchId: string
  code: string
  name: string
  allowsDirectSale: boolean
  isDefault: boolean
  status: 'ACTIVE' | 'INACTIVE'
}
export interface DeviceDto {
  id: string
  code: string
  branchId: string
  name: string
  status: 'ACTIVE' | 'REVOKED'
  lastSeenAt: string | null
  lastClockOffsetMs: string | null
  lastDeviceSeq: string
}
export interface SettingDto {
  key: string
  scope: 'SYSTEM' | 'BRANCH'
  branchId: string | null
  value: unknown
  isDefault: boolean
}
export interface AuditLogDto {
  id: string
  at: string
  userId: string | null
  userName: string | null
  /** CR-040 */
  username: string | null
  branchId: string | null
  /** CR-040 */
  branchName: string | null
  deviceId: string | null
  ip: string | null
  module: string
  action: string
  entityType: string
  entityId: string | null
  entityCode: string | null
  before: unknown
  after: unknown
}
export interface NotificationDto {
  id: string
  template: string
  data: Record<string, unknown>
  branchId: string | null
  createdAt: string
  readAt: string | null
}
export interface PrintTemplateDto {
  id: string
  docType: string
  name: string
  paperSize: string
  html: string
  isDefault: boolean
  branchId: string | null
}

// ───────────── catalog (S07) ─────────────
export interface CategoryNode {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
  productCount: number
  children: CategoryNode[]
}
export interface NamedDto {
  id: string
  name: string
}
export interface UnitDto {
  id: string
  code: string
  unitName: string
  conversionValue: string
  basePrice: string
  barcode: string | null
  status: string
}
export interface ProductDto {
  id: string
  code: string
  /** Vòng 5 (KV-020): thời gian tạo hàng. */
  createdAt: string
  barcode: string | null
  name: string
  fullName: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  categoryId: string
  categoryName: string
  brandId: string | null
  brandName: string | null
  masterProductId: string | null
  masterUnitId: string | null
  unitName: string
  conversionValue: string
  basePrice: string
  weight: string | null
  allowsSale: boolean
  isRewardPoint: boolean
  allowFractionQty?: boolean
  isLotTracked: boolean
  lotRequired: boolean
  isSerialTracked: boolean
  serialRequired: boolean
  vatRateSale: string | null
  vatRatePurchase: string | null
  vatCategorySale: string | null
  applyTaxReduction: boolean
  minQty: string | null
  maxQty: string | null
  description: string | null
  /** Ảnh đại diện (Gói 1). */
  imageUrl: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  units: UnitDto[]
  attributes: { name: string; value: string }[]
  barcodes: string[]
  inactiveBranchIds: string[]
  shelfIds: string[]
  /** Gói 4: thành phần combo. */
  components: {
    productId: string
    code: string
    name: string
    unitName: string
    quantity: string
    basePrice: string
  }[]
  onHand?: string
  cost?: string
}
export interface ProductLookupDto {
  id: string
  code: string
  name: string
  fullName: string
  type: 'GOODS' | 'SERVICE' | 'COMBO'
  unitName: string
  conversionValue: string
  baseProductId: string
  basePrice: string
  vatRateSale: string | null
  vatRatePurchase: string | null
  activeInBranch: boolean
  allowsSale: boolean
  /** CR-035: hàng theo dõi Serial/IMEI. */
  isSerialTracked?: boolean
  serialRequired?: boolean
}
export interface StockRowDto {
  branchId: string
  branchName: string
  warehouseId: string
  warehouseName: string
  onHand: string
  reserved: string
  /** Vòng 6 (KV-031): SL khách đặt chưa giao (đơn vị cơ bản), gắn ở dòng kho đầu của chi nhánh. */
  customerOrdered: string
}
export interface StockCardRowDto {
  id: string
  txnTime: string
  docType: string
  docId: string
  docCode: string
  warehouseId: string
  qtyChange: string
  onHandAfter: string
  isReversal: boolean
  partnerType: string | null
  partnerId: string | null
  /** Vòng 6 (KV-030): tên khách / NCC, giá giao dịch theo đơn vị cơ bản (bán, nhập, trả). */
  partnerName: string | null
  txnPrice: string | null
  unitCost?: string
  valueChange?: string
}
export interface PriceBookDto {
  id: string
  name: string
  startAt: string | null
  endAt: string | null
  status: 'ACTIVE' | 'INACTIVE'
  effective: boolean
  baseSource: 'GENERAL' | 'PRICEBOOK' | 'COST' | 'LAST_PURCHASE' | null
  basePriceBookId: string | null
  formulaLevel: number
  formulaType: 'PERCENT' | 'AMOUNT' | null
  formulaValue: string | null
  rounding: 'NONE' | 'UNIT' | 'TEN' | 'HUNDRED' | 'THOUSAND' | 'TEN_THOUSAND'
  autoUpdate: boolean
  autoAddProducts: boolean
  outsideRule: 'ALLOW_WARN' | 'DENY'
  isUpdating: boolean
  scopes: { type: 'BRANCH' | 'CUSTOMER_GROUP' | 'USER'; id: string }[]
  itemCount: number
}
export interface PriceItemDto {
  productId: string
  code: string
  name: string
  unitName: string
  generalPrice: string
  price: string | null
  cost?: string
  /** H11 (KV-055): tồn chi nhánh đang làm; giá nhập cuối (cần quyền xem giá vốn). */
  onHand?: string
  lastPurchasePrice?: string | null
}
export interface ImportResultDto {
  created: number
  updated: number
  rows: number
}

// ───────────── S08: nhà cung cấp, sổ quỹ, công nợ ─────────────
export interface SupplierDto {
  id: string
  code: string
  branchId: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
  area: string | null
  ward: string | null
  organization: string | null
  taxCode: string | null
  contactName: string | null
  groupId: string | null
  groupName: string | null
  paymentTermsDays: number | null
  note: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  /** Số còn nợ NCC (chuỗi, VNĐ). */
  debt: string
  /** Tiền đã trả chưa phân bổ vào phiếu nhập nào. */
  unallocatedCredit: string
  /** H10 (KV-051): tổng mua (phiếu nhập hoàn thành), tổng mua trừ trả hàng nhập, ngày tạo. */
  totalPurchased: string
  totalNet: string
  createdAt: string
}
export interface SupplierGroupDto {
  id: string
  name: string
}
export interface OpenDebtDocDto {
  docType: string
  docId: string
  code: string
  txnTime: string
  side: 'DEBIT' | 'CREDIT'
  original: string
  remaining: string
  ageDays: number
}
export interface PartnerDebtDto {
  debt: string
  unallocatedCredit: string
  openDocuments: OpenDebtDocDto[]
}
export interface PartnerHistoryRowDto {
  id: string
  txnTime: string
  docType: string
  docId: string
  docCode: string
  amountChange: string
  balanceAfter: string
  isReversal: boolean
}
export interface FundDto {
  id: string
  type: 'CASH' | 'BANK' | 'WALLET'
  branchId: string | null
  name: string
  bankName: string | null
  accountNumber: string | null
  accountName: string | null
  status: 'ACTIVE' | 'INACTIVE'
  branchIds: string[]
  /** CR-041: phạm vi "Toàn hệ thống". */
  allBranches: boolean
  /** CR-041: chỉ người trong userIds (và chủ cửa hàng) thấy / dùng. */
  restrictUsers: boolean
  userIds: string[]
  note: string | null
}
/** CR-041: phiếu chuyển tiền giữa chi nhánh (gửi = phiếu chi, nhận = phiếu thu vào tiền mặt chi nhánh nhận). */
export interface BranchTransferDto {
  id: string
  code: string
  status: 'SENT' | 'RECEIVED' | 'CANCELLED'
  fromBranchId: string
  fromBranchName: string
  toBranchId: string
  toBranchName: string
  fromFundId: string
  fromFundName: string
  toFundId: string | null
  amount: string
  note: string | null
  sendDocId: string
  sendDocCode: string | null
  receiveDocId: string
  receiveDocCode: string | null
  sentBy: string
  sentByName: string | null
  sentAt: string
  receivedBy: string | null
  receivedByName: string | null
  receivedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
}
export interface VoucherTypeDto {
  id: string
  name: string
  direction: 'IN' | 'OUT'
  systemCode: string | null
  defaultBusinessResult: boolean
  status: 'ACTIVE' | 'INACTIVE'
}
export interface CashVoucherDto {
  id: string
  code: string
  direction: 'IN' | 'OUT'
  fundId: string
  branchId: string
  voucherTypeId: string
  voucherTypeName: string
  method: string
  amount: string
  txnTime: string
  partnerType: string | null
  partnerId: string | null
  payerPayeeName: string | null
  businessResult: boolean
  status: string
  sourceDoc: { type: string; id: string; code: string }
  /** Phiếu đảo khi hủy chứng từ: tính số âm trong chiều của phiếu gốc. */
  isReversal: boolean
  reversesVoucherId: string | null
  createdBy: string
  note: string | null
}
export interface CashSummaryDto {
  from: string
  to: string
  opening: string
  totalIn: string
  totalOut: string
  closing: string
}
export interface CashDocDetailDto {
  id: string
  code: string
  docType: 'PT' | 'PC'
  branchId: string
  status: string
  txnTime: string
  fundId: string
  fundName: string
  voucherTypeId: string
  voucherTypeName: string
  method: string
  amount: string
  partnerType: string | null
  partnerId: string | null
  payerPayeeName: string | null
  businessResult: boolean
  allocationMode: string
  allocations: { docType: string; docId: string; amount: string }[]
  note: string | null
  relatedDocType: string | null
  version: number
  replacesDocId: string | null
  replacedByDocId: string | null
  cancelledAt: string | null
  cancelReason: string | null
  createdBy: string
}
export interface PostResultDto {
  docId: string
  code: string
  status: string
  version: number
  txnTime: string
  warnings: { code: string; message: string }[]
  /** S21: lưu phiếu tạm (PUT) trả updatedAt mới — gửi lại ở lần lưu sau. */
  updatedAt?: string
}
export interface AllocationPreviewDto {
  allocations: { docType: string; docId: string; code: string; remainingBefore: string; amount: string }[]
  unallocated: string
}

// ───────────── S09: nhập hàng ─────────────
export interface ReceiptTotalsDto {
  totalGoods: string
  discount: string
  supplierCosts: string
  otherCosts: string
  /** Cần trả NCC. */
  totalPayable: string
  paid: string
  /** Tính vào công nợ. */
  debt: string
}
export interface PurchaseReceiptListItemDto {
  id: string
  code: string
  status: 'DRAFT' | 'COMPLETED' | 'CANCELLED'
  txnTime: string
  versionNo: number
  warehouseId: string
  warehouseName: string
  supplier: { id: string; code: string; name: string } | null
  totalGoods: string
  discount: string
  totalPayable: string
  paid: string
  debt: string
  createdByName: string | null
  note: string | null
  /** Vòng 6 (CR-026). */
  supplierInvoiceNo: string | null
}
export interface PurchaseReceiptLineDto {
  id: string
  lineNo: number
  productId: string
  productCode: string
  productName: string
  unitName: string
  conversionValue: string
  qty: string
  baseQty: string
  unitPrice: string
  lineAmount: string
  lineDiscount: string
  lineDiscountRatio: string | null
  allocatedDiscount: string
  allocatedCost: string
  note: string | null
  /** CR-035: hàng theo dõi Serial/IMEI + serial nhập ở dòng. */
  isSerialTracked?: boolean
  serials?: string[] | null
  /** Chỉ khi có quyền xem giá vốn. */
  stockValue?: string
  unitCostIn?: string
}
export interface PurchaseReceiptDto {
  id: string
  code: string
  versionNo: number
  status: 'DRAFT' | 'COMPLETED' | 'CANCELLED'
  txnTime: string
  /** S21: gửi lại trong header If-Match khi lưu phiếu tạm. */
  updatedAt: string
  branchId: string
  warehouseId: string
  warehouseName: string | null
  supplier: { id: string; code: string; name: string } | null
  note: string | null
  receivedBy: string | null
  receivedByName: string | null
  /** Vòng 6 (CR-026): số hóa đơn đầu vào của NCC. */
  supplierInvoiceNo: string | null
  createdBy: string
  createdByName: string | null
  cancelledAt: string | null
  cancelledByName: string | null
  cancelReason: string | null
  discountRatio: string | null
  paidFundId: string | null
  paidMethod: string | null
  totals: ReceiptTotalsDto
  lines: PurchaseReceiptLineDto[]
  costs: {
    costTypeId: string
    code: string
    name: string
    value: string
    valueRatio: string | null
    isSupplierExpense: boolean
    refundable: boolean
  }[]
  payments: {
    id: string
    code: string
    direction: 'IN' | 'OUT'
    fundId: string
    method: string
    amount: string
    txnTime: string
    status: string
    isReversal: boolean
  }[]
}
export interface ReceiptPreviewDto {
  totals: ReceiptTotalsDto
  lines: {
    productId: string
    qty: string
    baseQty: string
    unitPrice: string
    lineAmount: string
    lineDiscount: string
    allocatedDiscount: string
    allocatedCost: string
    stockValue: string
    unitCostIn: string
    currentCost?: string
    expectedCost?: string
  }[]
  costs: { costTypeId: string; value: string; isSupplierExpense: boolean }[]
}
export interface PurchaseCostTypeDto {
  id: string
  code: string
  name: string
  kind: 'SUPPLIER' | 'OTHER'
  value: string | null
  valueRatio: string | null
  autoApply: boolean
  refundable: boolean
  status: 'ACTIVE' | 'INACTIVE'
  sortOrder: number
  branchIds: string[]
}
export interface ReceiptVersionsDto {
  current: number
  items: {
    versionNo: number
    txnTime: string
    replacedAt: string
    replacedByName: string | null
    totalPayable: string
    lineCount: number
  }[]
}

// ───────────── S10: khách hàng ─────────────
export interface CustomerDto {
  id: string
  code: string
  branchId: string
  branchName: string
  name: string
  phone: string | null
  subPhone: string | null
  email: string | null
  birthDate: string | null
  gender: 'MALE' | 'FEMALE' | 'OTHER' | null
  type: 'PERSON' | 'ORGANIZATION'
  organization: string | null
  taxCode: string | null
  idNumber: string | null
  passport: string | null
  address: string | null
  area: string | null
  ward: string | null
  einvoiceInfo: Record<string, string> | null
  ownerUserId: string | null
  ownerName: string | null
  debtLimit: string | null
  debtDaysLimit: number | null
  groupIds: string[]
  groupNames: string[]
  note: string | null
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
  createdAt: string
  debt: string
  unallocatedCredit: string
  points: string
  totalPoints: string
  totalInvoiced: string
  totalNet: string
  invoiceCount: number
  lastPurchaseAt: string | null
  oldestOpenDebtAt: string | null
}
export interface CustomerForSaleDto {
  id: string
  code: string
  name: string
  phone: string | null
  branchId: string
  status: 'ACTIVE' | 'INACTIVE'
  debt: string
  unallocatedCredit: string
  points: string
  debtLimit: string | null
  debtDaysLimit: number | null
  debtDays: number | null
  overDebtLimit: boolean
  overDebtDays: boolean
  groups: { id: string; name: string; discount: string | null; discountRatio: string | null }[]
}
export interface GroupConditionDto {
  field:
    | 'invoiceCount'
    | 'totalNet'
    | 'totalInvoiced'
    | 'debt'
    | 'points'
    | 'totalPoints'
    | 'age'
    | 'birthMonth'
    | 'gender'
    | 'area'
    | 'type'
  op: '>=' | '<=' | '>' | '<' | '=' | '!='
  value: string
}
export interface CustomerGroupDto {
  id: string
  name: string
  discount: string | null
  discountRatio: string | null
  ownerUserId: string | null
  autoUpdate: boolean
  conditions: GroupConditionDto[]
  branchScope: string[] | null
  note: string | null
  memberCount: number
}
export interface GroupMemberDto {
  customerId: string
  code: string
  name: string
  phone: string | null
  branchId: string
  source: 'AUTO' | 'MANUAL'
  removed: boolean
}
export interface DebtAgingRowDto {
  partnerId: string
  code: string
  name: string
  d0_30: string
  d31_60: string
  d61_90: string
  d90p: string
  unallocatedCredit: string
  total: string
}

// ───────────── Gói 2 — khuyến mại + voucher (CR-020) ─────────────
export type PromotionKind = 'INVOICE_DISCOUNT' | 'INVOICE_GIFT' | 'PRODUCT_DISCOUNT' | 'BUY_GET'
export interface PromotionRulesDto {
  tiers?: {
    minTotal: string
    discount?: string | null
    discountRatio?: string | null
    gifts?: { productId: string; qty: string }[]
  }[]
  items?: {
    productId?: string | null
    categoryId?: string | null
    minQty?: string | null
    discount?: string | null
    discountRatio?: string | null
    salePrice?: string | null
  }[]
  buyGet?: { buyProductId: string; buyQty: string; giftProductId: string; giftQty: string }[]
}
export interface PromotionDto {
  id: string
  code: string
  name: string
  kind: PromotionKind
  status: 'ACTIVE' | 'INACTIVE'
  startAt: string | null
  endAt: string | null
  branchIds: string[] | null
  customerGroupIds: string[] | null
  rules: PromotionRulesDto
  note: string | null
  updatedAt: string
}
export interface VoucherCampaignDto {
  id: string
  code: string
  name: string
  value: string
  minInvoiceTotal: string
  startAt: string | null
  endAt: string | null
  branchIds: string[] | null
  status: 'ACTIVE' | 'INACTIVE'
  note: string | null
  issued: number
  used: number
}
export interface VoucherDto {
  id: string
  code: string
  status: 'ISSUED' | 'USED' | 'CANCELLED'
  createdAt: string
  usedAt: string | null
  usedInvoiceCode: string | null
}

/** Gói 5 (CR-023): phiếu đặt hàng — GET /api/v1/sales/orders. state DELIVERING = đã giao một phần. */
export interface OrderSummaryDto {
  id: string
  code: string
  branchId: string
  status: 'OPEN' | 'COMPLETED' | 'CANCELLED'
  state: 'OPEN' | 'DELIVERING' | 'COMPLETED' | 'CANCELLED'
  txnTime: string
  expectedAt: string | null
  customerId: string | null
  customerName: string | null
  customerCode: string | null
  total: string
  deposit: string
  depositUsed: string
  note: string | null
  createdByName: string | null
  /** H11 (KV-063): SĐT nhận / khách, mã hóa đơn tạo từ phiếu, số ngày chờ (phiếu còn xử lý). */
  phone: string | null
  invoiceCodes: string | null
  waitDays: number | null
}
export interface OrderDetailDto extends OrderSummaryDto {
  warehouseId: string
  priceBookId: string | null
  saleChannelId: string | null
  soldBy: string
  receiverName: string | null
  receiverPhone: string | null
  deliveryAddress: string | null
  totalGoods: string
  lineDiscountTotal: string
  discount: string
  discountRatio: string | null
  depositMethod: string | null
  updatedAt: string
  lines: {
    id: string
    productId: string
    code: string
    name: string
    unitName: string
    qty: string
    unitPrice: string
    lineAmount: string
    lineDiscount: string
    lineDiscountRatio: string | null
    promotionId: string | null
    deliveredQty: string
    note: string | null
  }[]
  invoices: { id: string; code: string; status: string; txnTime: string; total: string; deposit: string }[]
}
