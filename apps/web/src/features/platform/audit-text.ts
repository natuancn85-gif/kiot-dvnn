/**
 * KV-073 — Lịch sử thao tác viết thành câu cho chủ cửa hàng đọc ("Sửa khách hàng KH001: Tên: A → B; Điện thoại: … → …"),
 * thay cho cột Trước / Sau dạng dữ liệu thô (vẫn giữ ở cột ẩn + file xuất).
 */

export const ACTIONS: Record<string, string> = {
  CREATE: 'Thêm',
  UPDATE: 'Sửa',
  DELETE: 'Xóa',
  CANCEL: 'Hủy',
  LOGIN: 'Đăng nhập',
  LOGIN_FAILED: 'Đăng nhập sai',
  LOGOUT: 'Đăng xuất',
  EXPORT: 'Xuất file',
  PRINT: 'In',
  POST: 'Ghi chứng từ',
  REPLACE: 'Sửa chứng từ',
  ACTIVATE: 'Cho hoạt động',
  DEACTIVATE: 'Ngừng',
  PERMISSION: 'Phân quyền',
  LOCK: 'Khóa sổ',
  TIME_CHANGE: 'Đổi thời gian',
}

export const ENTITIES: Record<string, string> = {
  pos_cart: 'giỏ hàng tạm tính (máy bán)',
  branch: 'chi nhánh',
  brand: 'thương hiệu',
  cash_fund: 'quỹ tiền',
  category: 'nhóm hàng',
  customer: 'khách hàng',
  cash_voucher_type: 'loại thu chi',
  customer_group: 'nhóm khách',
  negative_stock_alert: 'cảnh báo bán âm kho',
  customer_group_members: 'thành viên nhóm khách',
  customer_import: 'file khách hàng',
  device: 'máy bán hàng',
  invoice: 'hóa đơn',
  order: 'đơn đặt hàng',
  price_book: 'bảng giá',
  price_book_items: 'giá trong bảng giá',
  print_template: 'mẫu in',
  product: 'hàng hóa',
  product_import: 'file hàng hóa',
  promotion: 'khuyến mại',
  purchase_cost_type: 'loại chi phí nhập',
  purchase_receipt: 'phiếu nhập',
  role: 'vai trò',
  sale_channels: 'kênh bán',
  setting: 'thiết lập',
  shelf: 'vị trí hàng',
  shift: 'ca làm việc',
  stocktake: 'phiếu kiểm kho',
  supplier: 'nhà cung cấp',
  supplier_group: 'nhóm nhà cung cấp',
  supplier_import: 'file nhà cung cấp',
  surcharge_types: 'loại thu khác',
  transfer_discrepancies: 'báo lệch chuyển hàng',
  transfers: 'phiếu chuyển hàng',
  user: 'người dùng',
  user_access_window: 'giờ được đăng nhập',
  user_session: 'thiết bị đăng nhập',
  user_product_group: 'nhóm hàng được bán',
  voucher: 'voucher',
  voucher_campaign: 'đợt phát hành voucher',
  warehouse: 'kho',
  // CR-037: Thuế & Kế toán
  tax_profile: 'thông tin người nộp thuế',
  tax_category_group: 'ngành nghề tính thuế',
  tax_declaration: 'tờ khai thuế',
  einvoice_account: 'kết nối hóa đơn điện tử',
  einvoice: 'hóa đơn điện tử',
  // NV1 (CR-038): nhân viên.
  employee: 'nhân viên',
  work_shift: 'ca làm việc (nhân viên)',
  work_schedule: 'lịch làm việc',
  attendance: 'chấm công',
  commission_table: 'bảng hoa hồng',
  paysheet: 'bảng lương',
  payslip: 'phiếu lương',
}

const FIELDS: Record<string, string> = {
  provisionalTotal: 'Tổng tiền đã in tạm tính',
  invoiceTotal: 'Tổng tiền hóa đơn',
  items: 'Hàng trong giỏ',
  suppliersUngrouped: 'Số NCC chuyển về không nhóm',
  name: 'Tên',
  code: 'Mã',
  phone: 'Điện thoại',
  phone2: 'Điện thoại 2',
  email: 'Email',
  address: 'Địa chỉ',
  status: 'Trạng thái',
  note: 'Ghi chú',
  price: 'Giá',
  basePrice: 'Giá bán',
  salePrice: 'Giá bán',
  costPrice: 'Giá vốn',
  barcode: 'Mã vạch',
  unit: 'Đơn vị',
  categoryId: 'Nhóm hàng',
  groupIds: 'Nhóm khách',
  discount: 'Giảm giá',
  discountRatio: 'Giảm giá (%)',
  displayName: 'Tên hiển thị',
  username: 'Tên đăng nhập',
  roleId: 'Vai trò',
  value: 'Giá trị',
  debtLimit: 'Hạn mức nợ',
  taxCode: 'Mã số thuế',
  birthday: 'Ngày sinh',
  gender: 'Giới tính',
  isActive: 'Đang dùng',
  reason: 'Lý do',
  sellerId: 'Người bán',
  channelId: 'Kênh bán',
  taxpayerName: 'Tên người nộp thuế',
  hkdMethod: 'Cách tính thuế',
  defaultGroup: 'Ngành nghề mặc định',
  taxOffice: 'Cơ quan thuế',
  series: 'Ký hiệu hóa đơn',
  autoIssue: 'Tự phát hành',
  units: 'Đơn vị quy đổi',
  barcodes: 'Mã vạch phụ',
  attributes: 'Thuộc tính',
  components: 'Thành phần combo',
  brandId: 'Thương hiệu',
  shelfIds: 'Vị trí',
}

/** Trường kỹ thuật không đưa vào câu. */
const BO_QUA = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'createdBy',
  'updatedBy',
  'txid',
  'passwordHash',
  'deletedAt',
])

function giaTri(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(trống)'
  if (typeof v === 'boolean') return v ? 'có' : 'không'
  if (Array.isArray(v)) return v.length ? v.map(giaTri).join(', ') : '(trống)'
  if (typeof v === 'object') return JSON.stringify(v)
  const s = String(v)
  return s.length > 60 ? `${s.slice(0, 57)}…` : s
}

const laObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

const SO = /^-?\d+(\.\d+)?$/
/** Bỏ số 0 thừa của số dạng chuỗi ("10000.0000" = "10000"); trống / null / chưa có coi như nhau. */
function chuan(v: unknown): unknown {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'string' && SO.test(v)) return v.includes('.') ? v.replace(/\.?0+$/, '') : v
  return v
}
const laDanhSachDong = (v: unknown): v is Record<string, unknown>[] =>
  Array.isArray(v) && v.some((x) => laObj(x))

/** Hai giá trị coi là không đổi? Danh sách dòng (đơn vị quy đổi, thuộc tính…): chỉ so các trường mà bản "sau" có. */
function nhuNhau(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const x = Array.isArray(a) ? a : []
    const y = Array.isArray(b) ? b : []
    return x.length === y.length && y.every((v, i) => nhuNhau(x[i], v))
  }
  if (laObj(b)) return laObj(a) && Object.keys(b).every((k) => b[k] === undefined || nhuNhau(a[k], b[k]))
  return JSON.stringify(chuan(a)) === JSON.stringify(chuan(b))
}

/** Các thay đổi "Tên: A → B" giữa trước và sau (tối đa `toiDa` mục). */
export function thayDoi(before: unknown, after: unknown, toiDa = 6): string[] {
  if (!laObj(before) || !laObj(after)) return []
  const out: string[] = []
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => !BO_QUA.has(k))
  for (const k of keys) {
    // "Sau" thường chỉ là phần người dùng gửi lên, "trước" là cả bản ghi (CR-056): trường không gửi = không đổi,
    // không được tính là thay đổi (trước đây sinh hàng chục dòng giả, đẩy thay đổi giá vào "… và N mục khác").
    if (!(k in after) || after[k] === undefined) continue
    const a = before[k]
    const b = after[k]
    if (nhuNhau(a, b)) continue
    if (laDanhSachDong(a) || laDanhSachDong(b)) {
      out.push(`${FIELDS[k] ?? k}: đã thay đổi`)
      continue
    }
    out.push(`${FIELDS[k] ?? k}: ${giaTri(a)} → ${giaTri(b)}`)
  }
  return out.length > toiDa ? [...out.slice(0, toiDa), `… và ${out.length - toiDa} mục khác`] : out
}

export interface AuditRow {
  action: string
  entityType: string
  entityCode: string | null
  before: unknown
  after: unknown
}

interface BranchRoleAudit {
  branchId: string
  branchName?: string | null
  roleName?: string | null
  overrides?: { key: string; granted: boolean }[]
}

/** CR-040: "CN A: Thu ngân (+2 / −1 quyền riêng); CN B: bỏ" — so trước / sau theo chi nhánh. */
export function moTaPhanQuyen(before: unknown, after: unknown): string {
  const truoc = (Array.isArray(before) ? before : []) as BranchRoleAudit[]
  const sau = (laObj(after) && Array.isArray(after.branchRoles) ? after.branchRoles : []) as BranchRoleAudit[]
  const ten = (x: BranchRoleAudit) =>
    x.branchName ?? truoc.find((y) => y.branchId === x.branchId)?.branchName ?? 'chi nhánh'
  const out: string[] = []
  for (const x of sau) {
    const ov = x.overrides ?? []
    const cong = ov.filter((o) => o.granted).length
    const tru = ov.length - cong
    const rieng = ov.length
      ? ` (${[cong ? `+${cong}` : '', tru ? `−${tru}` : ''].filter(Boolean).join(' / ')} quyền riêng)`
      : ''
    out.push(`${ten(x)}: ${x.roleName ?? 'vai trò'}${rieng}`)
  }
  for (const x of truoc) if (!sau.some((y) => y.branchId === x.branchId)) out.push(`${ten(x)}: bỏ`)
  return out.join('; ')
}

/** Câu mô tả 1 dòng lịch sử thao tác. */
export function moTaThaoTac(r: AuditRow): string {
  const act = ACTIONS[r.action] ?? r.action
  const ent = ENTITIES[r.entityType] ?? r.entityType
  if (r.action === 'LOGOUT' && r.entityType === 'user_session' && laObj(r.after)) {
    const n = Number(r.after.sessions ?? 0)
    return r.after.all
      ? `Đăng xuất người dùng khỏi mọi thiết bị (${n})`
      : 'Đăng xuất người dùng khỏi 1 thiết bị'
  }
  if (r.action === 'LOGIN' || r.action === 'LOGIN_FAILED' || r.action === 'LOGOUT') return act
  if (r.action === 'PERMISSION' && r.entityType === 'user') {
    const ct = moTaPhanQuyen(r.before, r.after)
    return `Phân quyền người dùng ${r.entityCode ?? ''}${ct ? `: ${ct}` : ''}`
  }
  const ten =
    (laObj(r.after) && typeof r.after.name === 'string' && r.after.name) ||
    (laObj(r.before) && typeof r.before.name === 'string' && r.before.name) ||
    ''
  const dau = [act, ent, r.entityCode, ten && r.entityCode !== ten ? `(${ten})` : '']
    .filter(Boolean)
    .join(' ')
  const ct = r.action === 'UPDATE' || r.action === 'REPLACE' ? thayDoi(r.before, r.after) : []
  // Xóa vị trí hàng: kèm số hàng bị gỡ khỏi vị trí (CR-056).
  const go = r.action === 'DELETE' && r.entityType === 'shelf' && laObj(r.before) ? r.before.products : 0
  if (typeof go === 'number' && go > 0) return `${dau} — gỡ khỏi ${go} hàng hóa`
  return ct.length ? `${dau}: ${ct.join('; ')}` : dau
}
