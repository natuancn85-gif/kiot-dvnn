/** Hiển thị lỗi theo mã lỗi (hợp đồng mục 6) bằng tiếng Việt. Máy chủ đã gửi câu tiếng Việt; bảng dưới là câu dự phòng. */
import type { ReactNode } from 'react'
import { ApiError, type ClientErrorCode } from '@kiot/api-client'

export const ERROR_TEXT: Record<ClientErrorCode, string> = {
  VALIDATION_FAILED: 'Dữ liệu chưa hợp lệ, vui lòng kiểm tra lại',
  UNAUTHENTICATED: 'Phiên đăng nhập đã hết, vui lòng đăng nhập lại',
  PERMISSION_DENIED: 'Bạn không có quyền thực hiện thao tác này',
  BRANCH_SCOPE_DENIED: 'Bạn không làm việc ở chi nhánh này',
  NOT_FOUND: 'Không tìm thấy dữ liệu',
  VERSION_CONFLICT: 'Dữ liệu vừa được người khác sửa — tải lại rồi thử lại',
  IDEMPOTENCY_IN_PROGRESS: 'Lệnh đang được xử lý, vui lòng đợi',
  IDEMPOTENCY_KEY_REUSED: 'Lệnh bị gửi trùng với nội dung khác',
  DOC_STATUS_INVALID: 'Trạng thái chứng từ không cho phép thao tác này',
  PERIOD_LOCKED: 'Chứng từ thuộc kỳ đã khóa sổ',
  CANCEL_NOT_ALLOWED_AGE: 'Chứng từ đã quá thời hạn bạn được hủy',
  EINVOICE_ISSUED: 'Chứng từ đã phát hành hóa đơn điện tử, không hủy/sửa được',
  EINVOICE_PROCESSING: 'Hóa đơn điện tử đang được phát hành',
  STOCK_INSUFFICIENT: 'Tồn kho không đủ',
  SUPPLIER_RETURN_EXCEEDS_STOCK: 'Số lượng trả nhà cung cấp vượt tồn kho',
  RETURN_EXCEEDS_SOLD: 'Số lượng trả vượt số còn trả được của hóa đơn / phiếu nhập',
  RETURN_PERIOD_EXPIRED: 'Hóa đơn đã quá số ngày cho phép trả hàng',
  DEBT_LIMIT_EXCEEDED: 'Vượt hạn mức nợ của khách',
  VOUCHER_INVALID: 'Voucher không dùng được',
  POINTS_NOT_ENOUGH: 'Khách không đủ điểm',
  WALKIN_DEBT_NOT_ALLOWED: 'Khách lẻ không được ghi nợ — thu đủ tiền hoặc chọn khách hàng',
  DUPLICATE_PHONE: 'Số điện thoại đã có ở chi nhánh này',
  SERIAL_UNAVAILABLE: 'Serial không còn sẵn',
  SERIAL_DUPLICATE: 'Serial/IMEI đã có trong kho',
  SERIAL_REQUIRED: 'Chưa nhập đủ Serial/IMEI',
  LOT_REQUIRED: 'Hàng này bắt buộc chọn lô',
  PRICE_CHANGED: 'Giá đã thay đổi — kiểm tra lại số tiền',
  TRANSFER_HAS_DISCREPANCY: 'Phiếu chuyển đang có báo lệch',
  TIME_CHANGE_NEGATIVE_STOCK: 'Đổi thời gian làm âm tồn kho',
  RECALC_CHAIN_LOCKED: 'Ảnh hưởng tới kỳ đã khóa sổ',
  OFFLINE_DOC_NOT_SYNCED: 'Hóa đơn offline chưa đồng bộ',
  CASH_OVERDRAFT: 'Số tiền chi vượt tồn quỹ tiền mặt',
  ACCESS_TIME_DENIED: 'Ngoài khung giờ được phép truy cập',
  TWO_FACTOR_REQUIRED: 'Nhập mã xác thực 2 lớp',
  BRANCH_INACTIVE: 'Chi nhánh đã ngừng hoạt động',
  WAREHOUSE_HAS_STOCK: 'Kho còn tồn, chưa xóa được',
  DUPLICATE_VALUE: 'Giá trị đã tồn tại',
  ENTITY_IN_USE: 'Dữ liệu đang được sử dụng',
  SHIFT_NOT_OPEN: 'Chưa mở ca làm việc',
  SHIFT_ALREADY_OPEN: 'Bạn đang có ca chưa kết',
  SHIFT_CLOSED: 'Ca đã kết',
  LOGIN_LOCKED: 'Đăng nhập sai quá nhiều lần — tạm khóa, thử lại sau ít phút',
  TWO_FACTOR_SETUP_REQUIRED: 'Chủ cửa hàng cần bật xác thực 2 lớp trước khi dùng',
  DOC_HAS_ACTIVE_RETURNS: 'Chứng từ đã có phiếu trả — hủy phiếu trả trước',
  INTERNAL_ERROR: 'Lỗi hệ thống — vui lòng thử lại hoặc báo quản trị',
  NETWORK_ERROR: 'Không kết nối được máy chủ',
}

/** Câu tiếng Việt cho 1 lỗi bất kỳ. */
export function errorText(e: unknown): string {
  if (typeof e === 'string' && e) return e
  if (e instanceof ApiError) return e.message || ERROR_TEXT[e.code] || ERROR_TEXT.INTERNAL_ERROR
  if (e instanceof TypeError) return ERROR_TEXT.NETWORK_ERROR
  if (e instanceof Error && e.message) return /[À-ỹ]/.test(e.message) ? e.message : ERROR_TEXT.INTERNAL_ERROR
  return ERROR_TEXT.INTERNAL_ERROR
}

/** Tên trường gửi lên máy chủ → tên tiếng Việt (để câu lỗi không lộ tên tiếng Anh). */
const FIELD_NAMES: Record<string, string> = {
  name: 'Tên',
  fullName: 'Tên đầy đủ',
  code: 'Mã',
  phone: 'Số điện thoại',
  email: 'Email',
  address: 'Địa chỉ',
  note: 'Ghi chú',
  description: 'Mô tả',
  reason: 'Lý do',
  qty: 'Số lượng',
  quantity: 'Số lượng',
  price: 'Giá',
  unitPrice: 'Đơn giá',
  unitCost: 'Giá nhập',
  cost: 'Giá vốn',
  amount: 'Số tiền',
  discount: 'Giảm giá',
  discountValue: 'Giảm giá',
  discountPercent: 'Giảm giá (%)',
  surcharge: 'Thu khác',
  barcode: 'Mã vạch',
  productId: 'Hàng hóa',
  unitId: 'Đơn vị tính',
  unitName: 'Đơn vị tính',
  categoryId: 'Nhóm hàng',
  customerId: 'Khách hàng',
  supplierId: 'Nhà cung cấp',
  branchId: 'Chi nhánh',
  branchIds: 'Chi nhánh',
  warehouseId: 'Kho',
  fundId: 'Quỹ',
  method: 'Hình thức thanh toán',
  payments: 'Thanh toán',
  lines: 'Dòng hàng',
  items: 'Danh sách',
  username: 'Tên đăng nhập',
  password: 'Mật khẩu',
  displayName: 'Tên hiển thị',
  roleId: 'Vai trò',
  from: 'Từ ngày',
  to: 'Đến ngày',
  date: 'Ngày',
  txnTime: 'Thời gian',
  serials: 'Serial/IMEI',
  debtLimit: 'Hạn mức nợ',
  taxCode: 'Mã số thuế',
  birthday: 'Ngày sinh',
  gender: 'Giới tính',
  groupId: 'Nhóm',
  priceBookId: 'Bảng giá',
  minStock: 'Tồn ít nhất',
  maxStock: 'Tồn nhiều nhất',
  weight: 'Trọng lượng',
  status: 'Trạng thái',
  type: 'Loại',
  value: 'Giá trị',
  points: 'Điểm',
  voucherCode: 'Mã voucher',
}

/** "lines.0.qty" → "Dòng hàng 1 · Số lượng". */
export function fieldLabel(path: string): string {
  const out: string[] = []
  for (const part of path.split('.')) {
    if (/^\d+$/.test(part) && out.length) out[out.length - 1] += ` ${Number.parseInt(part, 10) + 1}`
    else out.push(FIELD_NAMES[part] ?? part)
  }
  return out.join(' · ')
}

/** Chi tiết lỗi kiểm dữ liệu (VALIDATION_FAILED → details.fields). */
export function errorFields(e: unknown): string[] {
  if (!(e instanceof ApiError) || e.code !== 'VALIDATION_FAILED') return []
  const f = (e.details?.fields ?? {}) as Record<string, string[]>
  return Object.entries(f).flatMap(([k, msgs]) => {
    const last = k.split('.').pop() ?? k
    return msgs.map((m) => {
      const body = m.startsWith(`${last} `) ? m.slice(last.length + 1) : m
      return `${fieldLabel(k)}: ${body}`
    })
  })
}

export function ErrorBanner({ error, children }: { error: unknown; children?: ReactNode }) {
  if (!error) return null
  const fields = errorFields(error)
  return (
    <div className="k-alert k-alert--error" role="alert">
      {errorText(error)}
      {fields.length > 0 && (
        <ul>
          {fields.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      )}
      {children}
    </div>
  )
}
