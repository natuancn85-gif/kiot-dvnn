/** Mã lỗi chung (hợp đồng tích hợp mục 6). Module thêm mã mới bằng CR. */
export const ERROR_CODES = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  PERMISSION_DENIED: 403,
  BRANCH_SCOPE_DENIED: 403,
  NOT_FOUND: 404,
  VERSION_CONFLICT: 409,
  IDEMPOTENCY_IN_PROGRESS: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  DOC_STATUS_INVALID: 422,
  PERIOD_LOCKED: 422,
  CANCEL_NOT_ALLOWED_AGE: 422,
  EINVOICE_ISSUED: 422,
  EINVOICE_PROCESSING: 422,
  STOCK_INSUFFICIENT: 422,
  SUPPLIER_RETURN_EXCEEDS_STOCK: 422,
  RETURN_EXCEEDS_SOLD: 422,
  RETURN_PERIOD_EXPIRED: 422,
  DEBT_LIMIT_EXCEEDED: 422,
  WALKIN_DEBT_NOT_ALLOWED: 422,
  DUPLICATE_PHONE: 422,
  SERIAL_UNAVAILABLE: 422,
  SERIAL_DUPLICATE: 422,
  SERIAL_REQUIRED: 422,
  LOT_REQUIRED: 422,
  PRICE_CHANGED: 422,
  TRANSFER_HAS_DISCREPANCY: 422,
  TIME_CHANGE_NEGATIVE_STOCK: 422,
  RECALC_CHAIN_LOCKED: 422,
  OFFLINE_DOC_NOT_SYNCED: 422,
  CASH_OVERDRAFT: 422,
  // S05 (CR-002, thêm vào)
  ACCESS_TIME_DENIED: 401,
  TWO_FACTOR_REQUIRED: 401,
  BRANCH_INACTIVE: 422,
  WAREHOUSE_HAS_STOCK: 422,
  DUPLICATE_VALUE: 422,
  ENTITY_IN_USE: 422,
  // S16 (CR-012, thêm vào): ca làm việc
  SHIFT_NOT_OPEN: 422,
  SHIFT_ALREADY_OPEN: 422,
  SHIFT_CLOSED: 422,
  // Gói 2 (CR-020, thêm vào): voucher
  VOUCHER_INVALID: 422,
  POINTS_NOT_ENOUGH: 422,
  // S21 (CR-016, thêm vào): bảo mật đăng nhập
  LOGIN_LOCKED: 429,
  TWO_FACTOR_SETUP_REQUIRED: 403,
  // CR-044 (thêm vào): chứng từ gốc còn phiếu trả hiệu lực → không hủy / sửa
  DOC_HAS_ACTIVE_RETURNS: 422,
  INTERNAL_ERROR: 500,
} as const
export type ErrorCode = keyof typeof ERROR_CODES

export interface ErrorBody {
  code: ErrorCode
  message: string
  details?: Record<string, unknown>
}

/** Lỗi nghiệp vụ ném từ handler / bộ ghi sổ; tầng API đổi thành ErrorBody + HTTP status. */
export class DomainError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message)
    this.name = 'DomainError'
  }
  get httpStatus(): number {
    return ERROR_CODES[this.code]
  }
}
