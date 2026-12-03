/** Mã loại chứng từ (hợp đồng tích hợp mục 8; 01-csdl-gd1 mục 12). */
export const DOC_TYPES = [
  'HD',
  'HDO',
  'TH',
  'PN',
  'THN',
  'CH',
  /** Nhận hàng chuyển (S15, CR-011): ghi sổ bên nhận của phiếu CH — cùng id + mã với phiếu chuyển. */
  'CHN',
  'KK',
  'XH',
  'XD',
  'SX',
  'PT',
  'PC',
  'CKTT',
  'DCN',
  'KC',
  'DH',
  'DHN',
] as const
export type DocType = (typeof DOC_TYPES)[number]

export const DOC_STATUSES = [
  'DRAFT',
  'COMPLETED',
  'IN_TRANSIT',
  'RECEIVED',
  'PROCESSING',
  'CANCELLED',
] as const
export type DocStatus = (typeof DOC_STATUSES)[number]

export const DOC_SOURCES = ['web', 'pos', 'offline', 'api', 'import'] as const
export type DocSource = (typeof DOC_SOURCES)[number]

export const PAYMENT_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'CARD',
  'WALLET',
  'QR',
  'POINTS',
  'VOUCHER',
  'COUPON',
  /** Gói 5 (CR-023): trừ tiền cọc của phiếu đặt hàng — không qua quỹ (QĐ-06). */
  'DEPOSIT',
] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const PARTNER_TYPES = ['CUSTOMER', 'SUPPLIER', 'DELIVERY'] as const
export type PartnerType = (typeof PARTNER_TYPES)[number]

export const TAX_MODES = ['INCLUSIVE', 'EXCLUSIVE', 'NONE'] as const
export type TaxMode = (typeof TAX_MODES)[number]

export const STOCK_STEP_KINDS = ['OUT', 'IN_PRICED', 'IN_AT_CURRENT', 'SUPPLIER_RETURN'] as const
export type StockStepKind = (typeof STOCK_STEP_KINDS)[number]

export const E_INVOICE_STATUSES = [
  'NONE',
  'DRAFT',
  'PROCESSING',
  'ISSUED',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'ERROR',
] as const
export type EInvoiceStatus = (typeof E_INVOICE_STATUSES)[number]

/** Tiền tố mã + tên sequence (01-csdl-gd1 §12, §13.1). HDO dùng device_seq. */
export const CODE_SEQUENCES: Partial<Record<DocType | 'SP' | 'KH' | 'NCC' | 'CB' | 'M', string>> = {
  HD: 'seq_code_hd',
  TH: 'seq_code_th',
  PN: 'seq_code_pn',
  THN: 'seq_code_thn',
  CH: 'seq_code_ch',
  KK: 'seq_code_kk',
  XH: 'seq_code_xh',
  XD: 'seq_code_xd',
  SX: 'seq_code_sx',
  PT: 'seq_code_pt',
  PC: 'seq_code_pc',
  CKTT: 'seq_code_cktt',
  DCN: 'seq_code_dcn',
  KC: 'seq_code_kc',
  DH: 'seq_code_dh',
  DHN: 'seq_code_dhn',
  SP: 'seq_code_sp',
  KH: 'seq_code_kh',
  NCC: 'seq_code_ncc',
  CB: 'seq_code_cb',
  M: 'seq_code_m',
}

/** Định dạng mã tuần tự: tiền tố + số đệm 6 chữ số (HD000123). */
export function formatCode(prefix: string, n: bigint | string): string {
  return prefix + String(n).padStart(6, '0')
}
