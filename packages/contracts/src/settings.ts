/**
 * Khóa thiết lập + giá trị mặc định (01-csdl-gd1 §14). platform lưu/đọc; module tự đọc khóa của mình
 * qua SettingsService.get(key, branchId). Khóa mới = thay đổi "thêm vào" (ghi CR).
 * Tiền trong thiết lập (shift_diff_threshold) là số nguyên VNĐ dạng JSON number — đọc bằng toD(String(v)).
 */
export type SettingScope = 'SYSTEM' | 'BRANCH'
export type SettingKind =
  | { type: 'boolean' }
  | { type: 'integer'; min?: number; max?: number }
  | { type: 'enum'; values: readonly string[] }
  /** CR-050 bước 5: chọn nhiều — giá trị là mảng chuỗi (con của `values`, không trùng). */
  | { type: 'set'; values: readonly string[] }

export interface SettingDef {
  scope: SettingScope
  default: unknown
  kind: SettingKind
}

const bool = (scope: SettingScope, d: boolean): SettingDef => ({
  scope,
  default: d,
  kind: { type: 'boolean' },
})
const int = (scope: SettingScope, d: number, min = 0, max?: number): SettingDef => ({
  scope,
  default: d,
  kind: { type: 'integer', min, max },
})
const oneOf = (scope: SettingScope, d: string, values: readonly string[]): SettingDef => ({
  scope,
  default: d,
  kind: { type: 'enum', values },
})

const setOf = (scope: SettingScope, d: readonly string[], values: readonly string[]): SettingDef => ({
  scope,
  default: d,
  kind: { type: 'set', values },
})

/** Loại chứng từ đổi được thời gian giao dịch (khớp TIME_CHANGE_DOC_TYPES của posting-engine). */
export const TXN_TIME_DOC_TYPES = ['HD', 'TH', 'PN', 'THN', 'XH', 'XD'] as const
/** Trường thông tin khách có thể đặt là bắt buộc khi tạo (như KiotViet). */
export const CUSTOMER_REQUIRED_FIELDS = ['phone', 'email', 'gender', 'birthDate', 'address', 'group'] as const

export const SETTING_DEFS = {
  code_rule: oneOf('SYSTEM', 'SEQUENTIAL', ['SEQUENTIAL', 'TIME', 'RANDOM']),
  return_days: int('SYSTEM', 7, 0, 3650),
  // CR-054 (rà gian lận 05/12/2026): mặc định chặn trả hàng quá hạn (trước: chỉ cảnh báo → trả hàng "ảo" hóa đơn cũ).
  return_overdue_rule: oneOf('SYSTEM', 'BLOCK', ['WARN', 'BLOCK']),
  allow_sell_reserved: bool('SYSTEM', false),
  print_quote: bool('SYSTEM', true),
  confirm_before_pay: bool('SYSTEM', false),
  surcharge_enabled: bool('SYSTEM', true),
  cash_rounding: oneOf('BRANCH', 'NONE', ['NONE', 'HUNDRED', 'THOUSAND']),
  debt_limit_mode: oneOf('SYSTEM', 'WARN', ['WARN', 'BLOCK']),
  /** % giảm giá tối đa (dòng / hóa đơn) khi không có quyền sales.discount.limit — S11. CR-057: mặc định 0 = không được giảm. */
  max_discount_ratio: int('SYSTEM', 0, 0, 100),
  block_cash_overdraft: bool('SYSTEM', false),
  vat_enabled: bool('SYSTEM', false),
  vat_entity_type: oneOf('SYSTEM', 'ENTERPRISE', ['ENTERPRISE', 'HOUSEHOLD']),
  vat_method: oneOf('SYSTEM', 'DEDUCTION', ['DEDUCTION', 'DIRECT']),
  vat_default_rate: int('SYSTEM', 8, 0, 100),
  price_includes_vat: bool('SYSTEM', true),
  lot_tracking_enabled: bool('SYSTEM', false),
  /** CR-035: Serial/IMEI bật theo chi nhánh (KV-069). */
  serial_tracking_enabled: bool('BRANCH', false),
  /** KV-070 (CR-032): bật → bán, chuyển, trả hàng nhập, xuất hủy… vẫn làm được khi tồn không đủ (tồn âm, tự bù khi nhập). */
  allow_negative_stock: bool('SYSTEM', false),
  purchase_cost_enabled: bool('SYSTEM', true),
  shift_required: bool('BRANCH', false),
  shift_open_time_editable: bool('SYSTEM', false),
  product_group_scope_enabled: bool('SYSTEM', false),
  owner_manager_mode: bool('SYSTEM', false),
  transfer_overdue_days: int('SYSTEM', 3, 0, 365),
  shift_diff_threshold: int('SYSTEM', 50000, 0),
  period_lock_monthly: bool('SYSTEM', true),
  /** Gói 3 (CR-021) — tích điểm: bật; số tiền (đồng) cho 1 điểm; đổi điểm: bật, giá trị 1 điểm (đồng), số điểm tối thiểu để đổi. */
  loyalty_enabled: bool('SYSTEM', false),
  loyalty_earn_amount: int('SYSTEM', 100000, 1000),
  loyalty_redeem_enabled: bool('SYSTEM', false),
  loyalty_point_value: int('SYSTEM', 1000, 1),
  loyalty_redeem_min_points: int('SYSTEM', 0, 0),
  /** CR-050 bước 5 (như KiotViet): loại chứng từ KHÔNG cho đổi thời gian giao dịch — kể cả Chủ cửa hàng. */
  txn_time_locked_doc_types: setOf('SYSTEM', [], TXN_TIME_DOC_TYPES),
  /** CR-050 bước 5: trường bắt buộc khi tạo khách hàng (tên luôn bắt buộc; chủ dự án 05/12: mặc định bắt buộc cả SĐT). */
  customer_required_fields: setOf('SYSTEM', ['phone'], CUSTOMER_REQUIRED_FIELDS),
} as const satisfies Record<string, SettingDef>

export type SettingKey = keyof typeof SETTING_DEFS
export const SETTING_KEYS = Object.keys(SETTING_DEFS) as SettingKey[]
export const isSettingKey = (k: string): k is SettingKey => k in SETTING_DEFS

/** Trả thông báo lỗi tiếng Việt nếu giá trị không hợp lệ, undefined nếu hợp lệ. */
export function validateSettingValue(key: SettingKey, value: unknown): string | undefined {
  const k = SETTING_DEFS[key].kind as SettingKind
  switch (k.type) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : `${key}: phải là true/false`
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) return `${key}: phải là số nguyên`
      if (k.min !== undefined && value < k.min) return `${key}: tối thiểu ${k.min}`
      if (k.max !== undefined && value > k.max) return `${key}: tối đa ${k.max}`
      return undefined
    case 'enum':
      return typeof value === 'string' && k.values.includes(value)
        ? undefined
        : `${key}: chỉ nhận ${k.values.join(', ')}`
    case 'set':
      return Array.isArray(value) &&
        value.every((x) => typeof x === 'string' && k.values.includes(x)) &&
        new Set(value).size === value.length
        ? undefined
        : `${key}: danh sách chỉ gồm ${k.values.join(', ')}`
  }
}

/** Kết ca: tiền két lệch (khác 0) phải ghi lý do ít nhất bấy nhiêu ký tự (chủ dự án 05/12/2026) — máy bán và máy chủ dùng chung. */
export const SHIFT_REASON_MIN = 5
