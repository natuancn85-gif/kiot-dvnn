/**
 * Handler ghi sổ phiếu nhập hàng PN (S09, 05 C4a): sổ kho (nhập có giá — IN_PRICED), công nợ NCC, phiếu chi tự động.
 * Giá trị từng dòng đã tính sẵn bằng computeReceipt (thuần) — handler chỉ dựng kế hoạch ghi sổ.
 * Mở phiếu sửa = replace với KEEP_WITH_VERSION: giữ mã + id, tăng phiên bản, bản cũ lưu ở purchase_receipt_versions.
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  applyDocSerials,
  buildStockLines,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'
import type { ReceiptAmounts } from './calc'

export interface PurchaseDoc {
  id: string
  /** Mã của phiếu tạm (hoàn thành phiếu tạm giữ mã đã cấp). */
  presetCode?: string | null
  branchId: string
  warehouseId: string
  supplierId: string | null
  supplierName: string | null
  amounts: ReceiptAmounts
  /** id từng dòng (cùng thứ tự amounts.lines) — sinh tất định từ khóa lệnh. */
  lineIds: string[]
  /** CR-035: serial từng dòng (cùng thứ tự amounts.lines); null = không có. Đã kiểm số lượng ở service khi nhập hàng. */
  serials?: (string[] | null)[]
  payment: { fundId: string; fundIsCash: boolean; method: PaymentMethod } | null
  blockOverdraft: boolean
  note: string | null
  receivedBy: string | null
  /** Số hóa đơn đầu vào của NCC (vòng 6, CR-026). */
  supplierInvoiceNo?: string | null
  clientUuid: string
  createdBy: string
  source: DocSource
}

const supplierKey = (d: PurchaseDoc) =>
  d.supplierId ? { type: 'SUPPLIER' as const, id: d.supplierId } : undefined

/** Lưu đầu phiếu + dòng + chi phí (dùng cho cả phiếu tạm và phiếu đã nhập). */
export async function writeReceipt(
  tx: Tx,
  d: PurchaseDoc,
  a: {
    id: string
    code: string
    status: 'DRAFT' | 'COMPLETED'
    version: number
    txnTime: Date
    posted: boolean
  },
): Promise<void> {
  const t = d.amounts
  await tx.query(
    `INSERT INTO purchase_receipts(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid,
       version, version_no, warehouse_id, supplier_id, total_goods, discount, discount_ratio, supplier_costs, other_costs,
       total_payable, paid, debt, paid_fund_id, paid_method, received_by, supplier_invoice_no)
     VALUES ($1,$2,$3,$4,$5,CASE WHEN $6 THEN now() END,$7,$8,$9,$10,$11,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
     ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, status = EXCLUDED.status, txn_time = EXCLUDED.txn_time,
       posted_at = EXCLUDED.posted_at, note = EXCLUDED.note, version = EXCLUDED.version, version_no = EXCLUDED.version_no,
       warehouse_id = EXCLUDED.warehouse_id, supplier_id = EXCLUDED.supplier_id, total_goods = EXCLUDED.total_goods,
       discount = EXCLUDED.discount, discount_ratio = EXCLUDED.discount_ratio, supplier_costs = EXCLUDED.supplier_costs,
       other_costs = EXCLUDED.other_costs, total_payable = EXCLUDED.total_payable, paid = EXCLUDED.paid, debt = EXCLUDED.debt,
       paid_fund_id = EXCLUDED.paid_fund_id, paid_method = EXCLUDED.paid_method, received_by = EXCLUDED.received_by,
       supplier_invoice_no = EXCLUDED.supplier_invoice_no, updated_at = now()`,
    [
      a.id,
      a.code,
      d.branchId,
      a.status,
      a.txnTime,
      a.posted,
      d.createdBy,
      d.note,
      d.source,
      d.clientUuid,
      a.version,
      d.warehouseId,
      d.supplierId,
      t.totalGoods.toString(),
      t.discount.toString(),
      t.discountRatio,
      t.supplierCosts.toString(),
      t.otherCosts.toString(),
      t.totalPayable.toString(),
      t.paid.toString(),
      t.debt.toString(),
      d.payment?.fundId ?? null,
      d.payment?.method ?? null,
      d.receivedBy,
      d.supplierInvoiceNo ?? null,
    ],
  )
  await tx.query(`DELETE FROM purchase_receipt_lines WHERE receipt_id = $1`, [a.id])
  await tx.query(`DELETE FROM purchase_receipt_costs WHERE receipt_id = $1`, [a.id])
  if (t.lines.length) {
    const cols = 18
    const vals: unknown[] = []
    const rows = t.lines.map((l, i) => {
      vals.push(
        d.lineIds[i],
        a.id,
        i + 1,
        l.productId,
        l.baseProductId,
        l.conversionValue.toString(),
        l.qty.toString(),
        l.baseQty.toString(),
        l.note,
        l.unitPrice.toString(),
        l.lineAmount.toString(),
        l.lineDiscount.toString(),
        l.lineDiscountRatio,
        l.allocatedDiscount.toString(),
        l.allocatedCost.toString(),
        l.stockValue.toString(),
        l.unitCostIn.toString(),
        d.serials?.[i]?.length ? d.serials[i] : null,
      )
      return `(${Array.from({ length: cols }, (_, k) => `$${i * cols + k + 1}`).join(',')})`
    })
    await tx.query(
      `INSERT INTO purchase_receipt_lines(id, receipt_id, line_no, product_id, base_product_id, conversion_value, qty, base_qty,
         note, unit_price, line_amount, line_discount, line_discount_ratio, allocated_discount, allocated_cost, stock_value,
         unit_cost_in, serials) VALUES ${rows.join(',')}`,
      vals,
    )
  }
  for (const c of t.costs)
    await tx.query(
      `INSERT INTO purchase_receipt_costs(id, receipt_id, cost_type_id, value, value_ratio, is_supplier_expense, refundable)
       VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6)`,
      [a.id, c.costTypeId, c.value.toString(), c.valueRatio, c.isSupplierExpense, c.refundable],
    )
}

/** Chụp bản đang có (đầu phiếu + dòng + chi phí) vào lịch sử phiên bản trước khi mở phiếu ghi bản mới. */
async function snapshotVersion(tx: Tx, id: string, at: Date, by: string): Promise<void> {
  const r = await tx.query<{ version_no: number; snap: unknown }>(
    `SELECT r.version_no, json_build_object(
        'receipt', to_jsonb(r),
        'lines', COALESCE((SELECT json_agg(to_jsonb(l) ORDER BY l.line_no) FROM purchase_receipt_lines l WHERE l.receipt_id = r.id), '[]'::json),
        'costs', COALESCE((SELECT json_agg(to_jsonb(c)) FROM purchase_receipt_costs c WHERE c.receipt_id = r.id), '[]'::json)
      ) AS snap
     FROM purchase_receipts r WHERE r.id = $1`,
    [id],
  )
  const x = r.rows[0]
  if (!x) return
  await tx.query(
    `INSERT INTO purchase_receipt_versions(id, receipt_id, version_no, snapshot, replaced_at, replaced_by)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`,
    [id, x.version_no, JSON.stringify(x.snap), at, by],
  )
}

export const purchaseReceiptHandler: DocumentHandler<PurchaseDoc> = {
  docType: 'PN',
  replaceCodePolicy: 'KEEP_WITH_VERSION',
  presetId: (d) => d.id,
  presetCode: (d) => d.presetCode ?? undefined,

  validateStatic(d) {
    if (!d.amounts.lines.length)
      throw new DomainError('VALIDATION_FAILED', 'Phiếu nhập cần ít nhất 1 dòng hàng')
    if (d.amounts.paid.gt(0) && !d.payment)
      throw new DomainError('VALIDATION_FAILED', 'Chọn quỹ trả tiền NCC')
    if (!d.supplierId && !d.amounts.debt.isZero() && d.amounts.paid.gt(0))
      throw new DomainError(
        'VALIDATION_FAILED',
        'Không có NCC: trả đủ hoặc không trả (không ghi được công nợ)',
      )
  },

  lockKeys: (d) => ({
    stock: d.amounts.lines.map((l) => ({
      branchId: d.branchId,
      warehouseId: d.warehouseId,
      productId: l.baseProductId,
    })),
    partners: d.supplierId ? [{ type: 'SUPPLIER', id: d.supplierId }] : [],
    cashLimitFunds:
      d.blockOverdraft && d.payment?.fundIsCash && d.amounts.paid.gt(0)
        ? [{ fundId: d.payment.fundId, branchId: d.branchId }]
        : [],
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    const t = d.amounts
    const partner = supplierKey(d)
    plan.stock = buildStockLines(
      snap,
      t.lines.map((l, i) => ({
        warehouseId: d.warehouseId,
        productId: l.baseProductId,
        qty: l.baseQty.toString(),
        kind: 'IN_PRICED' as const,
        value: l.stockValue.toString(),
        docLineId: d.lineIds[i]!,
        ...(partner ? { partner } : {}),
      })),
    )
    if (partner && !t.debt.isZero())
      plan.partner.push({ type: 'SUPPLIER', partnerId: partner.id, amountChange: money(t.debt) })
    if (d.payment && t.paid.gt(0))
      plan.cash.push({
        fundId: d.payment.fundId,
        direction: 'OUT',
        amount: money(t.paid),
        method: d.payment.method,
        voucherType: 'SUPPLIER_PAYMENT',
        affectsPnl: false,
        ...(partner
          ? { partner: { ...partner, ...(d.supplierName ? { name: d.supplierName } : {}) } }
          : { payerPayeeName: 'Nhập hàng' }),
      })
    plan.metrics.push(
      { metric: 'PURCHASE_VALUE', amount: money(t.totalGoods.minus(t.discount)) },
      { metric: 'PURCHASE_COUNT', amount: toD(1) },
    )
    return plan
  },

  checkConstraints: () => [],

  async saveDocument(tx, d, a) {
    const cur = await tx.query<{ status: string; version: number }>(
      `SELECT status, version FROM purchase_receipts WHERE id = $1 FOR UPDATE`,
      [a.id],
    )
    const row = cur.rows[0]
    if (a.version > 1) {
      if (row?.status !== 'COMPLETED')
        throw new DomainError('DOC_STATUS_INVALID', 'Chỉ mở phiếu đã nhập hàng')
      await snapshotVersion(tx, a.id, a.txnTime, d.createdBy)
    } else if (row && row.status !== 'DRAFT')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu không còn là phiếu tạm')
    await writeReceipt(tx, d, { ...a, status: 'COMPLETED', posted: true })
    await applyDocSerials(
      tx,
      { docType: 'PN', docId: a.id, version: a.version },
      d.amounts.lines.flatMap((l, i) =>
        d.serials?.[i]?.length
          ? [
              {
                lineId: d.lineIds[i]!,
                productId: l.baseProductId,
                serials: d.serials[i]!,
                from: null,
                to: { status: 'IN_STOCK' as const, warehouseId: d.warehouseId },
              },
            ]
          : [],
      ),
    )
  },

  /** S18: đổi thời gian giao dịch (QĐ-02) — bộ ghi sổ đã đổi giờ ở sổ; ở đây đổi giờ trên chứng từ. */
  async onTimeChanged(tx: Tx, saved, at) {
    await tx.query(`UPDATE purchase_receipts SET txn_time = $2, updated_at = now() WHERE id = $1`, [
      saved.docId,
      at,
    ])
  },

  async onCancelled(tx, saved, info) {
    await tx.query(
      `UPDATE purchase_receipts SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now()
       WHERE id = $1`,
      [saved.docId, info.at, info.reason],
    )
  },
}
