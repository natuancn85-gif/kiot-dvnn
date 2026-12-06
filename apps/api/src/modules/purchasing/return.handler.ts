/**
 * Handler ghi sổ trả hàng nhập THN (S13, 05 C4b, 12 §1.4 dòng "Trả hàng nhập"): xuất kho bước SUPPLIER_RETURN với
 * v = giá trị trả NCC (+ chi phí nhập được hoàn, phân bổ theo giá trị); không trả vượt tồn (SUPPLIER_RETURN_EXCEEDS_STOCK);
 * công nợ NCC giảm phần NCC chưa trả tiền; NCC trả tiền → phiếu thu. Lũy kế "đã trả" trên dòng phiếu nhập do bộ ghi sổ ghi.
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type StockLineInput,
  applyDocSerials,
  buildStockLines,
  checkStockAvailable,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'

export interface PurchaseReturnLine {
  lineId: string
  productId: string
  baseProductId: string
  conversionValue: string
  qty: string
  baseQty: string
  receiptLineId: string | null
  expectQtyReturned: string | null
  returnPrice: string
  /** làm tròn(giá trả × SL). */
  returnValue: string
  /** Giá trị ghi sổ kho (v) = giá trị trả + chi phí hoàn phân bổ. */
  stockValue: string
  note: string | null
  /** CR-035: serial trả NCC (IN_STOCK ở kho trả → RETURNED_TO_SUPPLIER). */
  serials?: string[]
}
export interface PurchaseReturnDoc {
  id: string
  branchId: string
  warehouseId: string
  receiptId: string | null
  supplierId: string | null
  supplierName: string | null
  lines: PurchaseReturnLine[]
  totalReturn: string
  refundableCosts: string
  /** NCC trả tiền (phiếu thu). */
  supplierPaid: string
  payment: { fundId: string; method: PaymentMethod; voucherTypeId: string } | null
  note: string | null
  returnedBy: string
  clientUuid: string
  createdBy: string
  source: DocSource
}

/** Công nợ NCC thay đổi (− = mình nợ NCC ít đi). */
export const purchaseReturnDebtChange = (d: PurchaseReturnDoc) =>
  money(toD(d.totalReturn).plus(d.refundableCosts).minus(d.supplierPaid).neg())

const stockInputs = (d: PurchaseReturnDoc): StockLineInput[] =>
  d.lines.map((l) => ({
    warehouseId: d.warehouseId,
    productId: l.baseProductId,
    qty: l.baseQty,
    kind: 'SUPPLIER_RETURN' as const,
    value: l.stockValue,
    docLineId: l.lineId,
  }))

export const purchaseReturnHandler: DocumentHandler<PurchaseReturnDoc> = {
  docType: 'THN',
  presetId: (d) => d.id,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu trả cần ít nhất 1 dòng hàng')
    if (toD(d.supplierPaid).gt(toD(d.totalReturn).plus(d.refundableCosts)))
      throw new DomainError('VALIDATION_FAILED', 'Tiền NCC trả lớn hơn giá trị trả')
    if (!d.supplierId && !purchaseReturnDebtChange(d).isZero())
      throw new DomainError('VALIDATION_FAILED', 'Trả hàng không có NCC: nhập đủ tiền NCC trả')
  },

  lockKeys: (d) => ({
    stock: d.lines.map((l) => ({
      branchId: d.branchId,
      warehouseId: d.warehouseId,
      productId: l.baseProductId,
    })),
    partners: d.supplierId ? [{ type: 'SUPPLIER', id: d.supplierId }] : [],
    cashLimitFunds: [],
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    const supplier = d.supplierId ? { type: 'SUPPLIER' as const, id: d.supplierId } : undefined
    plan.stock = buildStockLines(
      snap,
      stockInputs(d).map((s) => ({ ...s, ...(supplier ? { partner: supplier } : {}) })),
    )
    plan.lineCostTable = 'purchase_return_lines'
    const change = purchaseReturnDebtChange(d)
    if (supplier && !change.isZero())
      plan.partner.push({ type: 'SUPPLIER', partnerId: supplier.id, amountChange: change })
    if (d.payment && toD(d.supplierPaid).gt(0))
      plan.cash.push({
        fundId: d.payment.fundId,
        direction: 'IN',
        amount: money(d.supplierPaid),
        method: d.payment.method,
        voucherTypeId: d.payment.voucherTypeId,
        affectsPnl: false,
        ...(supplier
          ? { partner: { ...supplier, ...(d.supplierName ? { name: d.supplierName } : {}) } }
          : { payerPayeeName: 'Nhà cung cấp' }),
      })
    for (const l of d.lines)
      if (l.receiptLineId)
        plan.lineReturns!.push({
          table: 'purchase_receipt_lines',
          lineId: l.receiptLineId,
          qty: toD(l.qty),
          ...(l.expectQtyReturned !== null ? { expectQtyReturned: toD(l.expectQtyReturned) } : {}),
        })
    return plan
  },

  /** Không trả vượt tồn (kiểm sau khi khóa — 05 C4b). */
  checkConstraints: (_d, plan, snap, ctx) => checkStockAvailable(plan, snap, ctx.source),

  async saveDocument(tx, d, a) {
    // CR-059: chi phí hoàn kiểm lại SAU khi khóa phiếu nhập — 2 phiếu trả cùng lúc không cùng hoàn hết 1 khoản chi phí.
    if (d.receiptId && toD(d.refundableCosts).gt(0)) {
      await tx.query(`SELECT 1 FROM purchase_receipts WHERE id = $1 FOR UPDATE`, [d.receiptId])
      const r = await tx.query<{ total: string; used: string }>(
        `SELECT (SELECT COALESCE(SUM(value), 0) FROM purchase_receipt_costs
                  WHERE receipt_id = $1 AND refundable AND is_supplier_expense)::text AS total,
                (SELECT COALESCE(SUM(refundable_costs), 0) FROM purchase_returns
                  WHERE purchase_receipt_id = $1 AND status = 'COMPLETED')::text AS used`,
        [d.receiptId],
      )
      const left = toD(r.rows[0]!.total).minus(r.rows[0]!.used)
      if (toD(d.refundableCosts).gt(left))
        throw new DomainError(
          'VALIDATION_FAILED',
          `Chi phí hoàn tối đa còn ${(left.isNegative() ? toD(0) : left).toString()} đ — vừa có phiếu trả khác của phiếu nhập này`,
        )
    }
    await tx.query(
      `INSERT INTO purchase_returns(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
         warehouse_id, purchase_receipt_id, supplier_id, total_return, refundable_costs, supplier_paid, paid_fund_id, paid_method,
         debt_change, returned_by)
       VALUES ($1,$2,$3,'COMPLETED',$4,now(),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        a.id,
        a.code,
        d.branchId,
        a.txnTime,
        d.createdBy,
        d.note,
        d.source,
        d.clientUuid,
        a.version,
        d.warehouseId,
        d.receiptId,
        d.supplierId,
        d.totalReturn,
        d.refundableCosts,
        d.supplierPaid,
        d.payment?.fundId ?? null,
        d.payment?.method ?? null,
        purchaseReturnDebtChange(d).toString(),
        d.returnedBy,
      ],
    )
    for (const [i, l] of d.lines.entries())
      await tx.query(
        `INSERT INTO purchase_return_lines(id, return_id, line_no, product_id, base_product_id, conversion_value, qty, base_qty,
           note, purchase_receipt_line_id, return_price, return_value) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          l.lineId,
          a.id,
          i + 1,
          l.productId,
          l.baseProductId,
          l.conversionValue,
          l.qty,
          l.baseQty,
          l.note,
          l.receiptLineId,
          l.returnPrice,
          l.returnValue,
        ],
      )
    await applyDocSerials(
      tx,
      { docType: 'THN', docId: a.id, version: a.version },
      d.lines.flatMap((l) =>
        l.serials?.length
          ? [
              {
                lineId: l.lineId,
                productId: l.baseProductId,
                serials: l.serials,
                from: { status: 'IN_STOCK' as const, warehouseId: d.warehouseId },
                to: { status: 'RETURNED_TO_SUPPLIER' as const, warehouseId: null },
              },
            ]
          : [],
      ),
    )
  },

  /** S18: đổi thời gian giao dịch (QĐ-02) — bộ ghi sổ đã đổi giờ ở sổ; ở đây đổi giờ trên chứng từ. */
  async onTimeChanged(tx: Tx, saved, at) {
    await tx.query(`UPDATE purchase_returns SET txn_time = $2, updated_at = now() WHERE id = $1`, [
      saved.docId,
      at,
    ])
  },

  async onCancelled(tx: Tx, saved, info) {
    await tx.query(
      `UPDATE purchase_returns SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now() WHERE id = $1`,
      [saved.docId, info.at, info.reason],
    )
  },
}
