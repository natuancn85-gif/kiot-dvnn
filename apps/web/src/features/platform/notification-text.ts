/**
 * Thông báo → câu tiếng Việt + trang mở khi bấm. Máy chủ gửi `template` (mã, có thể là tiếng Anh như `transfer.sent`)
 * và `data`; người dùng KHÔNG BAO GIỜ thấy mã. Module gửi thông báo mới thì thêm mẫu vào `NOTIFICATION_TEXT`.
 */
import type { NotificationDto } from '@kiot/api-client'

type Ctx = { branchName: (id: unknown) => string }
interface Shown {
  title: string
  detail?: string
  /** Trang mở khi bấm (đổi sang chi nhánh của thông báo trước nếu khác). */
  to?: string
  tone?: 'warning' | 'info'
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : '')

/** CR-054: danh sách mở khi bấm cảnh báo hủy chứng từ (`?q=<mã>`). */
const DOC_LIST: Record<string, string> = {
  HD: '/invoices',
  HDO: '/invoices',
  TH: '/returns',
  DH: '/orders',
  PN: '/purchase-receipts',
  THN: '/purchase-returns',
  CH: '/transfers',
  CHN: '/transfers',
  KK: '/stocktakes',
  XH: '/disposals',
  XD: '/internal-issues',
  PT: '/cashbook',
  PC: '/cashbook',
}

/** Câu cảnh báo hủy / sửa chứng từ (dải cảnh báo đầu trang + chuông). */
export function docCancelledText(d: Record<string, unknown>): Shown {
  const code = str(d.code)
  const list = DOC_LIST[str(d.docType)]
  return {
    title: `${str(d.actorName) || 'Nhân viên'} đã ${d.action === 'REPLACE' ? 'sửa' : 'hủy'} ${code}`,
    detail: str(d.reason) ? `Lý do: ${str(d.reason)}` : undefined,
    to: list ? `${list}?q=${encodeURIComponent(code)}` : undefined,
    tone: 'warning',
  }
}

/** CR-054: việc nhạy cảm do người khác Chủ cửa hàng làm (trả hàng, xuất hủy, xuất nội bộ, kiểm kho). */
const ALERT_VERB: Record<string, string> = {
  RETURN: 'lập phiếu trả hàng',
  DISPOSAL: 'hoàn thành phiếu xuất hủy',
  INTERNAL_ISSUE: 'hoàn thành phiếu xuất dùng nội bộ',
  STOCKTAKE: 'cân bằng kho theo phiếu kiểm',
}
export function docAlertText(d: Record<string, unknown>): Shown {
  const code = str(d.code)
  const list = DOC_LIST[str(d.docType)]
  return {
    title: `${str(d.actorName) || 'Nhân viên'} đã ${ALERT_VERB[str(d.kind)] ?? 'làm chứng từ'} ${code}`,
    detail: str(d.summary) || undefined,
    to: list ? `${list}?q=${encodeURIComponent(code)}` : undefined,
    tone: 'warning',
  }
}
/** Các loại thông báo "cần Chủ cửa hàng xem" (chỉ hết khi Chủ cửa hàng bấm Đã xem). */
export const OWNER_ALERT_TEMPLATES = 'doc.cancelled,doc.alert'
export const ownerAlertText = (n: { template: string; data: Record<string, unknown> }): Shown =>
  n.template === 'doc.alert' ? docAlertText(n.data) : docCancelledText(n.data)

export const NOTIFICATION_TEXT: Record<string, (d: Record<string, unknown>, c: Ctx) => Shown> = {
  // CR-054: người khác Chủ cửa hàng hủy / sửa chứng từ đã hoàn thành.
  'doc.cancelled': (d) => docCancelledText(d),
  'doc.alert': (d) => docAlertText(d),
  NEG_STOCK: (d) => ({
    title: `Cảnh báo bán âm kho${str(d.code) ? ` ${str(d.code)}` : ''}`,
    detail: 'Hóa đơn đã bán vượt số tồn — kiểm tra và xử lý.',
    to: '/reports/negative-stock',
    tone: 'warning',
  }),
  // CR-047: hóa đơn offline có dấu hiệu gian lận (sửa giá / giảm giá vượt quyền, bảng giá không được dùng, thu ngân lạ).
  'offline.risky': (d) => ({
    title: `Hóa đơn offline ${str(d.code)} cần xem ngay`,
    detail: Array.isArray(d.reasons)
      ? (d.reasons as unknown[]).map(str).filter(Boolean).join('; ')
      : undefined,
    to: str(d.code)
      ? `/reports/offline-review?q=${encodeURIComponent(str(d.code))}`
      : '/reports/offline-review',
    tone: 'warning',
  }),
  'transfer.sent': (d, c) => ({
    title: `Phiếu chuyển hàng ${str(d.code)} đang chờ nhận`,
    detail: str(d.fromBranchId) ? `Từ ${c.branchName(d.fromBranchId)}` : undefined,
    to: str(d.transferId) ? `/transfers?open=${str(d.transferId)}` : '/transfers',
    tone: 'info',
  }),
  // CR-041: chi nhánh khác chuyển tiền đến — bấm mở Sổ quỹ, danh sách chờ nhận.
  'fund_transfer.sent': (d, c) => ({
    title: `Phiếu chuyển tiền ${str(d.code)} đang chờ nhận`,
    detail: str(d.fromBranchId) ? `Từ ${str(d.fromBranchName) || c.branchName(d.fromBranchId)}` : undefined,
    to: '/cashbook?chuyen=1',
    tone: 'info',
  }),
  'transfer.discrepancy_reported': (d) => ({
    title: `Phiếu chuyển hàng ${str(d.code)} bị báo lệch`,
    detail: str(d.note) || undefined,
    to: str(d.transferId) ? `/transfers?open=${str(d.transferId)}` : '/transfers',
    tone: 'warning',
  }),
  TRANSFER_DISCREPANCY: (d) => ({
    title: `Phiếu chuyển hàng ${str(d.code)} có báo lệch`,
    to: str(d.transferId) ? `/transfers?open=${str(d.transferId)}` : '/transfers',
    tone: 'warning',
  }),
}

/** Câu hiển thị cho 1 thông báo; mẫu chưa khai → câu chung (không lộ mã tiếng Anh). */
export function showNotification(n: NotificationDto, c: Ctx): Shown {
  const f = NOTIFICATION_TEXT[n.template]
  if (f) return f(n.data ?? {}, c)
  const code = str(n.data?.code)
  return { title: code ? `Thông báo về chứng từ ${code}` : 'Thông báo mới từ hệ thống', tone: 'info' }
}
