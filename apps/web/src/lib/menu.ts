/** Menu màn hình quản lý (tài liệu 00 §0 — bố cục quen thuộc). Mục ẩn khi không có quyền ở chi nhánh đang chọn. */
export interface MenuItem {
  label: string
  to: string
  perm?: string
}
export interface MenuGroup {
  label: string
  to?: string
  perm?: string
  items?: MenuItem[]
}

export const MAIN_MENU: MenuGroup[] = [
  { label: 'Tổng quan', to: '/', perm: 'report.dashboard.view' },
  {
    label: 'Hàng hóa',
    items: [
      { label: 'Danh sách hàng hóa', to: '/products', perm: 'catalog.product.view' },
      { label: 'Thiết lập giá', to: '/price-books', perm: 'catalog.price_book.view' },
      { label: 'Tồn kho', to: '/inventory/stock', perm: 'inventory.stock.view' },
      { label: 'Thẻ kho', to: '/inventory/stock-card', perm: 'inventory.stock.view' },
      { label: 'Chuyển hàng', to: '/transfers', perm: 'inventory.transfer.view' },
      { label: 'Kiểm kho', to: '/stocktakes', perm: 'inventory.stocktake.view' },
      { label: 'Xuất hủy', to: '/disposals', perm: 'inventory.disposal.view' },
      { label: 'Xuất dùng nội bộ', to: '/internal-issues', perm: 'inventory.internal_issue.view' },
    ],
  },
  // KV-038: nhóm theo việc như người dùng quen (Đơn hàng / Mua hàng / Khách hàng), không gom hết vào "Giao dịch".
  {
    label: 'Đơn hàng',
    items: [
      { label: 'Đặt hàng', to: '/orders', perm: 'sales.order.view' },
      { label: 'Hóa đơn', to: '/invoices', perm: 'sales.invoice.view' },
      { label: 'Trả hàng', to: '/returns', perm: 'sales.return.view' },
      { label: 'Bàn giao ca', to: '/shifts', perm: 'sales.invoice.view' },
    ],
  },
  {
    label: 'Mua hàng',
    items: [
      { label: 'Nhà cung cấp', to: '/suppliers', perm: 'partners.supplier.view' },
      { label: 'Đặt hàng nhập', to: '/purchase-orders', perm: 'purchasing.order.view' },
      { label: 'Nhập hàng', to: '/purchase-receipts', perm: 'purchasing.receipt.view' },
      { label: 'Trả hàng nhập', to: '/purchase-returns', perm: 'purchasing.return.view' },
    ],
  },
  {
    label: 'Khách hàng',
    items: [
      { label: 'Khách hàng', to: '/customers', perm: 'partners.customer.view' },
      { label: 'Nhóm khách hàng', to: '/customer-groups', perm: 'partners.customer.view' },
      { label: 'Khuyến mại', to: '/promotions', perm: 'marketing.promotion.view' },
      { label: 'Voucher', to: '/vouchers', perm: 'marketing.voucher.view' },
    ],
  },
  // NV1 (CR-038): nhân viên theo nghiệp vụ KiotViet.
  {
    label: 'Nhân viên',
    items: [
      { label: 'Nhân viên', to: '/employees', perm: 'hr.employee.view' },
      { label: 'Lịch làm việc', to: '/employees/schedule', perm: 'hr.timekeeping.view' },
      { label: 'Bảng chấm công', to: '/employees/timesheet', perm: 'hr.timekeeping.view' },
      { label: 'Bảng lương', to: '/employees/paysheets', perm: 'hr.paysheet.view' },
      { label: 'Thiết lập hoa hồng', to: '/employees/commission', perm: 'hr.commission.view' },
    ],
  },
  { label: 'Sổ quỹ', to: '/cashbook', perm: 'cashbook.fund.view' },
  {
    label: 'Báo cáo',
    items: [
      {
        label: 'Cuối ngày',
        to: '/reports/end-of-day',
        perm: 'report.end_of_day.sales|report.end_of_day.cash|report.end_of_day.products|report.end_of_day.summary',
      },
      { label: 'Phân tích kinh doanh', to: '/reports/analysis', perm: 'report.sales.time' },
      {
        label: 'Bán hàng',
        to: '/reports/sales',
        perm: 'report.sales.time|report.sales.branch|report.sales.staff|report.product.sales|report.channel.sales',
      },
      { label: 'Hàng hóa (xuất nhập tồn)', to: '/reports/inventory', perm: 'report.product.stock' },
      {
        label: 'Khách hàng',
        to: '/reports/customers',
        perm: 'report.customer.sales|report.customer.debt',
      },
      {
        label: 'Nhà cung cấp',
        to: '/reports/suppliers',
        perm: 'report.supplier.purchase|report.supplier.debt',
      },
      { label: 'Tuổi nợ', to: '/reports/debt', perm: 'report.customer.debt|report.supplier.debt' },
      { label: 'Lợi nhuận', to: '/reports/profit', perm: 'report.sales.profit|report.product.profit' },
      { label: 'Kết quả kinh doanh', to: '/reports/business-result', perm: 'report.finance.view' },
      { label: 'Chứng từ đã hủy', to: '/reports/cancelled', perm: 'report.cancelled.view' },
      {
        label: 'Bán âm kho khi đồng bộ',
        to: '/reports/negative-stock',
        perm: 'inventory.negative_alert.view',
      },
      { label: 'Hóa đơn offline cần xem', to: '/reports/offline-review', perm: 'sync.offline_issue.manage' },
      { label: 'Hóa đơn offline lỗi', to: '/reports/offline-errors', perm: 'sync.offline_issue.manage' },
    ],
  },
  // CR-037: Thuế & Kế toán (như KiotViet — đứng sau Báo cáo).
  {
    label: 'Thuế & Kế toán',
    items: [
      { label: 'Hóa đơn điện tử', to: '/accounting/einvoices', perm: 'accounting.einvoice.view' },
      { label: 'Sổ sách kế toán', to: '/accounting/books', perm: 'accounting.tax.view' },
      { label: 'Tờ khai thuế', to: '/accounting/declarations', perm: 'accounting.tax.view' },
      { label: 'Thiết lập thuế', to: '/accounting/tax-settings', perm: 'accounting.tax.view' },
      { label: 'Kết nối HĐĐT', to: '/accounting/einvoice-accounts', perm: 'accounting.einvoice.view' },
    ],
  },
]

export const SETTINGS_MENU: MenuItem[] = [
  { label: 'Thiết lập cửa hàng', to: '/settings/store', perm: 'platform.settings.update' },
  { label: 'Người dùng', to: '/settings/users', perm: 'platform.user.view' },
  { label: 'Vai trò & quyền', to: '/settings/roles', perm: 'platform.role.view' },
  { label: 'Chi nhánh', to: '/settings/branches', perm: 'platform.branch.view' },
  { label: 'Kho hàng', to: '/settings/warehouses', perm: 'platform.warehouse.view' },
  { label: 'Mẫu in', to: '/settings/print-templates', perm: 'platform.print_template.update' },
  { label: 'Lịch sử thao tác', to: '/settings/audit-logs', perm: 'platform.audit.view' },
]

export function visibleMenu(can: (p: string) => boolean): MenuGroup[] {
  return MAIN_MENU.map((g) => ({ ...g, items: g.items?.filter((i) => !i.perm || can(i.perm)) })).filter(
    (g) => (g.items ? g.items.length > 0 : !g.perm || can(g.perm)),
  )
}
