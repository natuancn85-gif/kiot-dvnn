/**
 * Khóa quyền (02-api-gd1 mục 11). CR-050: bộ quyền + bố cục theo màn hình "Sửa phân quyền" của KiotViet —
 * mục lớn (Hàng hóa, Mua hàng…) → thẻ (Hàng hóa, Kho hàng…) → nhóm (Danh sách hàng hóa, Chuyển hàng…) → cột
 * Xem / Tạo / Chỉnh sửa / Xóa (hoặc Hủy) / Khác. Chỉ có quyền cho tính năng app đã có (chủ dự án chốt 05/12).
 *
 * THÊM QUYỀN MỚI — test `permissions.test.ts` bắt nếu thiếu:
 * 1. Thêm khóa vào `PERMISSIONS` dạng `<nhóm>.<thao tác>`.
 * 2. Đặt khóa vào đúng 1 ô của `PERMISSION_LAYOUT` (nhóm + cột + nhãn hiện trên màn hình).
 * 3. Kiểm quyền ở API: `@RequirePermission('<khóa>')` hoặc `PermissionService.branchAccess` (từng chi nhánh).
 *    Cấp sẵn cho vai trò đang dùng bằng migration INSERT INTO role_permissions … (xem 0028).
 */
const expand = (base: string, actions: string[]) => actions.map((a) => `${base}.${a}`)

export const PERMISSIONS = [
  // Tổng quan
  'report.dashboard.view',
  // Hàng hóa
  ...expand('catalog.product', ['view', 'create', 'update', 'delete', 'import', 'export', 'print_label']),
  'cost.view',
  'purchasing.price.view',
  ...expand('catalog.category', ['view', 'create', 'update', 'delete']),
  ...expand('catalog.price_book', ['view', 'create', 'update', 'delete', 'import', 'export']),
  // Kho hàng
  ...expand('inventory.transfer', ['view', 'create', 'update', 'receive', 'cancel', 'copy']),
  'inventory.transfer_discrepancy.resolve',
  ...expand('inventory.stocktake', ['view', 'create', 'update', 'complete', 'cancel', 'merge', 'copy']),
  'inventory.stock.view',
  ...expand('inventory.internal_issue', ['view', 'create', 'update', 'cancel', 'approve']),
  ...expand('inventory.disposal', ['view', 'create', 'update', 'cancel', 'approve']),
  ...expand('inventory.negative_alert', ['view', 'resolve']),
  // Mua hàng
  ...expand('partners.supplier', ['view', 'create', 'update', 'delete', 'import', 'export', 'phone']),
  ...expand('partners.supplier.debt', ['view', 'adjust', 'adjust_cancel', 'pay', 'pay_update', 'pay_cancel']),
  ...expand('purchasing.receipt', ['view', 'create', 'update', 'complete', 'cancel', 'export', 'copy']),
  ...expand('purchasing.cost_type', ['view', 'create', 'update', 'delete']),
  ...expand('purchasing.return', ['view', 'create', 'update', 'cancel']),
  ...expand('purchasing.order', ['view', 'create', 'update', 'cancel']),
  // Đơn hàng
  'sales.stock.view',
  'sales.price.edit',
  'sales.price_book.change',
  'sales.discount.limit',
  'sales.seller.change',
  /** KV-003 (chủ dự án chọn 02/12): sửa ngày giờ hóa đơn ngay lúc bán — gán được cho vai trò. */
  'sales.invoice.change_time',
  ...expand('sales.order', ['view', 'create', 'update', 'cancel']),
  ...expand('sales.invoice', [
    'view',
    'create',
    'update',
    'update_info',
    'cancel',
    'export',
    'copy',
    'reprint',
  ]),
  ...expand('sales.surcharge', ['view', 'create', 'update']),
  ...expand('sales.return', ['view', 'create', 'update', 'cancel', 'reprint']),
  /** Rà bảo mật vòng 3 (CR-047): trả hàng không theo hóa đơn (trả nhanh, hoàn tiền mặt) — tách khỏi trả theo hóa đơn. */
  'sales.return.without_invoice',
  /** CR-054 (rà gian lận): bán nợ / thu thiếu cho khách có hồ sơ — thu ngân mặc định không có. */
  'sales.invoice.debt',
  'sync.offline_issue.manage',
  // Khách hàng
  ...expand('partners.customer', ['view', 'create', 'update', 'delete', 'import', 'export', 'phone']),
  ...expand('partners.customer_group', ['view', 'create', 'update', 'delete']),
  ...expand('partners.customer.debt', ['view', 'adjust', 'adjust_cancel', 'pay', 'pay_update', 'pay_cancel']),
  'partners.points.view',
  'partners.other_branch.view',
  ...expand('marketing.promotion', ['view', 'create', 'update']),
  ...expand('marketing.voucher', ['view', 'create', 'update', 'delete', 'issue']),
  // Sổ quỹ
  'cashbook.fund.view',
  'cashbook.receipt.create',
  'cashbook.payment.create',
  ...expand('cashbook.voucher', ['update', 'cancel', 'export']),
  'sales.shift.view_others',
  ...expand('cashbook.fund', ['create', 'update']),
  // Báo cáo
  ...expand('report.end_of_day', ['sales', 'cash', 'products', 'summary']),
  ...expand('report.sales', ['time', 'profit', 'branch', 'staff']),
  ...expand('report.product', ['sales', 'profit', 'stock']),
  'report.customer.debt',
  'report.customer.sales',
  'report.supplier.debt',
  'report.supplier.purchase',
  'report.channel.sales',
  'report.finance.view',
  'report.cancelled.view',
  // Nhân viên — NV1 (CR-038)
  ...expand('hr.employee', ['view', 'salary_view', 'create', 'update', 'salary_edit', 'delete', 'own_only']),
  ...expand('hr.timekeeping', ['view', 'create', 'update', 'delete']),
  ...expand('hr.paysheet', ['view', 'create', 'pay', 'update', 'delete', 'lock']),
  ...expand('hr.commission', ['view', 'create', 'update', 'delete']),
  // Thuế & Kế toán — CR-037
  ...expand('accounting.tax', ['view', 'manage']),
  ...expand('accounting.einvoice', ['view', 'issue', 'config']),
  // Thiết lập
  ...expand('platform.user', ['view', 'create', 'update', 'delete', 'permission']),
  ...expand('platform.role', ['view', 'create', 'update', 'delete']),
  ...expand('platform.branch', ['view', 'create', 'update']),
  ...expand('platform.warehouse', ['view', 'create', 'update', 'delete']),
  'platform.settings.update',
  'sales.settings.manage',
  'platform.print_template.update',
  'platform.audit.view',
  'platform.period_lock.manage',
  'platform.txn_time.change',
  /**
   * Hủy / sửa chứng từ đã hoàn thành (CR-054 — chủ dự án 05/12/2026: mặc định chỉ Chủ cửa hàng). Không có quyền nào trong 3
   * quyền này = không hủy / sửa được (kể cả chứng từ của mình). Chủ cấp thêm: của mình trong ca/ngày · trong 7 ngày · mọi lúc.
   */
  'platform.doc_cancel.own_shift',
  'platform.doc_cancel.within_7_days',
  'platform.doc_cancel.any_age',
  // Phân quyền khác (tab riêng — CR-050 bước 4)
  'sales.other_staff.view',
  /** CR-059: như trên nhưng cho phiếu nhập hàng, trả hàng nhập, kho, sổ quỹ (tách riêng để thu ngân không tự có). */
  'inventory.other_staff.view',
  /** Khi bật "Quản lý khách hàng theo người phụ trách": thấy khách nhân viên khác phụ trách (chọn người ở user_customer_staff_scopes). */
  'partners.customer.other_staff',
] as const
export type PermissionKey = (typeof PERMISSIONS)[number]

/** Quyền chỉ Chủ cửa hàng có (QĐ-02); không gán được cho vai trò khác. */
export const OWNER_ONLY_PERMISSIONS: readonly string[] = [
  'platform.txn_time.change',
  'platform.period_lock.manage',
]

// ───────────────────────── Bố cục màn hình Sửa phân quyền (như KiotViet) ─────────────────────────

/** Cột của 1 nhóm quyền. `delete` hiện chữ "Xóa" hoặc "Hủy" theo `deleteLabel`. */
export type PermissionColumn = 'view' | 'create' | 'update' | 'delete' | 'other'
export const PERMISSION_COLUMN_LABELS: Record<PermissionColumn, string> = {
  view: 'Xem',
  create: 'Tạo',
  update: 'Chỉnh sửa',
  delete: 'Xóa',
  other: 'Khác',
}

/** 1 ô quyền: [khóa, nhãn trên màn hình]. */
export type PermissionCell = readonly [PermissionKey, string]
export interface PermissionLayoutGroup {
  /** Mã nhóm (duy nhất) — dùng làm id mục để nhảy tới / tìm. */
  key: string
  label: string
  /** Ghi chú nhỏ (biểu tượng ⓘ). */
  hint?: string
  /** Cột "Xóa" hiện chữ "Hủy" (chứng từ). */
  deleteLabel?: 'Xóa' | 'Hủy'
  /** Nhóm 1 hàng ngang không chia cột (như Báo cáo cuối ngày của KiotViet). */
  flat?: boolean
  cols: Partial<Record<PermissionColumn, readonly PermissionCell[]>>
}
export interface PermissionLayoutCard {
  label: string
  desc?: string
  groups: readonly PermissionLayoutGroup[]
}
export interface PermissionLayoutSection {
  key: string
  label: string
  cards: readonly PermissionLayoutCard[]
}

const H = 'Hủy' as const
export const PERMISSION_LAYOUT: readonly PermissionLayoutSection[] = [
  {
    key: 'overview',
    label: 'Tổng quan',
    cards: [
      {
        label: 'Tổng quan',
        groups: [
          {
            key: 'dashboard',
            label: 'Tổng quan',
            flat: true,
            cols: { view: [['report.dashboard.view', 'Xem tổng quan']] },
          },
        ],
      },
    ],
  },
  {
    key: 'catalog',
    label: 'Hàng hóa',
    cards: [
      {
        label: 'Hàng hóa',
        desc: 'Hàng hóa, Nhóm hàng, Thiết lập giá',
        groups: [
          {
            key: 'product',
            label: 'Danh sách hàng hóa',
            cols: {
              view: [['catalog.product.view', 'Hàng hóa']],
              create: [['catalog.product.create', 'Hàng hóa']],
              update: [['catalog.product.update', 'Hàng hóa']],
              delete: [['catalog.product.delete', 'Hàng hóa']],
              other: [
                ['catalog.product.import', 'Import'],
                ['catalog.product.export', 'Xuất file'],
                ['catalog.product.print_label', 'In tem mã'],
                ['cost.view', 'Xem và sửa giá vốn'],
                ['purchasing.price.view', 'Xem và sửa giá nhập'],
              ],
            },
          },
          {
            key: 'category',
            label: 'Nhóm hàng',
            cols: {
              view: [['catalog.category.view', 'Nhóm hàng']],
              create: [['catalog.category.create', 'Nhóm hàng']],
              update: [['catalog.category.update', 'Nhóm hàng']],
              delete: [['catalog.category.delete', 'Nhóm hàng']],
            },
          },
          {
            key: 'price_book',
            label: 'Thiết lập giá',
            cols: {
              view: [['catalog.price_book.view', 'Bảng giá']],
              create: [['catalog.price_book.create', 'Bảng giá']],
              update: [['catalog.price_book.update', 'Bảng giá']],
              delete: [['catalog.price_book.delete', 'Bảng giá']],
              other: [
                ['catalog.price_book.import', 'Import'],
                ['catalog.price_book.export', 'Xuất file'],
              ],
            },
          },
        ],
      },
      {
        label: 'Kho hàng',
        desc: 'Chuyển hàng, Kiểm kho, Xuất hủy, Xuất dùng nội bộ',
        groups: [
          {
            key: 'transfer',
            label: 'Chuyển hàng',
            deleteLabel: H,
            cols: {
              view: [['inventory.transfer.view', 'Phiếu chuyển']],
              create: [['inventory.transfer.create', 'Phiếu chuyển']],
              update: [
                ['inventory.transfer.update', 'Phiếu chuyển'],
                ['inventory.transfer.receive', 'Hoàn thành phiếu (nhận hàng)'],
              ],
              delete: [['inventory.transfer.cancel', 'Phiếu chuyển']],
              other: [
                ['inventory.transfer.copy', 'Sao chép'],
                ['inventory.transfer_discrepancy.resolve', 'Xử lý báo lệch'],
              ],
            },
          },
          {
            key: 'stocktake',
            label: 'Kiểm kho',
            deleteLabel: H,
            cols: {
              view: [
                ['inventory.stocktake.view', 'Phiếu kiểm kho'],
                ['inventory.stock.view', 'Tồn kho'],
              ],
              create: [['inventory.stocktake.create', 'Phiếu kiểm kho']],
              update: [
                ['inventory.stocktake.update', 'Phiếu kiểm kho'],
                ['inventory.stocktake.complete', 'Duyệt (hoàn thành) phiếu'],
              ],
              delete: [['inventory.stocktake.cancel', 'Phiếu kiểm kho']],
              other: [
                ['inventory.stocktake.copy', 'Sao chép'],
                ['inventory.stocktake.merge', 'Gộp phiếu'],
              ],
            },
          },
          {
            key: 'internal_issue',
            label: 'Xuất dùng nội bộ',
            deleteLabel: H,
            cols: {
              view: [['inventory.internal_issue.view', 'Phiếu xuất dùng nội bộ']],
              create: [['inventory.internal_issue.create', 'Phiếu xuất dùng nội bộ']],
              update: [
                ['inventory.internal_issue.update', 'Phiếu xuất dùng nội bộ'],
                ['inventory.internal_issue.approve', 'Duyệt (hoàn thành) phiếu'],
              ],
              delete: [['inventory.internal_issue.cancel', 'Phiếu xuất dùng nội bộ']],
            },
          },
          {
            key: 'disposal',
            label: 'Xuất hủy',
            deleteLabel: H,
            cols: {
              view: [['inventory.disposal.view', 'Phiếu xuất hủy']],
              create: [['inventory.disposal.create', 'Phiếu xuất hủy']],
              update: [
                ['inventory.disposal.update', 'Phiếu xuất hủy'],
                ['inventory.disposal.approve', 'Duyệt (hoàn thành) phiếu'],
              ],
              delete: [['inventory.disposal.cancel', 'Phiếu xuất hủy']],
            },
          },
          {
            key: 'negative_alert',
            label: 'Cảnh báo bán âm kho',
            cols: {
              view: [['inventory.negative_alert.view', 'Cảnh báo']],
              other: [['inventory.negative_alert.resolve', 'Xử lý cảnh báo']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'purchasing',
    label: 'Mua hàng',
    cards: [
      {
        label: 'Nhập hàng',
        desc: 'Nhà cung cấp, Công nợ nhà cung cấp, Nhập hàng, Trả hàng nhập',
        groups: [
          {
            key: 'supplier',
            label: 'Danh sách nhà cung cấp',
            cols: {
              view: [['partners.supplier.view', 'Nhà cung cấp']],
              create: [['partners.supplier.create', 'Nhà cung cấp']],
              update: [['partners.supplier.update', 'Nhà cung cấp']],
              delete: [['partners.supplier.delete', 'Nhà cung cấp']],
              other: [
                ['partners.supplier.import', 'Import'],
                ['partners.supplier.export', 'Xuất file'],
                ['partners.supplier.phone', 'Xem và sửa số điện thoại'],
              ],
            },
          },
          {
            key: 'supplier_debt',
            label: 'Công nợ nhà cung cấp',
            deleteLabel: H,
            cols: {
              view: [['partners.supplier.debt.view', 'Công nợ']],
              create: [['partners.supplier.debt.adjust', 'Phiếu điều chỉnh']],
              delete: [['partners.supplier.debt.adjust_cancel', 'Phiếu điều chỉnh']],
            },
          },
          {
            key: 'supplier_pay',
            label: 'Thanh toán nhà cung cấp',
            hint: 'Phiếu thu / chi gắn với nhà cung cấp (trả nợ, nhận tiền trả lại)',
            deleteLabel: H,
            cols: {
              create: [['partners.supplier.debt.pay', 'Phiếu thu chi']],
              update: [['partners.supplier.debt.pay_update', 'Phiếu thu chi']],
              delete: [['partners.supplier.debt.pay_cancel', 'Phiếu thu chi']],
            },
          },
          {
            key: 'receipt',
            label: 'Nhập hàng',
            deleteLabel: H,
            cols: {
              view: [['purchasing.receipt.view', 'Phiếu nhập hàng']],
              create: [['purchasing.receipt.create', 'Phiếu nhập hàng']],
              update: [
                ['purchasing.receipt.update', 'Phiếu nhập hàng'],
                ['purchasing.receipt.complete', 'Hoàn thành phiếu nhập'],
              ],
              delete: [['purchasing.receipt.cancel', 'Phiếu nhập hàng']],
              other: [
                ['purchasing.receipt.export', 'Xuất file'],
                ['purchasing.receipt.copy', 'Sao chép'],
              ],
            },
          },
          {
            key: 'purchase_order',
            label: 'Đặt hàng nhập',
            deleteLabel: H,
            cols: {
              view: [['purchasing.order.view', 'Phiếu đặt hàng nhập']],
              create: [['purchasing.order.create', 'Phiếu đặt hàng nhập']],
              update: [['purchasing.order.update', 'Phiếu đặt hàng nhập']],
              delete: [['purchasing.order.cancel', 'Phiếu đặt hàng nhập']],
            },
          },
          {
            key: 'cost_type',
            label: 'Chi phí nhập hàng',
            cols: {
              view: [['purchasing.cost_type.view', 'Chi phí nhập hàng']],
              create: [['purchasing.cost_type.create', 'Chi phí nhập hàng']],
              update: [['purchasing.cost_type.update', 'Chi phí nhập hàng']],
              delete: [['purchasing.cost_type.delete', 'Chi phí nhập hàng']],
            },
          },
          {
            key: 'purchase_return',
            label: 'Trả hàng nhập',
            deleteLabel: H,
            cols: {
              view: [['purchasing.return.view', 'Phiếu trả hàng nhập']],
              create: [['purchasing.return.create', 'Phiếu trả hàng nhập']],
              update: [['purchasing.return.update', 'Phiếu trả hàng nhập']],
              delete: [['purchasing.return.cancel', 'Phiếu trả hàng nhập']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'orders',
    label: 'Đơn hàng',
    cards: [
      {
        label: 'Đơn hàng',
        desc: 'Đặt hàng, Hóa đơn, Thu khác, Trả hàng',
        groups: [
          {
            key: 'pos',
            label: 'Tạo đơn đặt hàng, hóa đơn',
            hint: 'Quyền trên màn hình bán hàng',
            cols: {
              view: [['sales.stock.view', 'Tồn kho']],
              update: [
                ['sales.price.edit', 'Đơn giá'],
                ['sales.price_book.change', 'Giá bán (bảng giá)'],
                ['sales.discount.limit', 'Giảm giá hóa đơn'],
                ['sales.seller.change', 'Người bán'],
                ['sales.invoice.change_time', 'Thời gian bán'],
                ['sales.invoice.debt', 'Bán nợ (khách trả thiếu)'],
              ],
            },
          },
          {
            key: 'order',
            label: 'Đặt hàng',
            deleteLabel: H,
            cols: {
              view: [['sales.order.view', 'Phiếu đặt hàng']],
              create: [['sales.order.create', 'Phiếu đặt hàng']],
              update: [['sales.order.update', 'Phiếu đặt hàng']],
              delete: [['sales.order.cancel', 'Phiếu đặt hàng']],
            },
          },
          {
            key: 'invoice',
            label: 'Hóa đơn',
            deleteLabel: H,
            cols: {
              view: [['sales.invoice.view', 'Hóa đơn']],
              create: [['sales.invoice.create', 'Hóa đơn']],
              update: [
                ['sales.invoice.update', 'Hóa đơn'],
                ['sales.invoice.update_info', 'Thông tin phụ (người bán, kênh bán, ghi chú)'],
              ],
              delete: [['sales.invoice.cancel', 'Hóa đơn']],
              other: [
                ['sales.invoice.export', 'Xuất file'],
                ['sales.invoice.copy', 'Sao chép'],
                ['sales.invoice.reprint', 'In lại'],
              ],
            },
          },
          {
            key: 'surcharge',
            label: 'Thu khác',
            cols: {
              view: [['sales.surcharge.view', 'Thu khác']],
              create: [['sales.surcharge.create', 'Thu khác']],
              update: [['sales.surcharge.update', 'Thu khác']],
            },
          },
          {
            key: 'return',
            label: 'Trả hàng',
            deleteLabel: H,
            cols: {
              view: [['sales.return.view', 'Đơn trả hàng']],
              create: [['sales.return.create', 'Đơn trả hàng']],
              update: [['sales.return.update', 'Đơn trả hàng']],
              delete: [['sales.return.cancel', 'Đơn trả hàng']],
              other: [
                ['sales.return.without_invoice', 'Trả hàng không theo hóa đơn'],
                ['sales.return.reprint', 'In lại'],
              ],
            },
          },
          {
            key: 'offline_issue',
            label: 'Hóa đơn offline cần xử lý',
            flat: true,
            cols: { other: [['sync.offline_issue.manage', 'Xem và xử lý']] },
          },
        ],
      },
    ],
  },
  {
    key: 'customers',
    label: 'Khách hàng',
    cards: [
      {
        label: 'Khách hàng',
        desc: 'Khách hàng, Nhóm khách hàng, Công nợ khách hàng, Tích điểm',
        groups: [
          {
            key: 'customer',
            label: 'Danh sách khách hàng',
            cols: {
              view: [['partners.customer.view', 'Khách hàng']],
              create: [['partners.customer.create', 'Khách hàng']],
              update: [['partners.customer.update', 'Khách hàng']],
              delete: [['partners.customer.delete', 'Khách hàng']],
              other: [
                ['partners.customer.import', 'Import'],
                ['partners.customer.export', 'Xuất file'],
                ['partners.customer.phone', 'Xem và sửa số điện thoại'],
                ['partners.other_branch.view', 'Xem khách hàng / NCC của chi nhánh khác'],
              ],
            },
          },
          {
            key: 'customer_group',
            label: 'Nhóm khách hàng',
            cols: {
              view: [['partners.customer_group.view', 'Nhóm khách hàng']],
              create: [['partners.customer_group.create', 'Nhóm khách hàng']],
              update: [['partners.customer_group.update', 'Nhóm khách hàng']],
              delete: [['partners.customer_group.delete', 'Nhóm khách hàng']],
            },
          },
          {
            key: 'customer_debt',
            label: 'Công nợ khách hàng',
            deleteLabel: H,
            cols: {
              view: [['partners.customer.debt.view', 'Công nợ']],
              create: [['partners.customer.debt.adjust', 'Phiếu điều chỉnh']],
              delete: [['partners.customer.debt.adjust_cancel', 'Phiếu điều chỉnh']],
            },
          },
          {
            key: 'customer_pay',
            label: 'Thanh toán khách hàng',
            hint: 'Phiếu thu / chi gắn với khách hàng (thu nợ, trả lại tiền)',
            deleteLabel: H,
            cols: {
              create: [['partners.customer.debt.pay', 'Phiếu thu chi']],
              update: [['partners.customer.debt.pay_update', 'Phiếu thu chi']],
              delete: [['partners.customer.debt.pay_cancel', 'Phiếu thu chi']],
            },
          },
          {
            key: 'points',
            label: 'Tích điểm',
            cols: { view: [['partners.points.view', 'Lịch sử tích điểm']] },
          },
        ],
      },
      {
        label: 'Khuyến mại',
        desc: 'Khuyến mại, Voucher',
        groups: [
          {
            key: 'promotion',
            label: 'Khuyến mại',
            cols: {
              view: [['marketing.promotion.view', 'Chương trình khuyến mại']],
              create: [['marketing.promotion.create', 'Chương trình khuyến mại']],
              update: [['marketing.promotion.update', 'Chương trình khuyến mại']],
            },
          },
          {
            key: 'voucher',
            label: 'Voucher',
            cols: {
              view: [['marketing.voucher.view', 'Voucher']],
              create: [['marketing.voucher.create', 'Voucher']],
              update: [['marketing.voucher.update', 'Voucher']],
              delete: [['marketing.voucher.delete', 'Mã voucher (hủy mã đã phát hành)']],
              other: [['marketing.voucher.issue', 'Phát hành voucher']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'cashbook',
    label: 'Sổ quỹ',
    cards: [
      {
        label: 'Sổ quỹ',
        desc: 'Sổ quỹ, Kết ca, Tài khoản ngân hàng',
        groups: [
          {
            key: 'cashbook',
            label: 'Sổ quỹ',
            deleteLabel: H,
            cols: {
              view: [['cashbook.fund.view', 'Phiếu thu chi']],
              create: [
                ['cashbook.receipt.create', 'Phiếu thu'],
                ['cashbook.payment.create', 'Phiếu chi'],
              ],
              update: [['cashbook.voucher.update', 'Phiếu thu chi']],
              delete: [['cashbook.voucher.cancel', 'Phiếu thu chi']],
              other: [['cashbook.voucher.export', 'Xuất file']],
            },
          },
          {
            key: 'shift',
            label: 'Kết ca',
            flat: true,
            cols: { other: [['sales.shift.view_others', 'Xem phiếu bàn giao ca của người khác']] },
          },
          {
            key: 'bank_account',
            label: 'Tài khoản ngân hàng, ví',
            cols: {
              create: [['cashbook.fund.create', 'Tài khoản, loại thu chi']],
              update: [['cashbook.fund.update', 'Tài khoản, loại thu chi']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'report',
    label: 'Phân tích & Báo cáo',
    cards: [
      {
        label: 'Báo cáo',
        desc: 'Cuối ngày, Bán hàng, Hàng hóa, Khách hàng, Nhà cung cấp, Kênh bán, Tài chính',
        groups: [
          {
            key: 'r_eod',
            label: 'Báo cáo cuối ngày',
            flat: true,
            cols: {
              other: [
                ['report.end_of_day.sales', 'Bán hàng'],
                ['report.end_of_day.cash', 'Thu chi'],
                ['report.end_of_day.products', 'Hàng hóa'],
                ['report.end_of_day.summary', 'Tổng hợp'],
              ],
            },
          },
          {
            key: 'r_sales',
            label: 'Báo cáo bán hàng',
            flat: true,
            cols: {
              other: [
                ['report.sales.time', 'Thời gian'],
                ['report.sales.profit', 'Lợi nhuận'],
                ['report.sales.branch', 'Chi nhánh'],
                ['report.sales.staff', 'Nhân viên'],
              ],
            },
          },
          {
            key: 'r_product',
            label: 'Báo cáo hàng hóa',
            flat: true,
            cols: {
              other: [
                ['report.product.sales', 'Bán hàng'],
                ['report.product.profit', 'Lợi nhuận'],
                ['report.product.stock', 'Xuất nhập tồn'],
              ],
            },
          },
          {
            key: 'r_customer',
            label: 'Báo cáo khách hàng',
            flat: true,
            cols: {
              other: [
                ['report.customer.sales', 'Bán hàng'],
                ['report.customer.debt', 'Công nợ'],
              ],
            },
          },
          {
            key: 'r_supplier',
            label: 'Báo cáo nhà cung cấp',
            flat: true,
            cols: {
              other: [
                ['report.supplier.purchase', 'Nhập hàng'],
                ['report.supplier.debt', 'Công nợ'],
              ],
            },
          },
          {
            key: 'r_channel',
            label: 'Báo cáo kênh bán hàng',
            flat: true,
            cols: { other: [['report.channel.sales', 'Bán hàng']] },
          },
          {
            key: 'r_finance',
            label: 'Xem báo cáo tài chính',
            flat: true,
            cols: { other: [['report.finance.view', 'Kết quả kinh doanh']] },
          },
          {
            key: 'r_cancelled',
            label: 'Chứng từ đã hủy',
            flat: true,
            cols: { other: [['report.cancelled.view', 'Xem']] },
          },
        ],
      },
    ],
  },
  {
    key: 'hr',
    label: 'Nhân viên',
    cards: [
      {
        label: 'Nhân viên',
        desc: 'Thông tin nhân viên, Lịch làm việc & Chấm công, Bảng tính lương & Thanh toán lương',
        groups: [
          {
            key: 'employee',
            label: 'Thông tin nhân viên',
            cols: {
              view: [
                ['hr.employee.view', 'Nhân viên'],
                ['hr.employee.salary_view', 'Mức lương'],
              ],
              create: [['hr.employee.create', 'Nhân viên']],
              update: [
                ['hr.employee.update', 'Nhân viên'],
                ['hr.employee.salary_edit', 'Mức lương'],
              ],
              delete: [['hr.employee.delete', 'Nhân viên']],
              other: [['hr.employee.own_only', 'Không được xem chấm công, lương của nhân viên khác']],
            },
          },
          {
            key: 'timekeeping',
            label: 'Lịch làm việc, chấm công',
            cols: {
              view: [['hr.timekeeping.view', 'Lịch làm việc, chấm công']],
              create: [['hr.timekeeping.create', 'Lịch làm việc, chấm công']],
              update: [['hr.timekeeping.update', 'Lịch làm việc, chấm công']],
              delete: [['hr.timekeeping.delete', 'Lịch làm việc, chấm công']],
            },
          },
          {
            key: 'paysheet',
            label: 'Bảng tính lương, thanh toán lương',
            cols: {
              view: [['hr.paysheet.view', 'Bảng tính lương']],
              create: [
                ['hr.paysheet.create', 'Bảng tính lương'],
                ['hr.paysheet.pay', 'Phiếu chi lương'],
              ],
              update: [['hr.paysheet.update', 'Bảng tính lương']],
              delete: [['hr.paysheet.delete', 'Bảng tính lương']],
              other: [['hr.paysheet.lock', 'Chốt lương']],
            },
          },
          {
            key: 'commission',
            label: 'Thiết lập tính lương',
            cols: {
              view: [['hr.commission.view', 'Bảng hoa hồng']],
              create: [['hr.commission.create', 'Bảng hoa hồng']],
              update: [['hr.commission.update', 'Bảng hoa hồng']],
              delete: [['hr.commission.delete', 'Bảng hoa hồng']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'accounting',
    label: 'Thuế & Kế toán',
    cards: [
      {
        label: 'Thuế & Kế toán',
        desc: 'Sổ sách, tờ khai thuế, hóa đơn điện tử',
        groups: [
          {
            key: 'tax',
            label: 'Thuế & Kế toán',
            cols: {
              view: [['accounting.tax.view', 'Sổ sách, tờ khai']],
              update: [['accounting.tax.manage', 'Sổ sách, tờ khai, thiết lập thuế']],
            },
          },
          {
            key: 'einvoice',
            label: 'Hóa đơn điện tử',
            cols: {
              view: [['accounting.einvoice.view', 'Hóa đơn điện tử']],
              create: [['accounting.einvoice.issue', 'Phát hành']],
              other: [['accounting.einvoice.config', 'Kết nối nhà cung cấp']],
            },
          },
        ],
      },
    ],
  },
  {
    key: 'settings',
    label: 'Thiết lập',
    cards: [
      {
        label: 'Cửa hàng',
        desc: 'Người dùng, Vai trò, Chi nhánh, Kho hàng',
        groups: [
          {
            key: 'user',
            label: 'Danh sách người dùng',
            cols: {
              view: [['platform.user.view', 'Người dùng']],
              create: [['platform.user.create', 'Người dùng']],
              update: [['platform.user.update', 'Người dùng']],
              delete: [['platform.user.delete', 'Người dùng']],
              other: [['platform.user.permission', 'Phân quyền']],
            },
          },
          {
            key: 'role',
            label: 'Vai trò',
            cols: {
              view: [['platform.role.view', 'Vai trò']],
              create: [['platform.role.create', 'Vai trò']],
              update: [['platform.role.update', 'Vai trò']],
              delete: [['platform.role.delete', 'Vai trò']],
            },
          },
          {
            key: 'branch',
            label: 'Chi nhánh',
            cols: {
              view: [['platform.branch.view', 'Chi nhánh']],
              create: [['platform.branch.create', 'Chi nhánh']],
              update: [['platform.branch.update', 'Chi nhánh']],
            },
          },
          {
            key: 'warehouse',
            label: 'Kho hàng',
            cols: {
              view: [['platform.warehouse.view', 'Kho hàng']],
              create: [['platform.warehouse.create', 'Kho hàng']],
              update: [['platform.warehouse.update', 'Kho hàng']],
              delete: [['platform.warehouse.delete', 'Kho hàng']],
            },
          },
        ],
      },
      {
        label: 'Khác',
        desc: 'Thiết lập chung, Mẫu in, Lịch sử thao tác, Khóa sổ',
        groups: [
          {
            key: 'general',
            label: 'Thiết lập chung',
            flat: true,
            cols: {
              other: [
                ['platform.settings.update', 'Thay đổi thiết lập cửa hàng'],
                ['sales.settings.manage', 'Thay đổi thiết lập bán hàng'],
              ],
            },
          },
          {
            key: 'print_template',
            label: 'Mẫu in',
            flat: true,
            cols: { update: [['platform.print_template.update', 'Mẫu in (tạo, sửa, khôi phục mẫu gốc)']] },
          },
          {
            key: 'audit',
            label: 'Lịch sử thao tác',
            flat: true,
            cols: { other: [['platform.audit.view', 'Xem lịch sử thao tác']] },
          },
          {
            key: 'doc_time',
            label: 'Khóa sổ, thời gian và hủy chứng từ',
            hint: 'Khóa sổ và đổi thời gian giao dịch chỉ Chủ cửa hàng làm được. Hủy / sửa chứng từ đã hoàn thành: mặc định chỉ Chủ cửa hàng — cấp 1 trong 3 quyền hủy cho người cần',
            flat: true,
            cols: {
              other: [
                ['platform.period_lock.manage', 'Khóa sổ'],
                ['platform.txn_time.change', 'Đổi thời gian giao dịch'],
                ['platform.doc_cancel.own_shift', 'Hủy / sửa chứng từ của mình trong ca (ngày) đang làm'],
                ['platform.doc_cancel.within_7_days', 'Hủy chứng từ trong 7 ngày gần nhất'],
                ['platform.doc_cancel.any_age', 'Hủy chứng từ mọi lúc (kể cả quá 7 ngày)'],
              ],
            },
          },
        ],
      },
    ],
  },
]

/** Quyền không nằm trong ma trận mà ở tab "Phân quyền khác" (CR-050 bước 4). */
export const OTHER_TAB_PERMISSIONS: readonly PermissionKey[] = [
  'sales.other_staff.view',
  'inventory.other_staff.view',
  'partners.customer.other_staff',
]

// ───────────────────────── Tra cứu ─────────────────────────

interface Place {
  section: PermissionLayoutSection
  group: PermissionLayoutGroup
  col: PermissionColumn
  label: string
}
const PLACE = new Map<string, Place>()
for (const section of PERMISSION_LAYOUT)
  for (const card of section.cards)
    for (const group of card.groups)
      for (const [col, cells] of Object.entries(group.cols) as [PermissionColumn, PermissionCell[]][])
        for (const [key, label] of cells) PLACE.set(key, { section, group, col, label })

/** Vị trí của 1 khóa trong ma trận (undefined = tab Phân quyền khác / khóa lạ). */
export const permissionPlace = (key: string): Place | undefined => PLACE.get(key)

/** Tách khóa thành [nhóm, thao tác]; `report.x.view` → ['report.x', 'view']. */
export function splitPermission(key: string): [string, string] {
  const i = key.lastIndexOf('.')
  return [key.slice(0, i), key.slice(i + 1)]
}

const OTHER_LABELS: Record<string, string> = {
  'sales.other_staff.view': 'Xem, chỉnh sửa giao dịch bán hàng và báo cáo cuối ngày của nhân viên khác',
  'inventory.other_staff.view': 'Xem, chỉnh sửa phiếu nhập hàng, kho và sổ quỹ của nhân viên khác',
  'partners.customer.other_staff': 'Xem khách hàng do nhân viên khác phụ trách',
}

/** Nhãn đầy đủ 1 khóa, vd. "Chuyển hàng · Chỉnh sửa · Hoàn thành phiếu (nhận hàng)". */
export const permissionLabel = (key: string): string => {
  const p = PLACE.get(key)
  if (!p) return OTHER_LABELS[key] ?? key
  if (p.group.flat) return `${p.group.label} · ${p.label}`
  const col = p.col === 'delete' ? (p.group.deleteLabel ?? 'Xóa') : PERMISSION_COLUMN_LABELS[p.col]
  return `${p.group.label} · ${col} · ${p.label}`
}

export const isPermissionKey = (k: string): k is PermissionKey =>
  (PERMISSIONS as readonly string[]).includes(k)

/**
 * CR-050: khóa cũ (gộp) → khóa mới. Migration 0028 cấp khóa mới cho vai trò / quyền lẻ đang có khóa cũ (không ai mất quyền).
 * Khóa cũ để nguyên trong CSDL (bản API cũ vẫn chạy lúc cập nhật); code mới bỏ qua khóa không còn trong PERMISSIONS.
 */
export const PERMISSION_SPLITS: Readonly<Record<string, readonly PermissionKey[]>> = {
  'purchasing.cost_type.manage': [
    'purchasing.cost_type.create',
    'purchasing.cost_type.update',
    'purchasing.cost_type.delete',
  ],
  'marketing.promotion.manage': ['marketing.promotion.create', 'marketing.promotion.update'],
  'marketing.voucher.manage': [
    'marketing.voucher.create',
    'marketing.voucher.update',
    'marketing.voucher.delete',
    'marketing.voucher.issue',
  ],
  'cashbook.fund.manage': ['cashbook.fund.create', 'cashbook.fund.update'],
  'platform.print_template.manage': ['platform.print_template.update'],
  'hr.employee.manage': [
    'hr.employee.create',
    'hr.employee.update',
    'hr.employee.delete',
    'hr.employee.salary_edit',
  ],
  'hr.timekeeping.manage': ['hr.timekeeping.create', 'hr.timekeeping.update', 'hr.timekeeping.delete'],
  'hr.paysheet.manage': [
    'hr.paysheet.create',
    'hr.paysheet.update',
    'hr.paysheet.delete',
    'hr.paysheet.lock',
  ],
  'hr.commission.manage': ['hr.commission.create', 'hr.commission.update', 'hr.commission.delete'],
  'report.end_of_day.view': [
    'report.end_of_day.sales',
    'report.end_of_day.cash',
    'report.end_of_day.products',
    'report.end_of_day.summary',
  ],
  'report.sales.view': [
    'report.sales.time',
    'report.sales.branch',
    'report.sales.staff',
    'report.product.sales',
    'report.channel.sales',
  ],
  'report.profit.view': ['report.sales.profit', 'report.product.profit', 'report.finance.view'],
  'report.inventory.view': ['report.product.stock'],
  'report.debt.view': ['report.customer.debt', 'report.supplier.debt'],
  'sales.settings.manage': ['sales.surcharge.view', 'sales.surcharge.create', 'sales.surcharge.update'],
}

/**
 * CR-050: khóa mới tách từ thao tác vốn đi kèm 1 quyền có sẵn → cấp cho ai đang có quyền đó (giữ nguyên cách làm hiện tại).
 * Mỗi dòng: khóa mới ← mọi khóa trong danh sách (AND).
 */
export const PERMISSION_GRANTS_FROM: Readonly<Partial<Record<PermissionKey, readonly string[]>>> = {
  'inventory.transfer.copy': ['inventory.transfer.create'],
  'inventory.stocktake.copy': ['inventory.stocktake.create'],
  'inventory.stock.view': ['catalog.product.view'],
  'partners.supplier.phone': ['partners.supplier.view'],
  'partners.supplier.debt.adjust_cancel': ['partners.supplier.debt.adjust'],
  'partners.supplier.debt.pay_update': ['partners.supplier.debt.pay', 'cashbook.voucher.update'],
  'partners.supplier.debt.pay_cancel': ['partners.supplier.debt.pay', 'cashbook.voucher.cancel'],
  'purchasing.receipt.complete': ['purchasing.receipt.create'],
  'purchasing.receipt.copy': ['purchasing.receipt.create'],
  // CR-065: đặt hàng nhập — quyền mới theo quyền phiếu nhập cùng loại (migration 0036).
  'purchasing.order.view': ['purchasing.receipt.view'],
  'purchasing.order.create': ['purchasing.receipt.create'],
  'purchasing.order.update': ['purchasing.receipt.update'],
  'purchasing.order.cancel': ['purchasing.receipt.cancel'],
  'sales.stock.view': ['sales.invoice.create'],
  'sales.invoice.update_info': ['sales.invoice.update'],
  'sales.invoice.copy': ['sales.invoice.create'],
  'sales.return.reprint': ['sales.return.view'],
  'partners.customer.phone': ['partners.customer.view'],
  'partners.customer.debt.adjust_cancel': ['partners.customer.debt.adjust'],
  'partners.customer.debt.pay_update': ['partners.customer.debt.pay', 'cashbook.voucher.update'],
  'partners.customer.debt.pay_cancel': ['partners.customer.debt.pay', 'cashbook.voucher.cancel'],
  'partners.points.view': ['partners.customer.view'],
  'hr.employee.salary_view': ['hr.employee.view'],
  'report.customer.sales': ['report.customer.debt'],
  'report.supplier.purchase': ['report.supplier.debt'],
}
