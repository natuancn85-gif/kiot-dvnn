/**
 * Khóa quyền GĐ1 (02-api-gd1 mục 11). `platform` dựng cây quyền + vai trò mẫu từ danh sách này.
 *
 * THÊM QUYỀN MỚI (CR-040) — 3 bước, test `permissions.test.ts` bắt nếu thiếu:
 * 1. Thêm khóa vào `PERMISSIONS` dạng `<nhóm>.<thao tác>` (vd. `cashbook.bank_account.manage`).
 * 2. Nhóm mới → thêm 1 dòng vào `PERMISSION_GROUPS` (tên hiện + mục lớn `section`, như cây quyền KiotViet).
 *    Thao tác mới → thêm nhãn vào `PERMISSION_ACTIONS` (hoặc nhãn riêng cho 1 khóa ở `PERMISSION_LABELS`).
 * 3. Kiểm quyền ở API: `@RequirePermission('<khóa>')` (theo chi nhánh đang làm) hoặc `PermissionService.branchAccess`
 *    (từng chi nhánh). Cấp sẵn cho vai trò mặc định bằng migration INSERT INTO role_permissions … (xem 0020).
 */
const expand = (base: string, actions: string[]) => actions.map((a) => `${base}.${a}`)

export const PERMISSIONS = [
  ...expand('platform.user', ['view', 'create', 'update', 'delete', 'permission']),
  ...expand('platform.role', ['view', 'create', 'update', 'delete']),
  ...expand('platform.branch', ['view', 'create', 'update']),
  ...expand('platform.warehouse', ['view', 'create', 'update', 'delete']),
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
  /** Rà bảo mật vòng 3 (CR-047): trả hàng không theo hóa đơn (trả nhanh, hoàn tiền mặt) — tách khỏi trả theo hóa đơn. */
  'sales.return.without_invoice',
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

/** Mục lớn của cây quyền (thứ tự hiện trên màn hình Vai trò / Phân quyền). */
export const PERMISSION_SECTIONS = [
  { key: 'system', label: 'Hệ thống' },
  { key: 'catalog', label: 'Hàng hóa' },
  { key: 'transaction', label: 'Giao dịch' },
  { key: 'pos', label: 'Màn hình bán hàng' },
  { key: 'partners', label: 'Đối tác' },
  { key: 'cashbook', label: 'Sổ quỹ' },
  { key: 'report', label: 'Báo cáo' },
  { key: 'marketing', label: 'Khuyến mại & Voucher' },
  { key: 'hr', label: 'Nhân viên' },
  { key: 'accounting', label: 'Thuế & Kế toán' },
] as const
export type PermissionSection = (typeof PERMISSION_SECTIONS)[number]['key']

/** Nhóm quyền = khóa bỏ phần thao tác cuối (`report.<tên>.view` → nhóm `report.<tên>`). */
export const PERMISSION_GROUPS: Record<string, { label: string; section: PermissionSection }> = {
  'platform.user': { label: 'Người dùng', section: 'system' },
  'platform.role': { label: 'Vai trò', section: 'system' },
  'platform.branch': { label: 'Chi nhánh', section: 'system' },
  'platform.warehouse': { label: 'Kho hàng', section: 'system' },
  'platform.settings': { label: 'Thiết lập', section: 'system' },
  'platform.audit': { label: 'Lịch sử thao tác', section: 'system' },
  'platform.print_template': { label: 'Mẫu in', section: 'system' },
  'platform.period_lock': { label: 'Khóa sổ', section: 'system' },
  'platform.txn_time': { label: 'Thời gian giao dịch', section: 'system' },
  'platform.doc_cancel': { label: 'Hủy chứng từ theo tuổi', section: 'system' },
  'catalog.category': { label: 'Nhóm hàng', section: 'catalog' },
  'catalog.product': { label: 'Hàng hóa', section: 'catalog' },
  'catalog.price_book': { label: 'Thiết lập giá', section: 'catalog' },
  cost: { label: 'Giá vốn', section: 'catalog' },
  'purchasing.price': { label: 'Giá nhập', section: 'catalog' },
  'sales.invoice': { label: 'Hóa đơn', section: 'transaction' },
  'sales.return': { label: 'Trả hàng', section: 'transaction' },
  'sales.order': { label: 'Đặt hàng', section: 'transaction' },
  'purchasing.receipt': { label: 'Nhập hàng', section: 'transaction' },
  'purchasing.return': { label: 'Trả hàng nhập', section: 'transaction' },
  'purchasing.cost_type': { label: 'Chi phí nhập hàng', section: 'transaction' },
  'inventory.transfer': { label: 'Chuyển hàng', section: 'transaction' },
  'inventory.transfer_discrepancy': { label: 'Báo lệch chuyển hàng', section: 'transaction' },
  'inventory.stocktake': { label: 'Kiểm kho', section: 'transaction' },
  'inventory.disposal': { label: 'Xuất hủy', section: 'transaction' },
  'inventory.internal_issue': { label: 'Xuất dùng nội bộ', section: 'transaction' },
  'inventory.negative_alert': { label: 'Cảnh báo bán âm kho', section: 'transaction' },
  'sync.offline_issue': { label: 'Hóa đơn offline cần xử lý', section: 'transaction' },
  'sales.price': { label: 'Giá bán', section: 'pos' },
  'sales.discount': { label: 'Giảm giá', section: 'pos' },
  'sales.price_book': { label: 'Bảng giá', section: 'pos' },
  'sales.seller': { label: 'Người bán', section: 'pos' },
  'sales.other_staff': { label: 'Giao dịch nhân viên khác', section: 'pos' },
  'sales.shift': { label: 'Kết ca', section: 'pos' },
  'sales.settings': { label: 'Thiết lập bán hàng', section: 'pos' },
  'partners.customer': { label: 'Khách hàng', section: 'partners' },
  'partners.customer.debt': { label: 'Công nợ khách', section: 'partners' },
  'partners.customer_group': { label: 'Nhóm khách hàng', section: 'partners' },
  'partners.supplier': { label: 'Nhà cung cấp', section: 'partners' },
  'partners.supplier.debt': { label: 'Công nợ NCC', section: 'partners' },
  'partners.other_branch': { label: 'Đối tác chi nhánh khác', section: 'partners' },
  'cashbook.fund': { label: 'Quỹ tiền', section: 'cashbook' },
  'cashbook.receipt': { label: 'Phiếu thu', section: 'cashbook' },
  'cashbook.payment': { label: 'Phiếu chi', section: 'cashbook' },
  'cashbook.voucher': { label: 'Phiếu thu/chi', section: 'cashbook' },
  'report.dashboard': { label: 'Tổng quan', section: 'report' },
  'report.end_of_day': { label: 'Cuối ngày', section: 'report' },
  'report.cancelled': { label: 'Chứng từ đã hủy', section: 'report' },
  'report.sales': { label: 'Bán hàng', section: 'report' },
  'report.inventory': { label: 'Hàng hóa', section: 'report' },
  'report.debt': { label: 'Công nợ', section: 'report' },
  'report.profit': { label: 'Lợi nhuận', section: 'report' },
  'marketing.promotion': { label: 'Khuyến mại', section: 'marketing' },
  'marketing.voucher': { label: 'Voucher', section: 'marketing' },
  'hr.employee': { label: 'Hồ sơ nhân viên', section: 'hr' },
  'hr.timekeeping': { label: 'Lịch làm việc & chấm công', section: 'hr' },
  'hr.paysheet': { label: 'Bảng lương', section: 'hr' },
  'hr.commission': { label: 'Hoa hồng', section: 'hr' },
  'accounting.tax': { label: 'Thuế & sổ sách kế toán', section: 'accounting' },
  'accounting.einvoice': { label: 'Hóa đơn điện tử', section: 'accounting' },
}

/** Nhãn thao tác (phần cuối khóa). */
export const PERMISSION_ACTIONS: Record<string, string> = {
  view: 'Xem DS',
  create: 'Thêm mới',
  update: 'Cập nhật',
  delete: 'Xóa',
  permission: 'Phân quyền',
  manage: 'Quản lý',
  import: 'Import',
  export: 'Xuất file',
  print_label: 'In tem',
  pay: 'Thanh toán',
  adjust: 'Điều chỉnh',
  cancel: 'Hủy',
  complete: 'Hoàn thành',
  merge: 'Gộp phiếu',
  receive: 'Nhận hàng',
  resolve: 'Xử lý',
  reprint: 'In lại',
  change_time: 'Sửa giờ bán khi lập hóa đơn',
  view_others: 'Xem của người khác',
  within_7_days: 'Trong 7 ngày gần nhất',
  any_age: 'Mọi chứng từ (kể cả quá 7 ngày)',
  issue: 'Phát hành',
  config: 'Kết nối nhà cung cấp',
}

/** Nhãn riêng cho 1 khóa (khi nhãn thao tác chung không rõ nghĩa). */
export const PERMISSION_LABELS: Record<string, string> = {
  'cost.view': 'Xem giá vốn',
  'purchasing.price.view': 'Xem giá nhập',
  'sales.price.edit': 'Sửa giá bán',
  'sales.discount.limit': 'Giảm giá',
  'sales.price_book.change': 'Đổi bảng giá',
  'sales.return.without_invoice': 'Trả hàng không theo hóa đơn',
  'sales.seller.change': 'Đổi người bán',
  'sales.other_staff.view': 'Xem giao dịch của nhân viên khác',
  'sales.settings.manage': 'Thay đổi thiết lập',
  'platform.settings.update': 'Thay đổi thiết lập',
  'platform.audit.view': 'Xem lịch sử thao tác',
  'platform.print_template.manage': 'Quản lý mẫu in',
  'platform.period_lock.manage': 'Khóa sổ',
  'platform.txn_time.change': 'Đổi thời gian giao dịch',
  'partners.other_branch.view': 'Xem đối tác của chi nhánh khác',
  'report.dashboard.view': 'Xem',
  'report.end_of_day.view': 'Xem',
  'report.cancelled.view': 'Xem',
  'report.sales.view': 'Xem',
  'report.inventory.view': 'Xem',
  'report.debt.view': 'Xem',
  'report.profit.view': 'Xem',
}

/** Tách khóa thành [nhóm, thao tác]; `report.x.view` → ['report.x', 'view']. */
export function splitPermission(key: string): [string, string] {
  const i = key.lastIndexOf('.')
  return [key.slice(0, i), key.slice(i + 1)]
}

export const permissionLabel = (key: string): string => {
  const [, a] = splitPermission(key)
  return PERMISSION_LABELS[key] ?? PERMISSION_ACTIONS[a] ?? a
}

export const isPermissionKey = (k: string): k is PermissionKey =>
  (PERMISSIONS as readonly string[]).includes(k)
