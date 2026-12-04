/**
 * CR-037: dữ liệu hóa đơn bán để lập hóa đơn điện tử (module accounting gọi qua sales/index.ts — không tự đọc bảng của sales).
 * Chỉ đọc. Tiền giữ dạng chuỗi (NUMERIC). Người mua mặc định lấy từ hồ sơ khách (thông tin xuất HĐĐT, MST, tên đơn vị).
 */
import type pg from 'pg'
import { toD } from '@kiot/domain-core'

type Db = Pick<pg.Pool, 'query'>

export interface EInvoiceSourceLine {
  lineNo: number
  productCode: string
  productName: string
  unitName: string
  qty: string
  unitPrice: string
  /** Thành tiền sau giảm giá (chưa thuế nếu tính thuế riêng). */
  preTaxAmount: string
  vatRate: string
  vatAmount: string
  grossAmount: string
  /** Hàng tặng (giảm 100%). */
  isGift: boolean
}
export interface EInvoiceBuyer {
  name: string | null
  organization: string | null
  taxCode: string | null
  address: string | null
  email: string | null
  phone: string | null
}
export interface EInvoiceSource {
  invoiceId: string
  code: string
  branchId: string
  status: string
  eInvoiceStatus: string
  txnTime: string
  customerId: string | null
  taxMode: string
  preTaxTotal: string
  vatTotal: string
  grossTotal: string
  surchargeTotal: string
  total: string
  buyer: EInvoiceBuyer
  lines: EInvoiceSourceLine[]
}

const s = (v: unknown) => String(v ?? '0')
const t = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export async function readInvoiceForEInvoice(db: Db, invoiceId: string): Promise<EInvoiceSource | null> {
  const h = (
    await db.query(
      `SELECT i.id, i.code, i.branch_id, i.status, i.e_invoice_status, i.txn_time, i.customer_id, i.tax_mode,
              i.pre_tax_total::text, i.vat_total::text, i.gross_total::text, i.surcharge_total::text, i.total::text,
              c.name AS c_name, c.organization AS c_org, c.tax_code AS c_tax, c.address AS c_addr, c.email AS c_email,
              c.phone AS c_phone, c.einvoice_info AS c_einv
       FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.id = $1`,
      [invoiceId],
    )
  ).rows[0] as Record<string, unknown> | undefined
  if (!h) return null
  const lines = await db.query(
    `SELECT l.line_no, p.code, p.full_name, p.unit_name, l.qty::text, l.unit_price::text, l.pre_tax_amount::text,
            l.vat_rate::text, l.vat_amount::text, l.gross_amount::text, l.net_amount::text, l.line_amount::text
     FROM invoice_lines l JOIN products p ON p.id = l.product_id WHERE l.invoice_id = $1 ORDER BY l.line_no`,
    [invoiceId],
  )
  const e = (h.c_einv ?? {}) as Record<string, unknown>
  return {
    invoiceId: h.id as string,
    code: h.code as string,
    branchId: h.branch_id as string,
    status: h.status as string,
    eInvoiceStatus: h.e_invoice_status as string,
    txnTime: (h.txn_time as Date).toISOString(),
    customerId: (h.customer_id as string) ?? null,
    taxMode: h.tax_mode as string,
    preTaxTotal: s(h.pre_tax_total),
    vatTotal: s(h.vat_total),
    grossTotal: s(h.gross_total),
    surchargeTotal: s(h.surcharge_total),
    total: s(h.total),
    buyer: {
      name: t(e.buyerName) ?? t(h.c_name),
      organization: t(e.organization) ?? t(h.c_org),
      taxCode: t(e.taxCode) ?? t(h.c_tax),
      address: t(e.address) ?? t(h.c_addr),
      email: t(e.email) ?? t(h.c_email),
      phone: t(e.phone) ?? t(h.c_phone),
    },
    lines: lines.rows.map((l: Record<string, unknown>) => ({
      lineNo: l.line_no as number,
      productCode: l.code as string,
      productName: l.full_name as string,
      unitName: l.unit_name as string,
      qty: s(l.qty),
      unitPrice: s(l.unit_price),
      preTaxAmount: s(l.pre_tax_amount),
      vatRate: s(l.vat_rate),
      vatAmount: s(l.vat_amount),
      grossAmount: s(l.gross_amount),
      isGift: toD(s(l.net_amount)).isZero() && !toD(s(l.line_amount)).isZero(),
    })),
  }
}

export interface EInvoiceListRow {
  invoiceId: string
  code: string
  txnTime: string
  customerName: string | null
  customerTaxCode: string | null
  total: string
  vatTotal: string
  status: string
  eInvoiceStatus: string
}

/**
 * Danh sách hóa đơn bán để phát hành HĐĐT (mới nhất trước). `from`/`to` là ngày (giờ Việt Nam); `eStatus` lọc trạng thái HĐĐT.
 * Hóa đơn đã hủy không hiện (không phát hành được). Phân trang bằng con trỏ `txnTime|id`.
 */
export async function listInvoicesForEInvoice(
  db: Db,
  q: {
    branchId: string
    from: string
    to: string
    eStatus?: string[]
    q?: string
    cursor?: string
    limit: number
  },
): Promise<{ items: EInvoiceListRow[]; nextCursor: string | null }> {
  const p: unknown[] = [q.branchId, q.from, q.to]
  let where = `i.branch_id = $1 AND i.status = 'COMPLETED'
    AND i.txn_time >= ($2::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    AND i.txn_time < (($3::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`
  if (q.eStatus?.length) {
    p.push(q.eStatus)
    where += ` AND i.e_invoice_status = ANY($${p.length})`
  }
  if (q.q?.trim()) {
    p.push(`%${q.q.trim()}%`)
    where += ` AND (i.code ILIKE $${p.length} OR c.name ILIKE $${p.length} OR c.phone ILIKE $${p.length})`
  }
  if (q.cursor) {
    const [ts, id] = q.cursor.split('|')
    p.push(ts, id)
    where += ` AND (i.txn_time, i.id) < ($${p.length - 1}::timestamptz, $${p.length}::uuid)`
  }
  p.push(q.limit + 1)
  const r = await db.query(
    `SELECT i.id, i.code, i.txn_time, c.name AS cname, c.tax_code AS ctax, i.total::text, i.vat_total::text, i.status,
            i.e_invoice_status
     FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
     WHERE ${where} ORDER BY i.txn_time DESC, i.id DESC LIMIT $${p.length}`,
    p,
  )
  const rows = r.rows.slice(0, q.limit) as Record<string, unknown>[]
  const last = rows[rows.length - 1]
  return {
    items: rows.map((x) => ({
      invoiceId: x.id as string,
      code: x.code as string,
      txnTime: (x.txn_time as Date).toISOString(),
      customerName: (x.cname as string) ?? null,
      customerTaxCode: (x.ctax as string) ?? null,
      total: x.total as string,
      vatTotal: x.vat_total as string,
      status: x.status as string,
      eInvoiceStatus: x.e_invoice_status as string,
    })),
    nextCursor:
      r.rows.length > q.limit && last
        ? `${(last.txn_time as Date).toISOString()}|${last.id as string}`
        : null,
  }
}
