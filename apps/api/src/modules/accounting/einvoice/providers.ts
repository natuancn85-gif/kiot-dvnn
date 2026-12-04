/**
 * Chỗ cắm nhà cung cấp hóa đơn điện tử (CR-037). Mỗi nhà cung cấp = 1 lớp cài `EInvoiceProvider`, khai vào `PROVIDERS`.
 *
 * Quy ước cho bản cài thật:
 * - `issue` phải chống trùng theo `ref` (id chứng từ HĐĐT của app): gửi lại cùng `ref` → trả lại hóa đơn đã phát hành, không tạo mới.
 * - Lỗi mạng / máy chủ nhà cung cấp bận → ném `ProviderError` với `retryable: true` (việc nền gửi lại sau).
 *   Lỗi dữ liệu (MST sai, thiếu ký hiệu…) → `retryable: false` → hóa đơn về trạng thái "Lỗi", người dùng sửa rồi phát hành lại.
 * - Không gọi trong giao dịch ghi sổ (luật cứng): service gọi sau khi đã commit trạng thái "đang phát hành".
 * - Thông tin đăng nhập nằm ở `einvoice_accounts.config` (không trả ra API).
 *
 * Hiện chỉ có `SANDBOX` (thử nghiệm: cấp số giả, KHÔNG gửi cơ quan thuế). Các nhà cung cấp khác chờ thông tin tài khoản.
 */
import type { EInvoiceBuyer, EInvoiceSourceLine } from '../../sales'

export interface EInvoicePayload {
  invoiceCode: string
  issueDate: string
  taxMode: string
  buyer: EInvoiceBuyer
  lines: EInvoiceSourceLine[]
  surchargeTotal: string
  preTaxTotal: string
  vatTotal: string
  total: string
  seller: { name: string | null; taxCode: string; address: string | null }
}
export interface EInvoiceAccountInfo {
  id: string
  provider: string
  taxCode: string
  templateCode: string | null
  series: string
  config: Record<string, unknown>
}
export interface IssueResult {
  providerRef: string
  /** Nhà cung cấp không cấp số → service tự đánh số tăng dần theo ký hiệu (chỉ dùng cho SANDBOX). */
  invoiceNo: string | null
  lookupCode: string | null
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message)
  }
}

export interface EInvoiceProvider {
  readonly code: string
  issue(ref: string, account: EInvoiceAccountInfo, payload: EInvoicePayload): Promise<IssueResult>
}

export interface ProviderInfo {
  code: string
  name: string
  /** false = chưa tích hợp (cần thông tin tài khoản / tài liệu API của nhà cung cấp). */
  available: boolean
  note: string
  /** Các ô thông tin kết nối cần nhập (lưu vào config). */
  fields: { key: string; label: string; secret: boolean }[]
}

/** MST: 10 số, 10 số + "-" + 3 số (chi nhánh), hoặc 12 số (số định danh cá nhân). */
export const TAX_CODE_RE = /^(\d{10}(-\d{3})?|\d{12})$/

class SandboxProvider implements EInvoiceProvider {
  readonly code = 'SANDBOX'
  async issue(ref: string, _account: EInvoiceAccountInfo, payload: EInvoicePayload): Promise<IssueResult> {
    await Promise.resolve()
    const tax = payload.buyer?.taxCode
    if (tax && !TAX_CODE_RE.test(tax))
      throw new ProviderError(`Mã số thuế người mua "${tax}" không đúng định dạng`, false)
    if (!payload.lines?.length) throw new ProviderError('Hóa đơn không có dòng hàng', false)
    return {
      providerRef: `SB-${ref}`,
      invoiceNo: null,
      lookupCode: ref.replace(/-/g, '').slice(0, 12).toUpperCase(),
    }
  }
}

const IMPLEMENTED: Record<string, EInvoiceProvider> = { SANDBOX: new SandboxProvider() }

const LOGIN_FIELDS = [
  { key: 'url', label: 'Địa chỉ dịch vụ', secret: false },
  { key: 'username', label: 'Tài khoản', secret: false },
  { key: 'password', label: 'Mật khẩu', secret: true },
]

export const PROVIDERS: ProviderInfo[] = [
  {
    code: 'SANDBOX',
    name: 'Thử nghiệm (không gửi cơ quan thuế)',
    available: true,
    note: 'Cấp số hóa đơn giả để chạy thử quy trình. Không có giá trị pháp lý.',
    fields: [],
  },
  ...[
    ['VIETTEL', 'Viettel S-Invoice'],
    ['VNPT', 'VNPT Invoice'],
    ['MISA', 'MISA meInvoice'],
    ['BKAV', 'BKAV eHoadon'],
    ['OTHER', 'Nhà cung cấp khác'],
  ].map(([code, name]) => ({
    code: code!,
    name: name!,
    available: false,
    note: 'Chưa tích hợp — cần tài khoản và tài liệu kết nối của nhà cung cấp.',
    fields: LOGIN_FIELDS,
  })),
]

export function providerFor(code: string): EInvoiceProvider | undefined {
  return IMPLEMENTED[code]
}
