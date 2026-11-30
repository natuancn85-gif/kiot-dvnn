/**
 * Hủy chứng từ (QĐ-11 = B): dựng bút toán đảo TỪ CÁC DÒNG SỔ ĐÃ LƯU, mang thời điểm hủy.
 * Ngày gốc giữ nguyên; giá trị dòng đảo lấy theo dòng gốc (reversalStep) → không phải chạy lại giá vốn.
 */
import { DomainError, type PaymentMethod, type StockStepKind } from '@kiot/contracts'
import { money, reversalStep, toD } from '@kiot/domain-core'
import type { LockedSnapshot } from './snapshot'
import { buildStockLines, checkStockAvailable } from './snapshot'
import {
  emptyPlan,
  type CancelMeta,
  type HandlerProductColumn,
  type LineReturnTable,
  type LedgerPlan,
  type LockKeys,
  type PartnerKey,
  type SavedDocRef,
  type Tx,
  type Violation,
} from './types'

export interface OriginalEntries {
  stock: {
    id: string
    branch_id: string
    warehouse_id: string
    product_id: string
    lot_id: string | null
    is_lot_tracked: boolean
    doc_line_id: string | null
    step_kind: StockStepKind
    qty_change: string
    value_change: string
    partner_type: string | null
    partner_id: string | null
  }[]
  partner: { id: string; partner_type: 'CUSTOMER' | 'SUPPLIER'; partner_id: string; amount_change: string }[]
  vouchers: {
    id: string
    code: string
    direction: 'IN' | 'OUT'
    fund_id: string
    method: PaymentMethod
    amount: string
    system_code: string | null
    voucher_type_id: string
    partner_type: string | null
    partner_id: string | null
    payer_payee_name: string | null
    business_result: boolean
    txn_time: Date
  }[]
  points: {
    id: string
    customer_id: string
    points_change: string
    reason: string
    doc_line_id: string | null
  }[]
  customerSales: { id: string; customer_id: string; invoiced: string; net: string; invoice_count: number }[]
  lineReturns: {
    id: string
    target_table: string
    target_line_id: string
    qty: string
    gross: string
    pre_tax: string
    vat: string
    points: string
  }[]
  metrics: {
    id: string
    target: 'BRANCH' | 'PRODUCT'
    metric: string
    method: string
    product_id: string | null
    amount: string
  }[]
}

/** Đọc các dòng sổ còn hiệu lực của chứng từ (chưa bị đảo, không phải dòng đảo). Gọi SAU khi đã khóa dòng chứng từ. */
export async function loadOriginal(tx: Tx, docType: string, docId: string): Promise<OriginalEntries> {
  const stock = await tx.query<OriginalEntries['stock'][number]>(
    `SELECT m.id, m.branch_id, m.warehouse_id, m.product_id, m.lot_id, p.is_lot_tracked, m.doc_line_id, m.step_kind,
            m.qty_change::text, m.value_change::text, m.partner_type, m.partner_id
     FROM stock_movements m JOIN products p ON p.id = m.product_id
     WHERE m.doc_type = $1 AND m.doc_id = $2 AND m.reverses_movement_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)
     ORDER BY m.seq`,
    [docType, docId],
  )
  const partner = await tx.query<OriginalEntries['partner'][number]>(
    `SELECT l.id, l.partner_type, l.partner_id, l.amount_change::text
     FROM partner_ledger l
     WHERE l.doc_type = $1 AND l.doc_id = $2 AND l.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM partner_ledger r WHERE r.reverses_entry_id = l.id)
     ORDER BY l.seq`,
    [docType, docId],
  )
  const vouchers = await tx.query<OriginalEntries['vouchers'][number]>(
    `SELECT v.id, v.code, v.direction, v.fund_id, v.method, v.amount::text, t.system_code, v.voucher_type_id, v.partner_type, v.partner_id,
            v.payer_payee_name, v.business_result, v.txn_time
     FROM cash_vouchers v JOIN cash_voucher_types t ON t.id = v.voucher_type_id
     WHERE v.source_doc_type = $1 AND v.source_doc_id = $2 AND v.status = 'COMPLETED' AND v.reverses_voucher_id IS NULL
     ORDER BY v.seq`,
    [docType, docId],
  )
  const points = await tx.query<OriginalEntries['points'][number]>(
    `SELECT l.id, l.customer_id, l.points_change::text, l.reason, l.doc_line_id
     FROM point_ledger l
     WHERE l.doc_type = $1 AND l.doc_id = $2 AND l.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM point_ledger r WHERE r.reverses_entry_id = l.id)
     ORDER BY l.seq`,
    [docType, docId],
  )
  const customerSales = await tx.query<OriginalEntries['customerSales'][number]>(
    `SELECT e.id, e.customer_id, e.invoiced::text, e.net::text, e.invoice_count FROM customer_sale_entries e
     WHERE e.doc_type = $1 AND e.doc_id = $2 AND e.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM customer_sale_entries r WHERE r.reverses_entry_id = e.id)
     ORDER BY e.seq`,
    [docType, docId],
  )
  const lineReturns = await tx.query<OriginalEntries['lineReturns'][number]>(
    `SELECT e.id, e.target_table, e.target_line_id, e.qty::text, e.gross::text, e.pre_tax::text, e.vat::text, e.points::text
     FROM line_return_entries e
     WHERE e.doc_type = $1 AND e.doc_id = $2 AND e.reverses_entry_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM line_return_entries r WHERE r.reverses_entry_id = e.id)
     ORDER BY e.seq`,
    [docType, docId],
  )
  const metrics = await tx.query<OriginalEntries['metrics'][number]>(
    `SELECT m.id::text, m.target, m.metric, m.method, m.product_id, m.amount::text
     FROM posted_doc_metrics m
     WHERE m.doc_type = $1 AND m.doc_id = $2 AND m.reverses_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM posted_doc_metrics r WHERE r.reverses_id = m.id)
     ORDER BY m.id`,
    [docType, docId],
  )
  return {
    stock: stock.rows,
    partner: partner.rows,
    vouchers: vouchers.rows,
    points: points.rows,
    customerSales: customerSales.rows,
    lineReturns: lineReturns.rows,
    metrics: metrics.rows,
  }
}

const isPartnerType = (t: string | null): t is 'CUSTOMER' | 'SUPPLIER' => t === 'CUSTOMER' || t === 'SUPPLIER'

export function cancelLockKeys(o: OriginalEntries, meta: Pick<CancelMeta, 'cancelLinkedVouchers'>): LockKeys {
  const partners: PartnerKey[] = [
    ...o.partner.map((p) => ({ type: p.partner_type, id: p.partner_id })),
    ...o.points.map((p) => ({ type: 'CUSTOMER' as const, id: p.customer_id })),
    ...o.customerSales.map((p) => ({ type: 'CUSTOMER' as const, id: p.customer_id })),
  ]
  if (!meta.cancelLinkedVouchers)
    for (const v of o.vouchers)
      if (isPartnerType(v.partner_type) && v.partner_id)
        partners.push({ type: v.partner_type, id: v.partner_id })
  return {
    stock: o.stock.map((m) => ({
      branchId: m.branch_id,
      warehouseId: m.warehouse_id,
      productId: m.product_id,
    })),
    lots: o.stock
      .filter((m) => m.is_lot_tracked)
      .map((m) => ({ warehouseId: m.warehouse_id, productId: m.product_id })),
    partners,
  }
}

/**
 * Dấu công nợ khi GIỮ phiếu thu/chi (không hủy kèm):
 * khách: phiếu thu → khách có tiền gửi (−), phiếu chi → khách nợ (+);
 * NCC: phiếu chi → NCC nợ lại cửa hàng (−), phiếu thu → cửa hàng nợ NCC (+).
 */
function keptVoucherSign(partnerType: 'CUSTOMER' | 'SUPPLIER', dir: 'IN' | 'OUT'): 1 | -1 {
  if (partnerType === 'CUSTOMER') return dir === 'IN' ? -1 : 1
  return dir === 'OUT' ? -1 : 1
}

export function buildReversalPlan(
  o: OriginalEntries,
  snap: LockedSnapshot,
  saved: SavedDocRef,
  meta: Pick<CancelMeta, 'cancelLinkedVouchers'>,
  opts: { countCancelled: boolean } = { countCancelled: true },
): { plan: LedgerPlan; violations: Violation[]; keptVouchers: string[] } {
  const plan = emptyPlan()
  const violations: Violation[] = []
  plan.stock = buildStockLines(
    snap,
    o.stock.map((m) => {
      const step = reversalStep({ kind: m.step_kind, qty: m.qty_change, valueChange: m.value_change })
      return {
        warehouseId: m.warehouse_id,
        productId: m.product_id,
        kind: step.kind,
        qty: step.qty,
        value: step.value,
        docLineId: m.doc_line_id,
        reversesMovementId: m.id,
        ...(m.is_lot_tracked ? { lotId: m.lot_id } : {}),
        ...(isPartnerType(m.partner_type) && m.partner_id
          ? { partner: { type: m.partner_type, id: m.partner_id } }
          : {}),
      }
    }),
  )
  // Hủy chứng từ đưa hàng vào kho mà tồn hiện tại không đủ để trừ lại → chặn (online).
  violations.push(...checkStockAvailable(plan, snap, 'web'))

  plan.partner = o.partner.map((p) => ({
    type: p.partner_type,
    partnerId: p.partner_id,
    amountChange: money(toD(p.amount_change).neg()),
    reversesEntryId: p.id,
  }))

  const keptVouchers: string[] = []
  for (const v of o.vouchers) {
    if (meta.cancelLinkedVouchers) {
      plan.cash.push({
        fundId: v.fund_id,
        direction: v.direction,
        amount: money(v.amount),
        method: v.method,
        voucherTypeId: v.voucher_type_id,
        ...(v.payer_payee_name ? { payerPayeeName: v.payer_payee_name } : {}),
        ...(v.system_code ? { voucherType: v.system_code } : {}),
        affectsPnl: v.business_result,
        reversesVoucherId: v.id,
        note: `Hủy ${saved.code}`,
        ...(isPartnerType(v.partner_type) && v.partner_id
          ? {
              partner: {
                type: v.partner_type,
                id: v.partner_id,
                ...(v.payer_payee_name ? { name: v.payer_payee_name } : {}),
              },
            }
          : {}),
      })
    } else if (isPartnerType(v.partner_type) && v.partner_id) {
      keptVouchers.push(v.id)
      plan.partner.push({
        type: v.partner_type,
        partnerId: v.partner_id,
        amountChange: money(toD(v.amount).times(keptVoucherSign(v.partner_type, v.direction))),
        asDoc: { docType: v.direction === 'IN' ? 'PT' : 'PC', docId: v.id, code: v.code, time: v.txn_time },
      })
    } else {
      violations.push({
        code: 'WALKIN_DEBT_NOT_ALLOWED',
        message: 'Khách lẻ không giữ số dư (QĐ-13): phải hủy kèm phiếu thu/chi',
        details: { voucherId: v.id },
      })
    }
  }

  plan.points = o.points.map((p) => ({
    customerId: p.customer_id,
    pointsChange: toD(p.points_change).neg(),
    reason: `Hủy ${saved.code}`,
    reversesEntryId: p.id,
    ...(p.doc_line_id ? { docLineId: p.doc_line_id } : {}),
  }))
  plan.customerSales = o.customerSales.map((c) => ({
    customerId: c.customer_id,
    invoiced: money(toD(c.invoiced).neg()),
    net: money(toD(c.net).neg()),
    count: -c.invoice_count,
    reversesEntryId: c.id,
  }))
  plan.lineReturns = o.lineReturns.map((r) => ({
    table: r.target_table as LineReturnTable,
    lineId: r.target_line_id,
    qty: toD(r.qty).neg(),
    gross: money(toD(r.gross).neg()),
    preTax: money(toD(r.pre_tax).neg()),
    vat: money(toD(r.vat).neg()),
    points: toD(r.points).neg(),
    reversesEntryId: r.id,
  }))
  for (const m of o.metrics) {
    if (m.target === 'BRANCH')
      plan.metrics.push({
        metric: m.metric as LedgerPlan['metrics'][number]['metric'],
        method: m.method,
        amount: toD(m.amount).neg(),
        reversesId: m.id,
      })
    else
      plan.productStats.push({
        productId: m.product_id!,
        column: m.metric as HandlerProductColumn,
        amount: toD(m.amount).neg(),
        reversesId: m.id,
      })
  }
  if (opts.countCancelled) plan.metrics.push({ metric: 'CANCELLED_COUNT', amount: toD(1) })
  return { plan, violations, keptVouchers }
}

/**
 * Gỡ phân bổ công nợ của chứng từ bị hủy: trả lại số đã trừ cho chứng từ phía bên kia,
 * rồi đưa khoản nợ/khoản có của chính chứng từ về 0. Phần còn lại bộ ghi sổ tự phân bổ lại ở cuối giao dịch.
 */
export async function unwindDocDebt(
  tx: Tx,
  docType: string,
  docId: string,
  at: Date,
  by: { docType: string; docId: string },
): Promise<void> {
  const r = await tx.query<{
    credit_doc_type: string
    credit_doc_id: string
    debit_doc_type: string
    debit_doc_id: string
    amount: string
  }>(
    `UPDATE debt_allocations SET reversed_at = $3, reversed_by_doc_type = $4, reversed_by_doc_id = $5
     WHERE reversed_at IS NULL AND ((credit_doc_type = $1 AND credit_doc_id = $2) OR (debit_doc_type = $1 AND debit_doc_id = $2))
     RETURNING credit_doc_type, credit_doc_id, debit_doc_type, debit_doc_id, amount::text`,
    [docType, docId, at, by.docType, by.docId],
  )
  for (const a of r.rows) {
    const otherIsDebit = a.credit_doc_type === docType && a.credit_doc_id === docId
    const [t, id, side] = otherIsDebit
      ? [a.debit_doc_type, a.debit_doc_id, 'DEBIT']
      : [a.credit_doc_type, a.credit_doc_id, 'CREDIT']
    if (t === docType && id === docId) continue
    await tx.query(
      `UPDATE open_debt_items SET remaining = remaining + $4, updated_at = now() WHERE doc_type = $1 AND doc_id = $2 AND side = $3`,
      [t, id, side, a.amount],
    )
  }
  await tx.query(
    `UPDATE open_debt_items SET remaining = 0, updated_at = now() WHERE doc_type = $1 AND doc_id = $2`,
    [docType, docId],
  )
}

/** Đánh dấu phiếu thu/chi gốc đã hủy (phiếu đảo đã ghi ở executePlan). */
export async function markVouchersCancelled(tx: Tx, ids: string[], actorId: string, at: Date): Promise<void> {
  if (!ids.length) return
  const r = await tx.query(
    `UPDATE cash_vouchers SET status = 'CANCELLED', cancelled_by = $2, cancelled_at = $3
     WHERE id = ANY($1::uuid[]) AND status = 'COMPLETED'`,
    [ids, actorId, at],
  )
  if (r.rowCount !== ids.length)
    throw new DomainError('DOC_STATUS_INVALID', 'Phiếu thu/chi đã bị hủy trước đó')
}
