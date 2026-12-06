/**
 * Handler ghi sổ phiếu trả hàng TH (S13, 04 C3, 12 §1.3 "Trả hàng", §1.4): nhập lại kho theo giá vốn dòng hóa đơn gốc
 * (IN_PRICED — combo theo từng thành phần đóng băng), trả nhanh theo giá vốn hiện tại (IN_AT_CURRENT); tiền hoàn theo
 * computeRefund (service tính sẵn); lũy kế "đã trả" trên dòng gốc do bộ ghi sổ ghi (CR-009); phiếu chi hoàn tiền;
 * khách có hồ sơ được ghi có phần chưa hoàn (khách lẻ phải hoàn đủ — QĐ-13).
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { D, type Decimal, money, toD, value4 } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type StockLineInput,
  applyDocSerials,
  buildStockLines,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'

export interface ReturnComponent {
  componentId: string
  invoiceLineComponentId: string
  productId: string
  qtyBase: string
  refundAmount: string
  /** Giá vốn đơn vị cơ bản lúc bán (invoice_line_components.unit_cost). */
  unitCost: string
  expectQtyReturned: string
}
export interface ReturnLine {
  lineId: string
  /** CR-035: serial khách trả lại (đã bán → vào lại kho trả hàng). */
  serials?: string[] | null
  productId: string
  baseProductId: string
  isService: boolean
  conversionValue: string
  qty: string
  baseQty: string
  invoiceLineId: string | null
  /** Giá trả hiển thị (đơn giá thực thu của dòng gốc / giá nhập tay khi trả nhanh). */
  unitPrice: string
  refundGross: string
  refundPreTax: string
  refundVat: string
  vatRate: string
  isFinal: boolean
  points: string
  /** Trả theo hóa đơn: giá vốn đơn vị cơ bản của dòng gốc → nhập lại IN_PRICED; trả nhanh: null → IN_AT_CURRENT. */
  unitCost: string | null
  expectQtyReturned: string | null
  components: ReturnComponent[]
  note: string | null
}
export interface ReturnPayment {
  method: PaymentMethod
  fundId: string
  amount: string
}
export interface ReturnDoc {
  id: string
  branchId: string
  warehouseId: string
  type: 'BY_INVOICE' | 'QUICK' | 'EXCHANGE'
  invoiceId: string | null
  customerId: string | null
  customerName: string | null
  receivedBy: string
  taxMode: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'
  lines: ReturnLine[]
  surcharges: { surchargeTypeId: string; amount: string }[]
  totals: {
    /** Σ refund_gross. */
    totalReturn: string
    returnFee: string
    discount: string
    surchargeRefund: string
    /** Cần trả khách = totalReturn − discount − returnFee + surchargeRefund. */
    payable: string
    /** Đã hoàn (Σ phiếu chi). */
    paid: string
  }
  payments: ReturnPayment[]
  note: string | null
  clientUuid: string
  createdBy: string
  source: DocSource
  /** Thiết lập block_cash_overdraft lúc lập — chỉ khi bật mới chặn hoàn tiền mặt vượt tồn quỹ (như phiếu chi). */
  blockOverdraft?: boolean
  /** CR-057: khách còn nợ → tiền trả hàng trừ nợ trước; kiểm lại trên số dư ĐÃ KHÓA trong `checkConstraints`. */
  debtFirst?: boolean
  /** Đổi hàng: phần tiền hàng trả bù thẳng vào hóa đơn mới (cặp phiếu chi / thu triệt tiêu) — không phải tiền chi ra. */
  exchangeOffset?: string
}

/** CR-057: tiền tối đa được chi ra cho khách = cần trả − phần bù hóa đơn đổi − nợ khách đang có (nợ ≤ 0 coi như 0). */
export function maxCashRefund(
  payable: Decimal | string,
  offset: Decimal | string | number,
  debt: Decimal | string | number,
): Decimal {
  return D.max(
    toD(payable)
      .minus(offset)
      .minus(D.max(toD(debt), 0)),
    0,
  )
}

/** Phần chưa hoàn → khoản có của khách (công nợ âm). */
export const returnCredit = (d: ReturnDoc): Decimal => toD(d.totals.payable).minus(d.totals.paid)

export function returnStockInputs(d: ReturnDoc): StockLineInput[] {
  const out: StockLineInput[] = []
  for (const l of d.lines) {
    if (l.isService) continue
    if (l.components.length)
      for (const c of l.components)
        out.push({
          warehouseId: d.warehouseId,
          productId: c.productId,
          qty: c.qtyBase,
          kind: 'IN_PRICED',
          value: value4(toD(c.qtyBase).times(c.unitCost)),
          docLineId: l.lineId,
        })
    else if (l.unitCost !== null)
      out.push({
        warehouseId: d.warehouseId,
        productId: l.baseProductId,
        qty: l.baseQty,
        kind: 'IN_PRICED',
        value: value4(toD(l.baseQty).times(l.unitCost)),
        docLineId: l.lineId,
      })
    else
      out.push({
        warehouseId: d.warehouseId,
        productId: l.baseProductId,
        qty: l.baseQty,
        kind: 'IN_AT_CURRENT',
        docLineId: l.lineId,
      })
  }
  return out
}

export const returnHandler: DocumentHandler<ReturnDoc> = {
  docType: 'TH',
  presetId: (d) => d.id,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu trả cần ít nhất 1 dòng hàng')
    if (toD(d.totals.payable).isNegative())
      throw new DomainError('VALIDATION_FAILED', 'Phí / giảm trừ lớn hơn tiền hàng trả')
    const credit = returnCredit(d)
    if (credit.isNegative())
      throw new DomainError('VALIDATION_FAILED', 'Hoàn tiền nhiều hơn số cần trả khách')
    if (!d.customerId && credit.gt(0))
      throw new DomainError('WALKIN_DEBT_NOT_ALLOWED', 'Khách lẻ phải được hoàn đủ tiền ngay (QĐ-13)')
  },

  lockKeys: (d) => ({
    stock: returnStockInputs(d).map((s) => ({
      branchId: d.branchId,
      warehouseId: d.warehouseId,
      productId: s.productId,
    })),
    partners: d.customerId ? [{ type: 'CUSTOMER', id: d.customerId }] : [],
    cashLimitFunds: d.payments
      .filter((p) => d.blockOverdraft === true && p.method === 'CASH' && toD(p.amount).gt(0))
      .map((p) => ({ fundId: p.fundId, branchId: d.branchId })),
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    const customer = d.customerId ? { type: 'CUSTOMER' as const, id: d.customerId } : undefined
    plan.stock = buildStockLines(
      snap,
      returnStockInputs(d).map((s) => ({ ...s, ...(customer ? { partner: customer } : {}) })),
    )
    plan.lineCostTable = 'sales_return_lines'
    const credit = returnCredit(d)
    if (customer && !credit.isZero())
      plan.partner.push({ type: 'CUSTOMER', partnerId: customer.id, amountChange: money(credit.neg()) })
    for (const p of d.payments)
      if (toD(p.amount).gt(0))
        plan.cash.push({
          fundId: p.fundId,
          direction: 'OUT',
          amount: money(p.amount),
          method: p.method,
          voucherType: 'REFUND',
          affectsPnl: false,
          ...(customer
            ? { partner: { ...customer, ...(d.customerName ? { name: d.customerName } : {}) } }
            : { payerPayeeName: 'Khách lẻ' }),
        })
    for (const l of d.lines) {
      if (l.invoiceLineId)
        plan.lineReturns!.push({
          table: 'invoice_lines',
          lineId: l.invoiceLineId,
          qty: toD(l.qty),
          gross: money(l.refundGross),
          preTax: money(l.refundPreTax),
          vat: money(l.refundVat),
          points: toD(l.points),
          ...(l.expectQtyReturned !== null ? { expectQtyReturned: toD(l.expectQtyReturned) } : {}),
        })
      for (const c of l.components)
        plan.lineReturns!.push({
          table: 'invoice_line_components',
          lineId: c.invoiceLineComponentId,
          qty: toD(c.qtyBase),
          expectQtyReturned: toD(c.expectQtyReturned),
        })
    }
    // Gói 3: trả hàng trừ lại điểm đã tích (theo dòng hóa đơn gốc).
    if (customer)
      for (const l of d.lines)
        if (toD(l.points).gt(0))
          plan.points.push({
            customerId: customer.id,
            pointsChange: toD(l.points).neg(),
            reason: 'Trả hàng — trừ điểm',
            ...(l.invoiceLineId ? { docLineId: l.invoiceLineId } : {}),
          })
    if (customer)
      plan.customerSales = [
        {
          customerId: customer.id,
          invoiced: money(0),
          net: money(toD(d.totals.totalReturn).neg()),
          count: 0,
        },
      ]
    const preTax = d.lines.reduce((t, l) => t.plus(l.refundPreTax), new D(0))
    plan.metrics.push({ metric: 'RETURN_COUNT', amount: toD(1) }, { metric: 'RETURN_VALUE', amount: preTax })
    // Chỉ số theo hàng (đơn vị cơ bản): SL trả, doanh thu / thuế trả, giá vốn hàng trả (giá trị nhập lại).
    const per = new Map<string, Record<string, Decimal>>()
    const add = (p: string, k: string, v: Decimal) => {
      const m = per.get(p) ?? {}
      m[k] = (m[k] ?? new D(0)).plus(v)
      per.set(p, m)
    }
    for (const l of d.lines) {
      add(l.baseProductId, 'qty_returned', toD(l.baseQty))
      add(l.baseProductId, 'return_pre_tax', toD(l.refundPreTax))
      add(l.baseProductId, 'return_vat', toD(l.refundVat))
    }
    for (const s of plan.stock) add(s.productId, 'return_cogs', s.valueChange)
    for (const [productId, m] of per)
      for (const [column, amount] of Object.entries(m))
        if (!amount.isZero()) plan.productStats.push({ productId, column: column as 'qty_returned', amount })
    return plan
  },

  checkConstraints(d, _plan, snap) {
    if (!d.debtFirst || !d.customerId) return []
    const debt = toD(snap.partner('CUSTOMER', d.customerId).debt)
    const max = maxCashRefund(d.totals.payable, d.exchangeOffset ?? 0, debt)
    const out = toD(d.totals.paid).minus(d.exchangeOffset ?? 0)
    if (!out.gt(max)) return []
    return [
      {
        code: 'VALIDATION_FAILED',
        message: `Khách đang nợ ${debt.toString()} đ — tiền trả hàng trừ nợ trước, chỉ được chi ra tối đa ${max.toString()} đ`,
        details: { maxCashRefund: max.toString() },
      },
    ]
  },

  async saveDocument(tx, d, a) {
    await applyDocSerials(
      tx,
      { docType: 'TH', docId: a.id, version: a.version },
      d.lines.flatMap((l) =>
        l.serials?.length
          ? [
              {
                lineId: l.lineId,
                productId: l.baseProductId,
                serials: l.serials,
                from: { status: 'SOLD' as const, warehouseId: null },
                to: { status: 'IN_STOCK' as const, warehouseId: d.warehouseId },
              },
            ]
          : [],
      ),
    )
    const t = d.totals
    await tx.query(
      `INSERT INTO sales_returns(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
         warehouse_id, invoice_id, type, customer_id, received_by, total_return, return_fee, discount, surcharge_refund,
         refund_amount, debt_change, tax_mode, shift_id)
       VALUES ($1,$2,$3,'COMPLETED',$4,now(),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)`,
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
        d.invoiceId,
        d.type,
        d.customerId,
        d.receivedBy,
        t.totalReturn,
        t.returnFee,
        t.discount,
        t.surchargeRefund,
        t.paid,
        d.customerId ? money(returnCredit(d).neg()).toString() : '0',
        d.taxMode,
        a.shiftId ?? null,
      ],
    )
    for (const [i, l] of d.lines.entries()) {
      await tx.query(
        `INSERT INTO sales_return_lines(id, sales_return_id, line_no, product_id, base_product_id, conversion_value, qty, base_qty,
           note, invoice_line_id, unit_price, refund_gross, refund_pre_tax, refund_vat, vat_rate, is_final_for_line, points_deducted)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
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
          l.invoiceLineId,
          l.unitPrice,
          l.refundGross,
          l.refundPreTax,
          l.refundVat,
          l.vatRate,
          l.isFinal,
          l.points,
        ],
      )
      for (const c of l.components)
        await tx.query(
          `INSERT INTO sales_return_line_components(id, sales_return_line_id, invoice_line_component_id, component_product_id,
             qty_base, refund_amount) VALUES ($1,$2,$3,$4,$5,$6)`,
          [c.componentId, l.lineId, c.invoiceLineComponentId, c.productId, c.qtyBase, c.refundAmount],
        )
    }
    for (const s of d.surcharges)
      await tx.query(
        `INSERT INTO sales_return_surcharges(id, sales_return_id, surcharge_type_id, amount) VALUES (gen_random_uuid(),$1,$2,$3)`,
        [a.id, s.surchargeTypeId, s.amount],
      )
    // CR-057: 2 phiếu trả cùng lúc của 1 hóa đơn — khóa hóa đơn rồi kiểm lại tổng đã hoàn (thu khác theo loại; tổng giá trị
    // trả không vượt phần hóa đơn trả bằng tiền / ghi nợ).
    if (d.invoiceId) {
      await tx.query(`SELECT id FROM invoices WHERE id = $1 FOR UPDATE`, [d.invoiceId])
      const over = await tx.query(
        `SELECT 1 FROM invoice_surcharges o
         WHERE o.invoice_id = $1 AND o.amount < COALESCE((
           SELECT SUM(s.amount) FROM sales_return_surcharges s JOIN sales_returns r ON r.id = s.sales_return_id
           WHERE r.invoice_id = $1 AND r.status = 'COMPLETED' AND s.surcharge_type_id = o.surcharge_type_id), 0)`,
        [d.invoiceId],
      )
      if (over.rows.length)
        throw new DomainError('VALIDATION_FAILED', 'Thu khác của hóa đơn này đã được hoàn ở phiếu trả khác')
      const cap = await tx.query(
        `SELECT 1 FROM invoices i
         WHERE i.id = $1
           AND EXISTS (SELECT 1 FROM invoice_payments p WHERE p.invoice_id = i.id AND p.method IN ('VOUCHER','POINTS','COUPON'))
           AND (SELECT SUM(total_return + surcharge_refund - discount) FROM sales_returns
                WHERE invoice_id = i.id AND status = 'COMPLETED')
               > i.total - (SELECT SUM(amount) FROM invoice_payments p WHERE p.invoice_id = i.id AND p.method IN ('VOUCHER','POINTS','COUPON'))`,
        [d.invoiceId],
      )
      if (cap.rows.length)
        throw new DomainError(
          'VALIDATION_FAILED',
          'Hóa đơn này vừa có phiếu trả khác — tải lại rồi lập phiếu trả lần nữa (phần trả bằng voucher / điểm không hoàn tiền)',
        )
    }
  },

  /** S18: đổi thời gian giao dịch (QĐ-02) — bộ ghi sổ đã đổi giờ ở sổ; ở đây đổi giờ trên chứng từ. */
  async onTimeChanged(tx: Tx, saved, at) {
    await tx.query(`UPDATE sales_returns SET txn_time = $2, updated_at = now() WHERE id = $1`, [
      saved.docId,
      at,
    ])
  },

  async onCancelled(tx: Tx, saved, info) {
    await tx.query(
      `UPDATE sales_returns SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now() WHERE id = $1`,
      [saved.docId, info.at, info.reason],
    )
  },
}
