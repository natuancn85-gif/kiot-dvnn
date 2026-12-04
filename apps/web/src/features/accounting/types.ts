/** Kiểu dữ liệu màn hình Thuế & Kế toán (CR-037) — khớp API /api/v1/accounting. Tiền / SL luôn là chuỗi. */
export type GroupCode = 'GOODS' | 'SERVICE' | 'RENTAL' | 'PRODUCTION' | 'OTHER'

export interface TaxGroup {
  code: GroupCode
  label: string
  vatRate: string
  pitRate: string
}
export interface TaxProfile {
  branchId: string
  branchName: string
  taxpayerType: 'HOUSEHOLD' | 'ENTERPRISE'
  hkdMethod: 'RATE' | 'PROFIT'
  taxpayerName: string | null
  taxCode: string | null
  address: string | null
  phone: string | null
  email: string | null
  bankAccount: string | null
  taxOffice: string | null
  defaultGroup: GroupCode
  isDefault: boolean
}
export interface CategoryGroups {
  groups: TaxGroup[]
  defaultGroup: GroupCode
  categories: {
    id: string
    name: string
    parentId: string | null
    groupCode: GroupCode | null
    effectiveGroup: GroupCode
  }[]
}

export interface Declaration {
  id: string
  code: string
  form: 'HKD_QUARTER' | 'HKD_YEAR'
  year: number
  quarter: number | null
  revision: number
  status: 'DRAFT' | 'SUBMITTED'
  revenue: string
  vat: string
  pit: string
  note: string | null
  createdAt: string
  submittedAt: string | null
  data?: DeclarationPreview
}
export interface QuarterLine {
  group: GroupCode
  label: string
  revenue: string
  vatRate: string
  vat: string
  pitDeduction: string
  pitRate: string
  pit: string
}
export interface QuarterResult {
  quarter: number
  method: 'RATE' | 'PROFIT'
  effectiveMethod: 'RATE' | 'PROFIT'
  revenue: string
  cumulativeBefore: string
  cumulativeRevenue: string
  belowThreshold: boolean
  lines: QuarterLine[]
  vat: string
  pit: string
  expenses?: string
  taxableIncome?: string
  profitRate?: string
  notes: string[]
}
export interface DeclarationPreview {
  form: 'HKD_QUARTER' | 'HKD_YEAR'
  year: number
  quarter: number | null
  from: string
  to: string
  taxpayer: TaxProfile
  method: 'RATE' | 'PROFIT'
  quarters: QuarterResult[]
  revenue: string
  vat: string
  pit: string
  revenueNoticeOnly: boolean
  title: string
  note: string
}

export interface EInvoiceRow {
  invoiceId: string
  code: string
  txnTime: string
  customerName: string | null
  customerTaxCode: string | null
  total: string
  vatTotal: string
  status: string
  eInvoiceStatus: string
  documentId: string | null
  series: string | null
  invoiceNo: string | null
  errorMessage: string | null
}
export interface Buyer {
  name: string | null
  organization: string | null
  taxCode: string | null
  address: string | null
  email: string | null
  phone: string | null
}
export interface EInvoiceDoc {
  id: string
  invoiceId: string
  invoiceCode: string
  accountName: string
  provider: string
  status: 'PENDING' | 'ISSUED' | 'ERROR'
  buyer: Buyer
  total: string
  vatTotal: string
  templateCode: string | null
  series: string | null
  invoiceNo: string | null
  lookupCode: string | null
  issuedAt: string | null
  errorMessage: string | null
  attempts: number
  createdAt: string
}
export interface IssueOutcome {
  invoiceId: string
  documentId: string | null
  status: 'PENDING' | 'ISSUED' | 'ERROR' | 'SKIPPED'
  message: string | null
}
export interface ProviderInfo {
  code: string
  name: string
  available: boolean
  note: string
  fields: { key: string; label: string; secret: boolean }[]
}
export interface EInvoiceAccount {
  id: string
  name: string
  provider: string
  providerName: string
  taxCode: string
  templateCode: string | null
  series: string
  branchIds: string[] | null
  autoIssue: boolean
  status: 'ACTIVE' | 'INACTIVE'
  configKeys: string[]
}

/** Trạng thái HĐĐT của hóa đơn (cột invoices.e_invoice_status). */
export const E_STATUS: Record<string, { label: string; tone?: 'success' | 'danger' | 'warning' | 'info' }> = {
  NONE: { label: 'Chưa phát hành' },
  DRAFT: { label: 'Chưa phát hành' },
  PROCESSING: { label: 'Đang phát hành', tone: 'info' },
  ISSUED: { label: 'Đã phát hành', tone: 'success' },
  SENT: { label: 'Đã gửi người mua', tone: 'success' },
  ACCEPTED: { label: 'Cơ quan thuế đã cấp mã', tone: 'success' },
  REJECTED: { label: 'Bị từ chối', tone: 'danger' },
  ERROR: { label: 'Lỗi phát hành', tone: 'danger' },
}
