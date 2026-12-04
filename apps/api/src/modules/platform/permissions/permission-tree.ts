/** Cây quyền cho màn hình Vai trò (01 A1 "Cây quyền đầy đủ"), dựng từ contracts/permissions.ts. */
import { OWNER_ONLY_PERMISSIONS, PERMISSIONS } from '@kiot/contracts'

const GROUPS: Record<string, string> = {
  'platform.user': 'Người dùng',
  'platform.role': 'Vai trò',
  'platform.branch': 'Chi nhánh',
  'platform.warehouse': 'Kho hàng',
  'platform.device': 'Máy bán',
  'platform.settings': 'Thiết lập',
  'platform.audit': 'Lịch sử thao tác',
  'platform.print_template': 'Mẫu in',
  'platform.period_lock': 'Khóa sổ',
  'platform.txn_time': 'Thời gian giao dịch',
  'platform.doc_cancel': 'Hủy chứng từ theo tuổi',
  'catalog.category': 'Nhóm hàng',
  'catalog.product': 'Hàng hóa',
  'catalog.price_book': 'Thiết lập giá',
  cost: 'Giá vốn',
  'purchasing.price': 'Giá nhập',
  'partners.supplier': 'Nhà cung cấp',
  'partners.supplier.debt': 'Công nợ NCC',
  'partners.customer': 'Khách hàng',
  'partners.customer.debt': 'Công nợ khách',
  'partners.customer_group': 'Nhóm khách hàng',
  'partners.other_branch': 'Đối tác chi nhánh khác',
  'cashbook.fund': 'Quỹ tiền',
  'cashbook.receipt': 'Phiếu thu',
  'cashbook.payment': 'Phiếu chi',
  'cashbook.voucher': 'Phiếu thu/chi',
  'purchasing.receipt': 'Nhập hàng',
  'purchasing.return': 'Trả hàng nhập',
  'purchasing.cost_type': 'Chi phí nhập hàng',
  'inventory.stocktake': 'Kiểm kho',
  'inventory.disposal': 'Xuất hủy',
  'inventory.internal_issue': 'Xuất dùng nội bộ',
  'inventory.transfer': 'Chuyển hàng',
  'inventory.transfer_discrepancy': 'Báo lệch chuyển hàng',
  'inventory.negative_alert': 'Cảnh báo bán âm kho',
  'sales.invoice': 'Hóa đơn',
  'sales.return': 'Trả hàng',
  'sales.order': 'Đặt hàng',
  'sales.price': 'Màn hình bán: giá',
  'sales.discount': 'Màn hình bán: giảm giá',
  'sales.price_book': 'Màn hình bán: bảng giá',
  'sales.seller': 'Màn hình bán: người bán',
  'sales.other_staff': 'Giao dịch nhân viên khác',
  'sales.shift': 'Kết ca',
  'sales.settings': 'Thiết lập bán hàng',
  'sync.offline_issue': 'Hóa đơn offline cần xử lý',
  'marketing.promotion': 'Khuyến mại',
  'marketing.voucher': 'Voucher',
  'accounting.tax': 'Thuế & sổ sách kế toán',
  'accounting.einvoice': 'Hóa đơn điện tử',
  report: 'Báo cáo',
}

const ACTIONS: Record<string, string> = {
  view: 'Xem',
  create: 'Thêm mới',
  update: 'Sửa',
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
  edit: 'Sửa giá bán',
  limit: 'Giảm giá',
  change: 'Đổi',
  change_time: 'Sửa giờ bán khi lập hóa đơn',
  view_others: 'Xem của người khác',
  within_7_days: 'Trong 7 ngày gần nhất',
  any_age: 'Mọi chứng từ (kể cả quá 7 ngày)',
  dashboard: 'Tổng quan',
  end_of_day: 'Cuối ngày',
  cancelled: 'Chứng từ đã hủy',
  sales: 'Bán hàng',
  inventory: 'Hàng hóa',
  debt: 'Công nợ',
  profit: 'Lợi nhuận',
  issue: 'Phát hành',
  config: 'Kết nối nhà cung cấp',
}

export interface PermissionNode {
  key: string
  label: string
  ownerOnly: boolean
}
export interface PermissionGroup {
  group: string
  label: string
  permissions: PermissionNode[]
}

function split(key: string): [string, string] {
  if (key.startsWith('report.')) {
    const name = key.slice('report.'.length).replace(/\.view$/, '')
    return ['report', name]
  }
  const i = key.lastIndexOf('.')
  return [key.slice(0, i), key.slice(i + 1)]
}

export function permissionTree(): PermissionGroup[] {
  const map = new Map<string, PermissionGroup>()
  for (const key of PERMISSIONS) {
    const [g, a] = split(key)
    const grp = map.get(g) ?? { group: g, label: GROUPS[g] ?? g, permissions: [] }
    grp.permissions.push({ key, label: ACTIONS[a] ?? a, ownerOnly: OWNER_ONLY_PERMISSIONS.includes(key) })
    map.set(g, grp)
  }
  return [...map.values()]
}
