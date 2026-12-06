/**
 * Thông báo → câu tiếng Việt + trang mở khi bấm. Máy chủ gửi `template` (mã, có thể là tiếng Anh như `transfer.sent`)
 * và `data`; người dùng KHÔNG BAO GIỜ thấy mã. Module gửi thông báo mới thì thêm mẫu vào `NOTIFICATION_TEXT`.
 */
import type { NotificationDto } from '@kiot/api-client'
import { formatMoney } from '@kiot/ui'

type Ctx = { branchName: (id: unknown) => string }
interface Shown {
  title: string
  detail?: string
  /** Trang mở khi bấm (đổi sang chi nhánh của thông báo trước nếu khác). */
  to?: string
  tone?: 'warning' | 'info'
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : '')
/** Số tiền (chuỗi) → có dấu chấm ngăn nghìn; trống / sai → '0'. */
const tien = (v: unknown) => (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? formatMoney(v) : '0')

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
  CUSTOMER: '/customers',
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
  CART_DISCARDED: 'in tạm tính rồi bỏ giỏ hàng',
  PAID_LESS: 'lập hóa đơn thấp hơn phiếu tạm tính đã in:',
  POINTS_MANY: 'tích điểm nhiều lần trong ngày cho khách',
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
  // CR-057: nhân viên giảm giá / bán dưới giá trên hóa đơn.
  'sales.discount_given': (d) => ({
    title: `Hóa đơn ${str(d.code)} có giảm giá ${tien(d.total)} đ`,
    detail: [
      str(d.by) ? `Người bán: ${str(d.by)}` : '',
      str(d.customerName) ? `Khách: ${str(d.customerName)}` : '',
      tien(d.lineDiscount) !== '0' ? `Giảm trên dòng: ${tien(d.lineDiscount)}` : '',
      tien(d.docDiscount) !== '0' ? `Giảm cả hóa đơn: ${tien(d.docDiscount)}` : '',
      tien(d.priceCut) !== '0' ? `Bán dưới giá niêm yết: ${tien(d.priceCut)}` : '',
      `Khách phải trả: ${tien(d.payable)}`,
      d.offline === true ? 'Hóa đơn bán lúc mất mạng' : '',
    ]
      .filter(Boolean)
      .join(' · '),
    to: str(d.code) ? `/invoices?q=${encodeURIComponent(str(d.code))}` : '/invoices',
    tone: 'warning',
  }),
  // CR-058: tiền đầu ca khác số ca trước đếm được lúc kết.
  'shift.opening_differs': (d) => ({
    title: `Ca ${str(d.code)}: tiền đầu ca ${tien(d.openingCash)} khác ca trước để lại ${tien(d.prevCash)}`,
    detail: [
      str(d.by) ? `Người mở ca: ${str(d.by)}` : '',
      str(d.prevCode) ? `Ca trước: ${str(d.prevCode)}${str(d.prevBy) ? ` (${str(d.prevBy)})` : ''}` : '',
      'Nếu tiền đã nộp về quỹ thì bỏ qua',
    ]
      .filter(Boolean)
      .join(' · '),
    to: '/shifts',
    tone: 'warning',
  }),
  // CR-057: phiếu trả hàng có hoàn thu khác (phụ thu).
  'sales.surcharge_refunded': (d) => ({
    title: `Phiếu trả ${str(d.code)} hoàn ${tien(d.amount)} đ thu khác`,
    detail: [
      str(d.by) ? `Người lập: ${str(d.by)}` : '',
      str(d.invoiceCode) ? `Hóa đơn gốc: ${str(d.invoiceCode)}` : '',
      str(d.customerName) ? `Khách: ${str(d.customerName)}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    to: str(d.code) ? `/returns?q=${encodeURIComponent(str(d.code))}` : '/returns',
    tone: 'warning',
  }),
  // CR-056: phiếu thu / chi công nợ bị sửa / hủy bằng quyền Sổ quỹ (người làm không có quyền Thanh toán nợ).
  'cashbook.debt_voucher_changed': (d) => ({
    title:
      d.action === 'cancel'
        ? `Phiếu công nợ ${str(d.code)} vừa bị hủy`
        : `Phiếu công nợ ${str(d.code)} vừa bị sửa`,
    detail: [
      str(d.by) ? `Người làm: ${str(d.by)} (chỉ có quyền Sổ quỹ)` : 'Người làm chỉ có quyền Sổ quỹ',
      str(d.partnerName) ? `Đối tác: ${str(d.partnerName)}` : '',
      d.action === 'cancel'
        ? `Số tiền: ${str(d.oldAmount)}`
        : str(d.oldAmount) === str(d.newAmount)
          ? `Số tiền: ${str(d.oldAmount)} (không đổi)`
          : `Số tiền: ${str(d.oldAmount)} → ${str(d.newAmount)}`,
      str(d.reason) ? `Lý do: ${str(d.reason)}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    to: str(d.code) ? `/cashbook?q=${encodeURIComponent(str(d.code).replace(/\.\d+$/, ''))}` : '/cashbook',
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
