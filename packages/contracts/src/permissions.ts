/** Khóa quyền GĐ1 (02-api-gd1 mục 11). `platform` dựng cây quyền + vai trò mẫu từ danh sách này. */
const expand = (base: string, actions: string[]) => actions.map((a) => `${base}.${a}`)

export const PERMISSIONS = [
  ...expand('platform.user', ['view', 'create', 'update', 'delete', 'permission']),
  ...expand('platform.role', ['view', 'create', 'update', 'delete']),
  ...expand('platform.branch', ['view', 'create', 'update']),
  ...expand('platform.warehouse', ['view', 'create', 'update', 'delete']),
  'platform.device.manage',
  'platform.settings.update',
  'platform.audit.view',
  'platform.print_template.manage',
  'platform.period_lock.manage',
  'platform.txn_time.change',
  /** Tuổi chứng từ được hủy (QĐ-11, 01 A1): không có 2 quyền này = chỉ chứng từ của mình trong ca/ngày. */
  'platform.doc_cancel.within_7_days',
  'platform.doc_cancel.any_age',
  ...expand('catalog.category', ['view', 'create', 'update', 'delete']),
  ...expand('catalog.product', ['view', 'create', 'update', 'delete', 'import', 'export', 'print_label']),
  ...expand('catalog.price_book', ['view', 'create', 'update', 'delete', 'import', 'export']),
  'cost.view',
  'purchasing.price.view',
  ...expand('partners.supplier', ['view', 'create', 'update', 'delete', 'import', 'export']),
  ...expand('partners.supplier.debt', ['view', 'pay', 'adjust']),
  ...expand('partners.customer', ['view', 'create', 'update', 'delete', 'import', 'export']),
  ...expand('partners.customer.debt', ['view', 'pay', 'adjust']),
  ...expand('partners.customer_group', ['view', 'create', 'update', 'delete']),
  'partners.other_branch.view',
  ...expand('cashbook.fund', ['view', 'manage']),
  'cashbook.receipt.create',
  'cashbook.payment.create',
  ...expand('cashbook.voucher', ['update', 'cancel', 'export']),
  ...expand('purchasing.receipt', ['view', 'create', 'update', 'cancel', 'export']),
  ...expand('purchasing.return', ['view', 'create', 'update', 'cancel']),
  ...expand('purchasing.cost_type', ['view', 'manage']),
  ...expand('inventory.stocktake', ['view', 'create', 'update', 'complete', 'cancel', 'merge']),
  ...expand('inventory.disposal', ['view', 'create', 'update', 'cancel']),
  ...expand('inventory.internal_issue', ['view', 'create', 'update', 'cancel']),
  ...expand('inventory.transfer', ['view', 'create', 'update', 'receive', 'cancel']),
  'inventory.transfer_discrepancy.resolve',
  ...expand('inventory.negative_alert', ['view', 'resolve']),
  ...expand('sales.invoice', ['view', 'create', 'update', 'cancel', 'reprint', 'export']),
  /** KV-003 (chủ dự án chọn 02/12): sửa ngày giờ hóa đơn ngay lúc bán — gán được cho vai trò. */
  'sales.invoice.change_time',
  ...expand('sales.return', ['view', 'create', 'update', 'cancel']),
  // Gói 5 (CR-023): đặt hàng khách + tiền cọc.
  ...expand('sales.order', ['view', 'create', 'update', 'cancel']),
  'sales.price.edit',
  'sales.discount.limit',
  'sales.price_book.change',
  'sales.seller.change',
  'sales.other_staff.view',
  'sales.shift.view_others',
  'sales.settings.manage',
  'sync.offline_issue.manage',
  // Gói 2 (CR-020): khuyến mại, voucher.
  ...expand('marketing.promotion', ['view', 'manage']),
  ...expand('marketing.voucher', ['view', 'manage']),
  // CR-037: Thuế & Kế toán — sổ sách, tờ khai (tax); hóa đơn điện tử (einvoice).
  ...expand('accounting.tax', ['view', 'manage']),
  ...expand('accounting.einvoice', ['view', 'issue', 'config']),
  // NV1 (CR-038): nhân viên — hồ sơ, chấm công (ca / lịch / bảng chấm công), bảng lương, hoa hồng.
  ...expand('hr.employee', ['view', 'manage']),
  ...expand('hr.timekeeping', ['view', 'manage']),
  ...expand('hr.paysheet', ['view', 'manage', 'pay']),
  ...expand('hr.commission', ['view', 'manage']),
  ...expand('report', ['dashboard', 'end_of_day', 'cancelled', 'sales', 'inventory', 'debt', 'profit']).map(
    (k) => `${k}.view`,
  ),
] as const
export type PermissionKey = (typeof PERMISSIONS)[number]

/** Quyền chỉ Chủ cửa hàng có (QĐ-02); không gán được cho vai trò khác. */
export const OWNER_ONLY_PERMISSIONS: readonly string[] = [
  'platform.txn_time.change',
  'platform.period_lock.manage',
]

export const isPermissionKey = (k: string): k is PermissionKey =>
  (PERMISSIONS as readonly string[]).includes(k)
