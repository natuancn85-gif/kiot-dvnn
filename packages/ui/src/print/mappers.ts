/**
 * Đổi dữ liệu chứng từ (phản hồi API — số dạng CHUỖI) → biến mẫu in. Dùng chung web + máy bán.
 * Kiểu đầu vào chỉ khai các trường cần (khớp cấu trúc DTO của API), nên truyền thẳng dữ liệu chi tiết vào được.
 */
import { type PrintData, moneyToWords } from '@kiot/contracts'
import { toD } from '@kiot/domain-core'
import { formatDateTime, formatMoney, formatQty } from '../format'

export interface ShopInfo {
  /** Tên cửa hàng (chưa có thiết lập riêng → tên chi nhánh). */
  shopName?: string | null
  branchName: string
  address?: string | null
  phone?: string | null
}

export const METHOD_NAMES: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  QR: 'QR',
  POINTS: 'Điểm',
}
const STATUS_NAMES: Record<string, string> = {
  DRAFT: 'Phiếu tạm',
  COMPLETED: 'Hoàn thành',
  BALANCED: 'Đã cân bằng',
  IN_TRANSIT: 'Đang chuyển',
  RECEIVED: 'Đã nhận',
  CANCELLED: 'Đã hủy',
}

const m = (v: string | null | undefined) => formatMoney(v ?? '0')
const nz = (v: string | null | undefined) => !!v && !toD(v).isZero()
const sum = (xs: (string | null | undefined)[]) => xs.reduce((t, x) => t.plus(x ?? '0'), toD(0)).toString()

function common(
  shop: ShopInfo,
  d: { code: string; txnTime: string; note?: string | null },
  by?: string | null,
) {
  return {
    Ten_Cua_Hang: shop.shopName || shop.branchName,
    Ten_Chi_Nhanh: shop.branchName,
    Dia_Chi_Chi_Nhanh: shop.address ?? '',
    Dien_Thoai_Chi_Nhanh: shop.phone ?? '',
    Ma_Chung_Tu: d.code,
    Ngay_Thang_Nam: formatDateTime(d.txnTime),
    Ngay_In: formatDateTime(new Date().toISOString()),
    Nguoi_Lap: by ?? '',
    Ghi_Chu: d.note ?? '',
  }
}

// ───────────── Hóa đơn ─────────────
export interface InvoicePrintInput {
  code: string
  txnTime: string
  note?: string | null
  taxMode: string
  customer: { code?: string; name: string; phone?: string | null; address?: string | null } | null
  cashierName?: string | null
  soldByName?: string | null
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    surchargeTotal: string
    cashRounding: string
    vatTotal: string
    total: string
    paid: string
    debt: string
    customerGiven: string | null
    change: string
  }
  lines: {
    productCode?: string
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    lineDiscount: string
    grossAmount: string
    /** Ghi chú dòng (KV-009) — in sau tên hàng. */
    note?: string | null
  }[]
  payments: { method: string; amount: string }[]
}

export function invoicePrintData(
  shop: ShopInfo,
  d: InvoicePrintInput,
  /** provisional: phiếu tạm tính cho khách xem trước khi trả tiền (KV-015). */
  opts: { reprint?: boolean; provisional?: boolean } = {},
): PrintData {
  const t = d.totals
  const seller = d.soldByName ?? d.cashierName ?? ''
  return {
    vars: {
      ...common(shop, d, d.cashierName),
      Tieu_De: opts.provisional ? 'PHIẾU TẠM TÍNH' : `HÓA ĐƠN BÁN HÀNG${opts.reprint ? ' (IN LẠI)' : ''}`,
      Khach_Hang: d.customer?.name ?? 'Khách lẻ',
      Ma_Khach_Hang: d.customer?.code ?? '',
      Dien_Thoai_Khach: d.customer?.phone ?? '',
      Dia_Chi_Khach: d.customer?.address ?? '',
      Thu_Ngan: d.cashierName ?? '',
      Nguoi_Ban: seller,
      Nguoi_Ban_Khac: d.soldByName && d.soldByName !== d.cashierName ? d.soldByName : '',
      Tong_Tien_Hang: m(t.totalGoods),
      Giam_Gia: nz(sum([t.lineDiscountTotal, t.discount])) ? m(sum([t.lineDiscountTotal, t.discount])) : '',
      Thu_Khac: nz(t.surchargeTotal) ? m(t.surchargeTotal) : '',
      Nhan_Thue: d.taxMode === 'INCLUSIVE' ? 'Trong đó thuế GTGT' : 'Thuế GTGT',
      Thue_GTGT: d.taxMode !== 'NONE' && nz(t.vatTotal) ? m(t.vatTotal) : '',
      Lam_Tron: nz(t.cashRounding) ? m(t.cashRounding) : '',
      Khach_Can_Tra: m(t.total),
      Khach_Da_Tra: m(t.paid),
      Tien_Khach_Dua: t.customerGiven ? m(t.customerGiven) : '',
      Tien_Thua: nz(t.change) ? m(t.change) : '',
      Con_No: nz(t.debt) ? m(t.debt) : '',
      Tong_Tien_Bang_Chu: moneyToWords(t.total),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode ?? '',
        Ten_Hang: l.note?.trim() ? `${l.productName} (${l.note.trim()})` : l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.unitPrice),
        Giam_Gia_Dong: nz(l.lineDiscount) ? m(l.lineDiscount) : '',
        Thanh_Tien: m(l.grossAmount),
      })),
      Thanh_Toan: d.payments
        .filter((p) => nz(p.amount))
        .map((p) => ({ Phuong_Thuc: METHOD_NAMES[p.method] ?? p.method, So_Tien: m(p.amount) })),
    },
  }
}

// ───────────── Trả hàng ─────────────
export interface ReturnPrintInput {
  code: string
  txnTime: string
  note?: string | null
  invoice: { code: string } | null
  customer: { name: string } | null
  createdByName?: string | null
  totals: { totalReturn: string; returnFee: string; discount: string; refundAmount: string }
  lines: {
    productCode?: string
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    refundGross: string
  }[]
  /** Đã trả khách (Σ phiếu chi không đảo); trống = bằng cần trả. */
  paid?: string
}
export function returnPrintData(shop: ShopInfo, d: ReturnPrintInput): PrintData {
  const t = d.totals
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Ma_Hoa_Don: d.invoice?.code ?? '',
      Khach_Hang: d.customer?.name ?? 'Khách lẻ',
      Tong_Tien_Hang: m(t.totalReturn),
      Phi_Tra_Hang: nz(t.returnFee) ? m(t.returnFee) : '',
      Giam_Gia: nz(t.discount) ? m(t.discount) : '',
      Can_Tra_Khach: m(t.refundAmount),
      Da_Tra_Khach: m(d.paid ?? t.refundAmount),
      Tong_Tien_Bang_Chu: moneyToWords(t.refundAmount),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode ?? '',
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.unitPrice),
        Thanh_Tien: m(l.refundGross),
      })),
    },
  }
}

// ───────────── Nhập hàng / trả hàng nhập ─────────────
export interface PurchasePrintInput {
  code: string
  txnTime: string
  note?: string | null
  supplier: { name: string } | null
  warehouseName?: string | null
  createdByName?: string | null
  totals: {
    totalGoods: string
    discount: string
    supplierCosts: string
    totalPayable: string
    paid: string
    debt: string
  }
  lines: {
    productCode: string
    productName: string
    unitName: string
    qty: string
    unitPrice: string
    lineAmount: string
    lineDiscount: string
  }[]
}
export function purchasePrintData(shop: ShopInfo, d: PurchasePrintInput): PrintData {
  const t = d.totals
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Nha_Cung_Cap: d.supplier?.name ?? '',
      Kho: d.warehouseName ?? '',
      Tong_Tien_Hang: m(t.totalGoods),
      Giam_Gia: nz(t.discount) ? m(t.discount) : '',
      Chi_Phi_Nhap: nz(t.supplierCosts) ? m(t.supplierCosts) : '',
      Can_Tra_NCC: m(t.totalPayable),
      Da_Tra_NCC: m(t.paid),
      Con_No: nz(t.debt) ? m(t.debt) : '',
      Tong_Tien_Bang_Chu: moneyToWords(t.totalPayable),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.unitPrice),
        Giam_Gia_Dong: nz(l.lineDiscount) ? m(l.lineDiscount) : '',
        Thanh_Tien: m(toD(l.lineAmount).minus(l.lineDiscount).toString()),
      })),
    },
  }
}
/** CR-066: phiếu đặt hàng nhập. */
export interface PurchaseOrderPrintInput {
  code: string
  txnTime: string
  note?: string | null
  statusText: string
  expectedDate: string | null
  supplier: { name: string; phone?: string | null } | null
  createdByName?: string | null
  totalGoods: string
  discount: string
  costTotal: string
  payable: string
  depositPaid: string
  lines: {
    productCode: string
    productName: string
    unitName: string | null
    qty: string
    unitPrice: string
    lineAmount: string
    discount: string
  }[]
}
export function purchaseOrderPrintData(shop: ShopInfo, d: PurchaseOrderPrintInput): PrintData {
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Nha_Cung_Cap: d.supplier?.name ?? '',
      Dien_Thoai_NCC: d.supplier?.phone ?? '',
      Ngay_Du_Kien: d.expectedDate ? d.expectedDate.split('-').reverse().join('/') : '',
      Trang_Thai: d.statusText,
      Tong_Tien_Hang: m(d.totalGoods),
      Giam_Gia: nz(d.discount) ? m(d.discount) : '',
      Chi_Phi_Nhap: nz(d.costTotal) ? m(d.costTotal) : '',
      Can_Tra_NCC: m(d.payable),
      Da_Tra_NCC: nz(d.depositPaid) ? m(d.depositPaid) : '',
      Tong_Tien_Bang_Chu: moneyToWords(d.payable),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName ?? '',
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.unitPrice),
        Giam_Gia_Dong: nz(l.discount) ? m(l.discount) : '',
        Thanh_Tien: m(toD(l.lineAmount).minus(l.discount).toString()),
      })),
    },
  }
}
export interface SupplierReturnPrintInput {
  code: string
  txnTime: string
  note?: string | null
  supplier: { name: string } | null
  warehouseName?: string | null
  createdByName?: string | null
  totalReturn: string
  refundableCosts: string
  supplierPaid: string
  lines: {
    productCode: string
    productName: string
    unitName: string
    qty: string
    returnPrice: string
    returnValue: string
  }[]
}
export function supplierReturnPrintData(shop: ShopInfo, d: SupplierReturnPrintInput): PrintData {
  const payable = sum([d.totalReturn, d.refundableCosts])
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Nha_Cung_Cap: d.supplier?.name ?? '',
      Kho: d.warehouseName ?? '',
      Tong_Tien_Hang: m(d.totalReturn),
      Can_Tra_NCC: m(payable),
      Da_Tra_NCC: m(d.supplierPaid),
      Tong_Tien_Bang_Chu: moneyToWords(payable),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.returnPrice),
        Thanh_Tien: m(l.returnValue),
      })),
    },
  }
}

// ───────────── Kho ─────────────
export interface TransferPrintInput {
  code: string
  txnTime: string
  note?: string | null
  status: string
  receivedAt: string | null
  fromBranchName: string
  fromWarehouseName: string
  toBranchName: string
  toWarehouseName: string
  totalQty: string
  totalValue?: string
  createdByName?: string | null
  lines: {
    productCode: string
    productName: string
    unitName: string
    qty: string
    transferPrice?: string
    value?: string
  }[]
  discrepancies?: { status: string; note: string }[]
}
export function transferPrintData(shop: ShopInfo, d: TransferPrintInput): PrintData {
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Kho_Chuyen: `${d.fromBranchName} — ${d.fromWarehouseName}`,
      Kho_Nhan: `${d.toBranchName} — ${d.toWarehouseName}`,
      Ngay_Nhan: d.receivedAt ? formatDateTime(d.receivedAt) : '',
      Trang_Thai: STATUS_NAMES[d.status] ?? d.status,
      Tong_So_Luong: formatQty(d.totalQty),
      Tong_Gia_Tri: d.totalValue === undefined ? '' : m(d.totalValue),
      Bao_Lech: (d.discrepancies ?? [])
        .filter((x) => x.status === 'OPEN')
        .map((x) => x.note)
        .join('; '),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: l.transferPrice === undefined ? '' : m(l.transferPrice),
        Thanh_Tien: l.value === undefined ? '' : m(l.value),
      })),
    },
  }
}
export interface StocktakePrintInput {
  code: string
  txnTime: string
  note?: string | null
  status: string
  balancedAt: string | null
  warehouseName: string
  createdByName?: string | null
  totalActual: string
  totalIncrease: string
  totalDecrease: string
  totalDiffValue?: string
  lines: {
    productCode: string
    productName: string
    unitName: string
    snapshotQty: string
    actualQty: string | null
    diffQty: string | null
    diffValue?: string | null
  }[]
}
export function stocktakePrintData(shop: ShopInfo, d: StocktakePrintInput): PrintData {
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Kho: d.warehouseName,
      Trang_Thai: STATUS_NAMES[d.status] ?? d.status,
      Ngay_Can_Bang: d.balancedAt ? formatDateTime(d.balancedAt) : '',
      Tong_Thuc_Te: formatQty(d.totalActual),
      Tong_Lech_Tang: formatQty(d.totalIncrease),
      Tong_Lech_Giam: formatQty(d.totalDecrease),
      Tong_Lech:
        d.totalDiffValue === undefined
          ? formatQty(sum([d.totalIncrease, d.totalDecrease]))
          : m(d.totalDiffValue),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        Ton_Kho: formatQty(l.snapshotQty),
        Thuc_Te: l.actualQty === null ? '' : formatQty(l.actualQty),
        SL_Lech: l.diffQty === null ? '' : formatQty(l.diffQty),
        Gia_Tri_Lech: l.diffValue == null ? '' : m(l.diffValue),
      })),
    },
  }
}
export interface IssuePrintInput {
  code: string
  txnTime: string
  note?: string | null
  warehouseName: string
  categoryName: string
  createdByName?: string | null
  totalValue?: string
  lines: {
    productCode: string
    productName: string
    unitName: string
    qty: string
    unitCost?: string
    value?: string
  }[]
}
export function issuePrintData(shop: ShopInfo, d: IssuePrintInput): PrintData {
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Kho: d.warehouseName,
      Ly_Do: d.categoryName,
      Tong_So_Luong: formatQty(sum(d.lines.map((l) => l.qty))),
      Tong_Gia_Tri: d.totalValue === undefined ? '' : m(d.totalValue),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.productCode,
        Ten_Hang: l.productName,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: l.unitCost === undefined ? '' : m(l.unitCost),
        Thanh_Tien: l.value === undefined ? '' : m(l.value),
      })),
    },
  }
}

// ───────────── Phiếu thu / chi ─────────────
export interface CashDocPrintInput {
  code: string
  txnTime: string
  note?: string | null
  fundName: string
  voucherTypeName: string
  method: string
  amount: string
  payerPayeeName: string | null
  sourceDocCode?: string | null
  createdByName?: string | null
}
export function cashDocPrintData(shop: ShopInfo, d: CashDocPrintInput): PrintData {
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Nguoi_Nop_Nhan: d.payerPayeeName ?? '',
      Loai_Thu_Chi: d.voucherTypeName,
      Quy: d.fundName,
      Phuong_Thuc: METHOD_NAMES[d.method] ?? d.method,
      Chung_Tu_Goc: d.sourceDocCode ?? '',
      So_Tien: m(d.amount),
      Tong_Tien_Bang_Chu: moneyToWords(d.amount),
    },
  }
}

// ───────────── Phiếu bàn giao ca ─────────────
export interface ShiftPrintInput {
  code: string
  userName: string
  openedAt: string
  closedAt: string | null
  openingCash: string
  expectedCash: string
  actualCash: string | null
  difference: string | null
  differenceReason: string | null
  note: string | null
  cashIn: string
  cashOut: string
  invoiceCount: number
  invoiceTotal: string
  invoiceDebt: string
  returnCount: number
  returnTotal: string
  totals: { kind: string; method: string; amount: string }[]
  cashCounts: { denomination: number; count: number }[]
  cancelledAfterClose: { code: string }[]
}
const KIND_NAMES: Record<string, string> = {
  SALE: 'Bán hàng',
  RETURN: 'Trả hàng',
  RECEIPT: 'Thu khác',
  PAYMENT: 'Chi',
}
export function shiftPrintData(shop: ShopInfo, d: ShiftPrintInput): PrintData {
  return {
    vars: {
      ...common(shop, { code: d.code, txnTime: d.closedAt ?? d.openedAt, note: d.note }, d.userName),
      Nhan_Vien: d.userName,
      Gio_Mo_Ca: formatDateTime(d.openedAt),
      Gio_Ket_Ca: d.closedAt ? formatDateTime(d.closedAt) : '(chưa kết ca)',
      So_Hoa_Don: String(d.invoiceCount),
      Doanh_Thu: m(d.invoiceTotal),
      Ban_No: nz(d.invoiceDebt) ? m(d.invoiceDebt) : '',
      So_Phieu_Tra: d.returnCount ? String(d.returnCount) : '',
      Tien_Tra_Hang: m(d.returnTotal),
      Tien_Dau_Ca: m(d.openingCash),
      Thu_Tien_Mat: m(d.cashIn),
      Chi_Tien_Mat: m(d.cashOut),
      Tien_Mat_Du_Kien: m(d.expectedCash),
      Tien_Mat_Thuc_Te: d.actualCash === null ? '' : m(d.actualCash),
      Chenh_Lech: d.difference === null ? '' : m(d.difference),
      Ly_Do_Chenh_Lech: d.differenceReason ?? '',
      So_Menh_Gia: String(d.cashCounts.length || ''),
      Huy_Sau_Ket_Ca: d.cancelledAfterClose.map((x) => x.code).join(', '),
    },
    lists: {
      Tong_Ca: d.totals.map((t) => ({
        Loai: KIND_NAMES[t.kind] ?? t.kind,
        Phuong_Thuc: METHOD_NAMES[t.method] ?? t.method,
        So_Tien: m(t.amount),
      })),
      Menh_Gia: d.cashCounts.map((c) => ({
        Menh_Gia: m(String(c.denomination)),
        So_To: String(c.count),
        Thanh_Tien: m(toD(c.denomination).times(c.count).toString()),
      })),
    },
  }
}

// ───────────── Tem mã vạch ─────────────
export interface LabelItem {
  code: string
  name: string
  barcode: string | null
  price: string
  unitName?: string | null
  copies: number
}
/** Mỗi tem = 1 dòng của danh sách `Dong`; hình mã vạch ở biến `{Ma_Vach_SVG}` (đuôi _SVG = HTML thô). */
export function labelPrintData(
  shop: ShopInfo,
  items: LabelItem[],
  svgOf: (code: string) => string,
): PrintData {
  const rows: Record<string, string>[] = []
  for (const it of items) {
    const code = it.barcode || it.code
    const svg = svgOf(code)
    for (let i = 0; i < it.copies; i++)
      rows.push({
        Ten_Hang: it.name,
        Ma_Hang: it.code,
        Ma_Vach: code,
        Gia_Ban: m(it.price),
        Don_Vi: it.unitName ?? '',
        Ma_Vach_SVG: svg,
      })
  }
  return { vars: { Ten_Cua_Hang: shop.shopName || shop.branchName }, lists: { Dong: rows } }
}

// ───────────── Phiếu đặt hàng (KV-072) ─────────────
export interface OrderPrintInput {
  code: string
  txnTime: string
  note?: string | null
  expectedAt: string | null
  customerName: string | null
  customerCode: string | null
  createdByName: string | null
  phone: string | null
  receiverName: string | null
  receiverPhone: string | null
  deliveryAddress: string | null
  totalGoods: string
  lineDiscountTotal: string
  discount: string
  total: string
  deposit: string
  depositUsed: string
  lines: {
    code: string
    name: string
    unitName: string
    qty: string
    unitPrice: string
    lineAmount: string
    lineDiscount: string
    note: string | null
  }[]
}

export function orderPrintData(shop: ShopInfo, d: OrderPrintInput): PrintData {
  const off = sum([d.lineDiscountTotal, d.discount])
  const left = toD(d.total).minus(d.deposit)
  return {
    vars: {
      ...common(shop, d, d.createdByName),
      Khach_Hang: d.customerName ?? 'Khách lẻ',
      Ma_Khach_Hang: d.customerCode ?? '',
      Nguoi_Nhan: d.receiverName ?? d.customerName ?? '',
      Dien_Thoai_Nhan: d.receiverPhone ?? d.phone ?? '',
      Dia_Chi_Giao: d.deliveryAddress ?? '',
      Ngay_Hen_Giao: d.expectedAt ? formatDateTime(d.expectedAt) : '',
      Tong_Tien_Hang: m(d.totalGoods),
      Giam_Gia: nz(off) ? m(off) : '',
      Khach_Can_Tra: m(d.total),
      Tien_Coc: nz(d.deposit) ? m(d.deposit) : '',
      Con_Phai_Tra: m((left.isNegative() ? toD(0) : left).toString()),
      Tong_Tien_Bang_Chu: moneyToWords(d.total),
    },
    lists: {
      Dong: d.lines.map((l) => ({
        Ma_Hang: l.code,
        Ten_Hang: l.note?.trim() ? `${l.name} (${l.note.trim()})` : l.name,
        Don_Vi: l.unitName,
        So_Luong: formatQty(l.qty),
        Don_Gia: m(l.unitPrice),
        Giam_Gia_Dong: nz(l.lineDiscount) ? m(l.lineDiscount) : '',
        Thanh_Tien: m(toD(l.lineAmount).minus(l.lineDiscount).toString()),
      })),
    },
  }
}
