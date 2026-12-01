/**
 * Handler giả CHỈ DÙNG TRONG TEST (S04 việc 9):
 *  - TEST_IN  : nhập có giá (giống phiếu nhập) — sửa kiểu giữ mã + tăng phiên bản.
 *  - TEST_OUT : xuất bán (giống hóa đơn) — sửa kiểu mã .01/.02.
 *  - TEST_PAY : khách trả tiền / nhận tiền gửi (giống phiếu thu công nợ).
 */
import { type PaymentMethod } from '@kiot/contracts'
import { D, money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type LockKeys,
  type Violation,
  buildStockLines,
  checkStockAvailable,
  emptyPlan,
  partnerDebtAfter,
} from '../src'

export interface TestInDoc {
  branchId: string
  warehouseId: string
  supplierId?: string
  lines: { lineId: string; productId: string; qty: string; value: string }[]
  paid?: { fundId: string; amount: string }
  /** Bật chặn chi vượt tồn quỹ tiền mặt cho phiếu này. */
  cashLimit?: boolean
}

export interface TestOutDoc {
  branchId: string
  warehouseId: string
  customerId: string | null
  lines: { lineId: string; productId: string; qty: string; amount: string }[]
  payments: { fundId: string; amount: string; method?: PaymentMethod }[]
  points?: string
  /** Chèn trễ sau khi lưu chứng từ (để test outbox chỉ gửi sau commit). */
  pauseAfterSave?: () => Promise<void>
}

export interface TestPayDoc {
  branchId: string
  customerId: string
  fundId: string
  amount: string
}

async function saveTestDoc(
  tx: Parameters<DocumentHandler<unknown>['saveDocument']>[0],
  docType: string,
  doc: unknown,
  a: { id: string; code: string; version: number },
) {
  await tx.query(
    `INSERT INTO test_docs(id, version, doc_type, code, status, body) VALUES ($1,$2,$3,$4,'POSTED',$5)`,
    [
      a.id,
      a.version,
      docType,
      a.code,
      JSON.stringify(doc, (k, v: unknown) => (k === 'pauseAfterSave' ? undefined : v)),
    ],
  )
}

const markCancelled: DocumentHandler<unknown>['onCancelled'] = async (tx, saved) => {
  await tx.query(`UPDATE test_docs SET status = 'CANCELLED' WHERE id = $1 AND version = $2`, [
    saved.docId,
    saved.version,
  ])
}

export const testIn: DocumentHandler<TestInDoc> = {
  docType: 'TEST_IN',
  replaceCodePolicy: 'KEEP_WITH_VERSION',
  validateStatic(doc) {
    if (!doc.lines.length) throw new Error('Phiếu trống')
  },
  lockKeys(doc): LockKeys {
    return {
      stock: doc.lines.map((l) => ({
        branchId: doc.branchId,
        warehouseId: doc.warehouseId,
        productId: l.productId,
      })),
      partners: doc.supplierId ? [{ type: 'SUPPLIER', id: doc.supplierId }] : [],
      cashLimitFunds: doc.cashLimit && doc.paid ? [{ fundId: doc.paid.fundId, branchId: doc.branchId }] : [],
    }
  },
  buildLedgerPlan(doc, snap): LedgerPlan {
    const plan = emptyPlan()
    plan.stock = buildStockLines(
      snap,
      doc.lines.map((l) => ({
        warehouseId: doc.warehouseId,
        productId: l.productId,
        kind: 'IN_PRICED',
        qty: l.qty,
        value: l.value,
        docLineId: l.lineId,
        ...(doc.supplierId ? { partner: { type: 'SUPPLIER' as const, id: doc.supplierId } } : {}),
      })),
    )
    const total = money(doc.lines.reduce((a, l) => a.plus(l.value), new D(0)))
    const paid = money(doc.paid?.amount ?? 0)
    if (doc.supplierId && !total.minus(paid).isZero())
      plan.partner.push({
        type: 'SUPPLIER',
        partnerId: doc.supplierId,
        amountChange: money(total.minus(paid)),
      })
    if (doc.paid && paid.gt(0))
      plan.cash.push({
        fundId: doc.paid.fundId,
        direction: 'OUT',
        amount: paid,
        method: 'CASH',
        voucherType: 'SUPPLIER_PAYMENT',
        affectsPnl: false,
        ...(doc.supplierId ? { partner: { type: 'SUPPLIER' as const, id: doc.supplierId } } : {}),
      })
    plan.metrics.push(
      { metric: 'PURCHASE_VALUE', amount: total },
      { metric: 'PURCHASE_COUNT', amount: toD(1) },
    )
    return plan
  },
  checkConstraints(): Violation[] {
    return []
  },
  async saveDocument(tx, doc, a) {
    await saveTestDoc(tx, 'TEST_IN', doc, a)
  },
  onCancelled: markCancelled,
}

export const testOut: DocumentHandler<TestOutDoc> = {
  docType: 'TEST_OUT',
  replaceCodePolicy: 'SUFFIX',
  validateStatic(doc) {
    if (!doc.lines.length) throw new Error('Hóa đơn trống')
  },
  lockKeys(doc): LockKeys {
    return {
      stock: doc.lines.map((l) => ({
        branchId: doc.branchId,
        warehouseId: doc.warehouseId,
        productId: l.productId,
      })),
      partners: doc.customerId ? [{ type: 'CUSTOMER', id: doc.customerId }] : [],
    }
  },
  buildLedgerPlan(doc, snap): LedgerPlan {
    const plan = emptyPlan()
    plan.stock = buildStockLines(
      snap,
      doc.lines.map((l) => ({
        warehouseId: doc.warehouseId,
        productId: l.productId,
        kind: 'OUT',
        qty: l.qty,
        docLineId: l.lineId,
        ...(doc.customerId ? { partner: { type: 'CUSTOMER' as const, id: doc.customerId } } : {}),
      })),
    )
    const total = money(doc.lines.reduce((a, l) => a.plus(l.amount), new D(0)))
    const paid = money(doc.payments.reduce((a, p) => a.plus(p.amount), new D(0)))
    if (doc.customerId && !total.minus(paid).isZero())
      plan.partner.push({
        type: 'CUSTOMER',
        partnerId: doc.customerId,
        amountChange: money(total.minus(paid)),
      })
    for (const p of doc.payments)
      if (toD(p.amount).gt(0)) {
        plan.cash.push({
          fundId: p.fundId,
          direction: 'IN',
          amount: money(p.amount),
          method: p.method ?? 'CASH',
          voucherType: 'SALE',
          affectsPnl: false,
          ...(doc.customerId ? { partner: { type: 'CUSTOMER' as const, id: doc.customerId } } : {}),
        })
        plan.metrics.push({ metric: 'PAYMENT', method: p.method ?? 'CASH', amount: toD(p.amount) })
      }
    if (doc.customerId && doc.points)
      plan.points.push({ customerId: doc.customerId, pointsChange: toD(doc.points), reason: 'Tích điểm' })
    doc.lines.forEach((l, i) => {
      plan.productStats.push(
        { productId: l.productId, column: 'qty_sold', amount: toD(l.qty) },
        { productId: l.productId, column: 'revenue_pre_tax', amount: toD(l.amount) },
        { productId: l.productId, column: 'cogs', amount: plan.stock[i]!.valueChange.neg() },
      )
    })
    plan.metrics.push(
      { metric: 'INVOICE_COUNT', amount: toD(1) },
      { metric: 'REVENUE_PRE_TAX', amount: total },
    )
    return plan
  },
  checkConstraints(doc, plan, snap, ctx): Violation[] {
    const v = checkStockAvailable(plan, snap, ctx.source)
    const total = doc.lines.reduce((a, l) => a.plus(l.amount), new D(0))
    const paid = doc.payments.reduce((a, p) => a.plus(p.amount), new D(0))
    if (!doc.customerId && !total.eq(paid))
      v.push({ code: 'WALKIN_DEBT_NOT_ALLOWED', message: 'Khách lẻ phải trả đủ (QĐ-13)' })
    if (doc.customerId) {
      const p = snap.partner('CUSTOMER', doc.customerId)
      if (p.debtLimit && partnerDebtAfter(plan, snap, 'CUSTOMER', doc.customerId).gt(p.debtLimit))
        v.push({ code: 'DEBT_LIMIT_EXCEEDED', message: 'Vượt hạn mức nợ' })
    }
    return v
  },
  async saveDocument(tx, doc, a) {
    await saveTestDoc(tx, 'TEST_OUT', doc, a)
    await doc.pauseAfterSave?.()
  },
  onCancelled: markCancelled,
}

export const testPay: DocumentHandler<TestPayDoc> = {
  docType: 'TEST_PAY',
  validateStatic() {},
  lockKeys(doc) {
    return { stock: [], partners: [{ type: 'CUSTOMER', id: doc.customerId }] }
  },
  buildLedgerPlan(doc): LedgerPlan {
    const plan = emptyPlan()
    plan.partner.push({
      type: 'CUSTOMER',
      partnerId: doc.customerId,
      amountChange: money(toD(doc.amount).neg()),
    })
    plan.cash.push({
      fundId: doc.fundId,
      direction: 'IN',
      amount: money(doc.amount),
      method: 'CASH',
      voucherType: 'DEBT_COLLECTION',
      affectsPnl: false,
      partner: { type: 'CUSTOMER', id: doc.customerId },
    })
    return plan
  },
  checkConstraints() {
    return []
  },
  async saveDocument(tx, doc, a) {
    await saveTestDoc(tx, 'TEST_PAY', doc, a)
  },
  onCancelled: markCancelled,
}
