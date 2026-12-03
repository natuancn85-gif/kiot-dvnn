/**
 * Gói 5 (CR-023, KV-018, QĐ-06): phiếu đặt hàng khách DH. Không ghi kho / công nợ — chỉ ghi quỹ khi thu cọc
 * (phiếu thu loại "Thu tiền cọc đặt hàng"). Hủy phiếu đặt = bộ ghi sổ đảo phiếu thu cọc tại ngày hủy (trả lại cọc — QĐ-11),
 * chỉ khi chưa giao hàng và chưa trừ cọc vào hóa đơn (UPDATE có điều kiện trong `onCancelled`).
 * Tiền cọc tự trừ vào hóa đơn tạo từ phiếu đặt (thanh toán `DEPOSIT`, không qua quỹ — xem invoice.handler).
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { money, toD } from '@kiot/domain-core'
import { type DocumentHandler, type LedgerPlan, emptyPlan } from '@kiot/posting-engine'

export interface OrderLine {
  lineId: string
  productId: string
  qty: string
  unitPrice: string
  lineAmount: string
  lineDiscount: string
  lineDiscountRatio: string | null
  promotionId: string | null
  note: string | null
}

export interface OrderDoc {
  id: string
  branchId: string
  warehouseId: string
  customerId: string | null
  customerName: string | null
  priceBookId: string | null
  saleChannelId: string | null
  soldBy: string
  expectedAt: string | null
  receiverName: string | null
  receiverPhone: string | null
  deliveryAddress: string | null
  note: string | null
  lines: OrderLine[]
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    discountRatio: string | null
    total: string
  }
  /** Tiền cọc (0 = không cọc). Khách lẻ không đặt cọc (QĐ-13 — không giữ tiền của khách lẻ). */
  deposit: { amount: string; method: PaymentMethod; fundId: string; voucherTypeId: string } | null
  clientUuid: string
  createdBy: string
  source: DocSource
}

export const orderHandler: DocumentHandler<OrderDoc> = {
  docType: 'DH',
  presetId: (d) => d.id,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu đặt cần ít nhất 1 dòng hàng')
    if (d.deposit) {
      const a = toD(d.deposit.amount)
      if (!a.gt(0) || !a.isInteger())
        throw new DomainError('VALIDATION_FAILED', 'Tiền cọc phải là số nguyên đồng > 0')
      if (!d.customerId)
        throw new DomainError('VALIDATION_FAILED', 'Khách lẻ không đặt cọc được — chọn / thêm khách (QĐ-13)')
      if (a.gt(d.totals.total))
        throw new DomainError('VALIDATION_FAILED', 'Tiền cọc không được lớn hơn tổng tiền phiếu đặt')
    }
  },

  lockKeys: () => ({ stock: [], partners: [], cashLimitFunds: [] }),

  buildLedgerPlan(d): LedgerPlan {
    const plan = emptyPlan()
    if (d.deposit)
      plan.cash.push({
        fundId: d.deposit.fundId,
        direction: 'IN',
        amount: money(d.deposit.amount),
        method: d.deposit.method,
        voucherTypeId: d.deposit.voucherTypeId,
        affectsPnl: false,
        note: 'Thu tiền cọc đặt hàng',
        ...(d.customerId
          ? {
              partner: {
                type: 'CUSTOMER' as const,
                id: d.customerId,
                ...(d.customerName ? { name: d.customerName } : {}),
              },
            }
          : {}),
      })
    return plan
  },

  checkConstraints: () => [],

  async saveDocument(tx, d, a) {
    const t = d.totals
    await tx.query(
      `INSERT INTO orders(id, code, branch_id, warehouse_id, status, txn_time, created_by, sold_by, customer_id, price_book_id,
         sale_channel_id, expected_at, receiver_name, receiver_phone, delivery_address, note, source, client_uuid, version,
         total_goods, line_discount_total, discount, discount_ratio, total, deposit, deposit_method, deposit_fund_id)
       VALUES ($1,$2,$3,$4,'OPEN',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
      [
        a.id,
        a.code,
        d.branchId,
        d.warehouseId,
        a.txnTime,
        d.createdBy,
        d.soldBy,
        d.customerId,
        d.priceBookId,
        d.saleChannelId,
        d.expectedAt,
        d.receiverName,
        d.receiverPhone,
        d.deliveryAddress,
        d.note,
        d.source,
        d.clientUuid,
        a.version,
        t.totalGoods,
        t.lineDiscountTotal,
        t.discount,
        t.discountRatio,
        t.total,
        d.deposit?.amount ?? '0',
        d.deposit?.method ?? null,
        d.deposit?.fundId ?? null,
      ],
    )
    await insertOrderLines(tx, a.id, d.lines)
  },

  async onCancelled(tx, saved, info) {
    const r = await tx.query(
      `UPDATE orders SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now()
       WHERE id = $1 AND status = 'OPEN' AND deposit_used = 0
         AND NOT EXISTS (SELECT 1 FROM order_lines WHERE order_id = $1 AND delivered_qty > 0)`,
      [saved.docId, info.at, info.reason],
    )
    if (!r.rowCount)
      throw new DomainError(
        'DOC_STATUS_INVALID',
        'Phiếu đặt đã có hóa đơn (đã giao / đã trừ cọc) hoặc đã kết thúc — không hủy được. Hủy hóa đơn trước, hoặc bấm Kết thúc.',
      )
  },
}

export async function insertOrderLines(
  tx: { query: (sql: string, params: unknown[]) => Promise<unknown> },
  orderId: string,
  lines: OrderLine[],
) {
  for (const [i, l] of lines.entries())
    await tx.query(
      `INSERT INTO order_lines(id, order_id, line_no, product_id, qty, unit_price, line_amount, line_discount, line_discount_ratio,
         promotion_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        l.lineId,
        orderId,
        i + 1,
        l.productId,
        l.qty,
        l.unitPrice,
        l.lineAmount,
        l.lineDiscount,
        l.lineDiscountRatio,
        l.promotionId,
        l.note,
      ],
    )
}
