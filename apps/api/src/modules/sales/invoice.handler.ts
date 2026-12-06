/**
 * Handler ghi sổ hóa đơn bán HD (S11, 04 C1/C2, 12 §1.3, §4): xuất kho (OUT — chặn bán vượt tồn khi online, QĐ-03),
 * công nợ khách (trả thiếu → nợ; khách lẻ không bao giờ nợ — QĐ-13), phiếu thu theo phương thức / quỹ, chỉ số ngày,
 * chỉ số mua của khách (CR-008), giá vốn dòng (cột ⚙ do bộ ghi sổ ghi). Sửa = hủy + lập lại mã `.01` (QĐ-08, QĐ-11).
 * Mọi số tiền đã tính sẵn bằng domain-core (computeInvoice) ở service — handler chỉ dựng kế hoạch ghi sổ.
 */
import { DomainError, type DocSource, type PaymentMethod } from '@kiot/contracts'
import { D, type Decimal, money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type LedgerPlan,
  type StockLineInput,
  type Violation,
  applyDocSerials,
  buildStockLines,
  checkStockAvailable,
  emptyPlan,
} from '@kiot/posting-engine'
import type { DbClient as Tx } from '../../db.provider'

export interface SaleLine {
  lineId: string
  productId: string
  /** Hàng ghi sổ kho (đơn vị cơ bản); combo → null (xuất theo thành phần). */
  baseProductId: string
  isService: boolean
  conversionValue: string
  qty: string
  baseQty: string
  basePrice: string
  unitPrice: string
  lineAmount: string
  lineDiscount: string
  lineDiscountRatio: string | null
  allocatedDocDiscount: string
  netAmount: string
  vatRate: string
  preTaxAmount: string
  vatAmount: string
  grossAmount: string
  netUnitPrice: string
  note: string | null
  /** Gói 2: khuyến mại áp cho dòng (giảm giá / dòng tặng). */
  promotionId?: string | null
  /** Gói 3: điểm tích của dòng (trả hàng trừ lại). */
  pointsEarned?: string
  /** CR-035: Serial / IMEI bán ra (đã kiểm ở service; hóa đơn offline không ghi serial). */
  serials?: string[] | null
  /** Combo: thành phần đóng băng lúc bán (04 C1, 02 B7). */
  components: {
    componentId: string
    productId: string
    qtyPerCombo: string
    qtyBase: string
    allocatedAmount: string
  }[]
}
export interface SalePayment {
  method: PaymentMethod
  /** null = không qua quỹ (voucher — Gói 2): không lập phiếu thu. */
  fundId: string | null
  fundIsCash: boolean
  /** Gói 2: voucher dùng để trả (đánh dấu đã dùng khi lưu, trả lại khi hủy). */
  voucherId?: string | null
  /** Gói 3: POINTS — số điểm đổi. */
  points?: string
  /** Số ghi vào quỹ (đã trừ tiền thừa trả lại). */
  amount: string
  bankRef: string | null
}
export interface SaleDoc {
  id: string
  branchId: string
  warehouseId: string
  customerId: string | null
  customerName: string | null
  priceBookId: string | null
  soldBy: string
  cashierId: string
  deviceId: string | null
  saleChannelId: string | null
  taxMode: 'INCLUSIVE' | 'EXCLUSIVE' | 'NONE'
  isTaxInclusive: boolean
  lines: SaleLine[]
  surcharges: { surchargeTypeId: string; amount: string; refundable: boolean }[]
  totals: {
    totalGoods: string
    lineDiscountTotal: string
    discount: string
    discountRatio: string | null
    preTaxTotal: string
    vatTotal: string
    grossTotal: string
    surchargeTotal: string
    total: string
    cashRounding: string
    /** Khách cần trả cho hóa đơn này. */
    payable: string
    /** Đã trả (Σ phiếu thu, đã trừ tiền thừa) — có thể gồm thu nợ cũ / ghi có. */
    paid: string
    /** Ghi nợ thêm cho hóa đơn này (payable − paid nếu > 0). */
    debt: string
    customerGiven: string | null
    change: string
  }
  payments: SalePayment[]
  collectOldDebt: string
  note: string | null
  editedFromCode: string | null
  /** Gói 2: khuyến mại của giảm giá hóa đơn. */
  promotionId?: string | null
  /** Gói 3: điểm tích / điểm đổi (khách có hồ sơ). */
  pointsEarned?: string
  pointsUsed?: string
  /**
   * CR-058 (S8): hạn mức nợ của khách khi thiết lập đang ở chế độ CHẶN — bộ ghi sổ kiểm lại trên số dư ĐÃ KHÓA
   * (2 quầy cùng ghi nợ 1 khách không cùng lọt). Hóa đơn offline không đặt.
   */
  debtLimitBlock?: string | null
  /** Gói 5 (CR-023): phiếu đặt hàng của hóa đơn (thanh toán DEPOSIT = trừ cọc). */
  orderId?: string | null
  /** Hóa đơn đổi hàng (S13): phiếu trả đi kèm — ghi liên kết sales_returns.exchange_invoice_id sau khi có hóa đơn. */
  exchangeReturnId?: string | null
  clientUuid: string
  /** S19: hóa đơn bán offline (mã HDO-<máy>-<số>, QĐ-08) — số tiền đóng băng từ máy bán. */
  offline?: {
    code: string
    deviceSeq: number
    deviceSoldAt: string
    syncedAt: string
    catalogTxid: string | null
    clockSuspect: boolean
  }
  createdBy: string
  source: DocSource
}

/** Dòng sổ kho của hóa đơn: hàng thường → base_qty; combo → từng thành phần; dịch vụ → không ghi kho. */
export function stockInputs(d: SaleDoc): StockLineInput[] {
  const out: StockLineInput[] = []
  for (const l of d.lines) {
    if (l.isService) continue
    if (l.components.length)
      for (const c of l.components)
        out.push({
          warehouseId: d.warehouseId,
          productId: c.productId,
          qty: c.qtyBase,
          kind: 'OUT',
          docLineId: l.lineId,
        })
    else
      out.push({
        warehouseId: d.warehouseId,
        productId: l.baseProductId,
        qty: l.baseQty,
        kind: 'OUT',
        docLineId: l.lineId,
      })
  }
  return out
}

/** Hóa đơn làm khách nợ thêm bao nhiêu (+) hoặc ghi có / trả nợ cũ (−) = khách cần trả − đã trả. */
export const partnerChange = (d: SaleDoc): Decimal => toD(d.totals.payable).minus(d.totals.paid)

export const invoiceHandler: DocumentHandler<SaleDoc> = {
  docType: 'HD',
  replaceCodePolicy: 'SUFFIX',
  presetId: (d) => d.id,
  presetCode: (d) => d.offline?.code,

  validateStatic(d) {
    if (!d.lines.length) throw new DomainError('VALIDATION_FAILED', 'Hóa đơn cần ít nhất 1 dòng hàng')
    if (!d.customerId && partnerChange(d).gt(0))
      throw new DomainError(
        'WALKIN_DEBT_NOT_ALLOWED',
        'Khách lẻ không được ghi nợ — thu đủ tiền hoặc chọn / thêm khách (QĐ-13)',
      )
    if (!d.customerId && partnerChange(d).lt(0))
      throw new DomainError('VALIDATION_FAILED', 'Khách lẻ không giữ tiền thừa — trả lại tiền thừa (QĐ-13)')
  },

  lockKeys: (d) => ({
    stock: stockInputs(d).map((s) => ({
      branchId: d.branchId,
      warehouseId: d.warehouseId,
      productId: s.productId,
    })),
    partners: d.customerId ? [{ type: 'CUSTOMER', id: d.customerId }] : [],
    cashLimitFunds: [],
  }),

  buildLedgerPlan(d, snap): LedgerPlan {
    const plan = emptyPlan()
    const customer = d.customerId ? { type: 'CUSTOMER' as const, id: d.customerId } : undefined
    plan.stock = buildStockLines(
      snap,
      stockInputs(d).map((s) => ({ ...s, ...(customer ? { partner: customer } : {}) })),
    )
    plan.lineCostTable = 'invoice_lines'
    const change = partnerChange(d)
    if (customer && !change.isZero())
      plan.partner.push({ type: 'CUSTOMER', partnerId: customer.id, amountChange: money(change) })
    for (const p of d.payments)
      if (p.fundId && toD(p.amount).gt(0))
        plan.cash.push({
          fundId: p.fundId,
          direction: 'IN',
          amount: money(p.amount),
          method: p.method,
          voucherType: 'SALE',
          affectsPnl: false,
          ...(customer
            ? { partner: { ...customer, ...(d.customerName ? { name: d.customerName } : {}) } }
            : { payerPayeeName: 'Khách lẻ' }),
        })
    // Gói 3: sổ điểm — đổi (trừ) và tích (cộng) theo dòng.
    if (customer && toD(d.pointsUsed ?? '0').gt(0))
      plan.points.push({
        customerId: customer.id,
        pointsChange: toD(d.pointsUsed!).neg(),
        reason: 'Thanh toán bằng điểm',
      })
    if (customer)
      for (const l of d.lines)
        if (toD(l.pointsEarned ?? '0').gt(0))
          plan.points.push({
            customerId: customer.id,
            pointsChange: toD(l.pointsEarned!),
            reason: 'Tích điểm',
            docLineId: l.lineId,
          })
    if (customer)
      plan.customerSales = [
        {
          customerId: customer.id,
          invoiced: money(d.totals.payable),
          net: money(d.totals.payable),
          count: 1,
        },
      ]
    // Chỉ số ngày (12 §7): doanh thu thuần = Σ pre_tax (không gồm thu khác).
    const disc = toD(d.totals.lineDiscountTotal).plus(d.totals.discount).minus(d.totals.cashRounding)
    plan.metrics.push(
      { metric: 'INVOICE_COUNT', amount: toD(1) },
      { metric: 'REVENUE_PRE_TAX', amount: toD(d.totals.preTaxTotal) },
      ...(disc.isZero() ? [] : [{ metric: 'DISCOUNT' as const, amount: disc }]),
      ...(toD(d.totals.surchargeTotal).isZero()
        ? []
        : [{ metric: 'SURCHARGE' as const, amount: toD(d.totals.surchargeTotal) }]),
      ...d.payments
        .filter((p) => toD(p.amount).gt(0))
        .map((p) => ({ metric: 'PAYMENT' as const, method: p.method, amount: toD(p.amount) })),
      ...(change.gt(0) ? [{ metric: 'DEBT_INCREASE' as const, amount: change }] : []),
    )
    // Chỉ số theo hàng (đơn vị cơ bản) + giá vốn hàng bán từ dòng sổ kho.
    const per = new Map<string, Record<string, Decimal>>()
    const add = (p: string, k: string, v: Decimal) => {
      const m = per.get(p) ?? {}
      m[k] = (m[k] ?? new D(0)).plus(v)
      per.set(p, m)
    }
    for (const l of d.lines) {
      const pid = l.baseProductId
      add(pid, 'qty_sold', toD(l.baseQty))
      add(pid, 'goods_amount', toD(l.lineAmount))
      add(pid, 'discount_amount', toD(l.lineDiscount).plus(l.allocatedDocDiscount))
      add(pid, 'revenue_pre_tax', toD(l.preTaxAmount))
      add(pid, 'vat_amount', toD(l.vatAmount))
      add(pid, 'gross_amount', toD(l.grossAmount))
    }
    for (const s of plan.stock) add(s.productId, 'cogs', s.valueChange.neg())
    for (const [productId, m] of per)
      for (const [column, amount] of Object.entries(m))
        if (!amount.isZero()) plan.productStats.push({ productId, column: column as 'qty_sold', amount })
    return plan
  },

  /** Online cấm bán vượt tồn (QĐ-03) — kiểm SAU khi khóa nên 2 quầy không cùng thấy "còn hàng". Offline luôn nhận. */
  checkConstraints(d, plan, snap, ctx): Violation[] {
    const v = checkStockAvailable(plan, snap, ctx.source)
    // Gói 3: đủ điểm để đổi — kiểm SAU khi khóa số dư khách (2 quầy cùng đổi điểm 1 khách → 1 bên thiếu).
    const used = toD(d.pointsUsed ?? '0')
    if (d.customerId && used.gt(0)) {
      const have = snap.partner('CUSTOMER', d.customerId).points
      if (have.lt(used))
        v.push({
          code: 'POINTS_NOT_ENOUGH',
          message: `Khách chỉ còn ${have.toString()} điểm — không đổi được ${used.toString()} điểm`,
          details: { points: have.toString() },
        })
    }
    if (d.customerId && d.debtLimitBlock && toD(d.totals.debt).gt(0)) {
      const after = toD(snap.partner('CUSTOMER', d.customerId).debt).plus(d.totals.debt)
      if (after.gt(d.debtLimitBlock))
        v.push({
          code: 'DEBT_LIMIT_EXCEEDED',
          message: `Nợ sau giao dịch ${after.toString()} vượt hạn mức ${d.debtLimitBlock}`,
          details: { debtAfter: after.toString() },
        })
    }
    return v
  },

  async saveDocument(tx, d, a) {
    const t = d.totals
    await tx.query(
      `INSERT INTO invoices(id, code, branch_id, status, txn_time, posted_at, created_by, note, source, client_uuid, version,
         replaces_doc_id, doc_type, warehouse_id, customer_id, sold_by, cashier_id, price_book_id, sale_channel_id, device_id,
         tax_mode, is_tax_inclusive, total_goods, line_discount_total, discount, discount_ratio, pre_tax_total, vat_total,
         gross_total, surcharge_total, total, paid, debt, customer_given, change_amount, cash_rounding, edited_from_code, shift_id)
       VALUES ($1,$2,$3,'COMPLETED',$4,now(),$5,$6,$7,$8,$9,$10,'HD',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,
         $26,$27,$28,$29,$30,$31,$32,$33,$34,$35)`,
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
        a.replacesDocId ?? null,
        d.warehouseId,
        d.customerId,
        d.soldBy,
        d.cashierId,
        d.priceBookId,
        d.saleChannelId,
        d.deviceId,
        d.taxMode,
        d.isTaxInclusive,
        t.totalGoods,
        t.lineDiscountTotal,
        t.discount,
        t.discountRatio,
        t.preTaxTotal,
        t.vatTotal,
        t.grossTotal,
        t.surchargeTotal,
        t.payable,
        t.paid,
        t.debt,
        t.customerGiven,
        t.change,
        t.cashRounding,
        d.editedFromCode,
        a.shiftId ?? null,
      ],
    )
    if (d.offline)
      await tx.query(
        `UPDATE invoices SET doc_type = 'HDO', device_seq = $2, device_sold_at = $3, synced_at = $4, catalog_txid = $5::xid8,
           clock_suspect = $6 WHERE id = $1`,
        [
          a.id,
          d.offline.deviceSeq,
          d.offline.deviceSoldAt,
          d.offline.syncedAt,
          d.offline.catalogTxid,
          d.offline.clockSuspect,
        ],
      )
    if (d.exchangeReturnId)
      await tx.query(`UPDATE sales_returns SET exchange_invoice_id = $2, updated_at = now() WHERE id = $1`, [
        d.exchangeReturnId,
        a.id,
      ])
    // Sửa hóa đơn: bản cũ trỏ sang bản mới (sau khi bản mới đã có dòng — khóa ngoại).
    if (a.replacesDocId)
      await tx.query(`UPDATE invoices SET replaced_by_doc_id = $2, updated_at = now() WHERE id = $1`, [
        a.replacesDocId,
        a.id,
      ])
    if (d.promotionId)
      await tx.query(`UPDATE invoices SET promotion_id = $2 WHERE id = $1`, [a.id, d.promotionId])
    if (toD(d.pointsEarned ?? '0').gt(0) || toD(d.pointsUsed ?? '0').gt(0))
      await tx.query(`UPDATE invoices SET points_earned = $2, points_used = $3 WHERE id = $1`, [
        a.id,
        d.pointsEarned ?? '0',
        d.pointsUsed ?? '0',
      ])
    if (d.orderId) await applyOrder(tx, d, a.id)
    for (const [i, l] of d.lines.entries()) {
      await tx.query(
        `INSERT INTO invoice_lines(id, invoice_id, line_no, product_id, base_product_id, conversion_value, qty, base_qty, note,
           base_price, unit_price, line_amount, line_discount, line_discount_ratio, allocated_doc_discount, net_amount, vat_rate,
           pre_tax_amount, vat_amount, gross_amount, net_unit_price, promotion_id, points_earned)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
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
          l.basePrice,
          l.unitPrice,
          l.lineAmount,
          l.lineDiscount,
          l.lineDiscountRatio,
          l.allocatedDocDiscount,
          l.netAmount,
          l.vatRate,
          l.preTaxAmount,
          l.vatAmount,
          l.grossAmount,
          l.netUnitPrice,
          l.promotionId ?? null,
          l.pointsEarned ?? '0',
        ],
      )
      for (const c of l.components)
        await tx.query(
          `INSERT INTO invoice_line_components(id, invoice_line_id, component_product_id, qty_per_combo, qty_base, allocated_amount)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [c.componentId, l.lineId, c.productId, c.qtyPerCombo, c.qtyBase, c.allocatedAmount],
        )
    }
    for (const s of d.surcharges)
      await tx.query(
        `INSERT INTO invoice_surcharges(id, invoice_id, surcharge_type_id, amount, refundable) VALUES (gen_random_uuid(),$1,$2,$3,$4)`,
        [a.id, s.surchargeTypeId, s.amount, s.refundable],
      )
    for (const p of d.payments)
      if (toD(p.amount).gt(0)) {
        // Voucher: đánh dấu đã dùng có điều kiện (2 quầy cùng quét 1 mã → chỉ 1 hóa đơn thắng).
        if (p.voucherId) {
          const u = await tx.query(
            `UPDATE vouchers SET status = 'USED', used_invoice_id = $2, used_at = now() WHERE id = $1 AND status = 'ISSUED'`,
            [p.voucherId, a.id],
          )
          if (!u.rowCount) throw new DomainError('VOUCHER_INVALID', 'Voucher vừa được dùng ở hóa đơn khác')
        }
        await tx.query(
          `INSERT INTO invoice_payments(id, invoice_id, method, amount, fund_id, bank_ref, voucher_id)
           VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6)`,
          [
            a.id,
            p.method,
            p.amount,
            p.fundId,
            p.points ? `${p.points} điểm` : p.bankRef,
            p.voucherId ?? null,
          ],
        )
      }
    // CR-035: serial bán ra — phải đang trong kho của hóa đơn (2 quầy cùng bán 1 serial → quầy sau SERIAL_UNAVAILABLE).
    if (!d.offline)
      await applyDocSerials(
        tx,
        { docType: 'HD', docId: a.id, version: a.version },
        d.lines.flatMap((l) =>
          l.serials?.length
            ? [
                {
                  lineId: l.lineId,
                  productId: l.baseProductId,
                  serials: l.serials,
                  from: { status: 'IN_STOCK' as const, warehouseId: d.warehouseId },
                  to: { status: 'SOLD' as const, warehouseId: null },
                },
              ]
            : [],
        ),
      )
  },

  /** S18: đổi thời gian giao dịch (QĐ-02) — bộ ghi sổ đã đổi giờ ở sổ; ở đây đổi giờ trên chứng từ. */
  async onTimeChanged(tx: Tx, saved, at) {
    await tx.query(`UPDATE invoices SET txn_time = $2, updated_at = now() WHERE id = $1`, [saved.docId, at])
  },

  /**
   * Hủy / sửa: cập nhật có điều kiện trạng thái HĐĐT trong cùng giao dịch, sau khi khóa (12 §4.1) — tranh chấp với job phát hành
   * (cũng cập nhật có điều kiện) thì chỉ một bên thắng.
   */
  async onCancelled(tx: Tx, saved, info) {
    const r = await tx.query(
      `UPDATE invoices SET status = 'CANCELLED', cancelled_at = $2, cancel_reason = $3, updated_at = now()
       WHERE id = $1 AND e_invoice_status IN ('NONE','DRAFT','ERROR') RETURNING id`,
      [saved.docId, info.at, info.reason],
    )
    if (!r.rowCount) {
      const st = (
        await tx.query<{ s: string }>(`SELECT e_invoice_status AS s FROM invoices WHERE id = $1`, [
          saved.docId,
        ])
      ).rows[0]?.s
      if (st === 'PROCESSING')
        throw new DomainError('EINVOICE_PROCESSING', 'Hóa đơn điện tử đang phát hành — thử lại sau')
      throw new DomainError('EINVOICE_ISSUED', 'Hóa đơn đã phát hành HĐĐT — không hủy / sửa được (12 §4.1)')
    }
    await releaseOrder(tx, saved.docId)
    // Gói 2: hủy / sửa hóa đơn → voucher dùng lại được (sửa: bản mới đánh dấu lại ngay sau trong cùng giao dịch).
    await tx.query(
      `UPDATE vouchers SET status = 'ISSUED', used_invoice_id = NULL, used_at = NULL WHERE used_invoice_id = $1`,
      [saved.docId],
    )
  },
}

/**
 * Gói 5 (QĐ-06): ghi hóa đơn của phiếu đặt — trừ cọc + cộng SL đã giao bằng UPDATE có điều kiện (2 hóa đơn cùng lúc của 1 phiếu
 * đặt → chỉ 1 bên dùng được phần cọc còn lại); giao đủ mọi dòng → phiếu đặt hoàn thành.
 */
async function applyOrder(tx: Tx, d: SaleDoc, invoiceId: string) {
  const dep = d.payments.filter((p) => p.method === 'DEPOSIT').reduce((t, p) => t.plus(p.amount), new D(0))
  await tx.query(`UPDATE invoices SET order_id = $2 WHERE id = $1`, [invoiceId, d.orderId])
  const u = await tx.query(
    `UPDATE orders SET deposit_used = deposit_used + $2, updated_at = now()
     WHERE id = $1 AND status = 'OPEN' AND deposit_used + $2 <= deposit`,
    [d.orderId, dep.toString()],
  )
  if (!u.rowCount)
    throw new DomainError(
      'DOC_STATUS_INVALID',
      'Phiếu đặt vừa kết thúc / bị hủy, hoặc tiền cọc đã trừ ở hóa đơn khác — mở lại phiếu đặt và thử lại',
    )
  const per = new Map<string, Decimal>()
  for (const l of d.lines) per.set(l.productId, (per.get(l.productId) ?? new D(0)).plus(l.qty))
  for (const [productId, q] of per) {
    // Chặn giao vượt số còn lại (chủ dự án 04/12 — CR-045); hàng không có trong phiếu đặt vẫn bán kèm được.
    const up = await tx.query(
      `UPDATE order_lines SET delivered_qty = delivered_qty + $3
       WHERE order_id = $1 AND product_id = $2 AND delivered_qty + $3 <= qty`,
      [d.orderId, productId, q.toString()],
    )
    if (up.rowCount) continue
    const left = await tx.query<{ name: string; left: string }>(
      `SELECT p.name, trim_scale(GREATEST(l.qty - l.delivered_qty, 0))::text AS left
       FROM order_lines l JOIN products p ON p.id = l.product_id WHERE l.order_id = $1 AND l.product_id = $2`,
      [d.orderId, productId],
    )
    const x = left.rows[0]
    if (x)
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `${x.name}: phiếu đặt chỉ còn giao thêm tối đa ${x.left} — giao ${q.toString()} là vượt số đặt`,
      )
  }
  await tx.query(
    `UPDATE orders SET status = 'COMPLETED', completed_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'OPEN' AND deposit_used = deposit
       AND NOT EXISTS (SELECT 1 FROM order_lines WHERE order_id = $1 AND delivered_qty < qty)`,
    [d.orderId],
  )
}

/** Gói 5: hủy / sửa hóa đơn của phiếu đặt → trả lại cọc đã trừ + SL đã giao; phiếu đặt mở lại. */
async function releaseOrder(tx: Tx, invoiceId: string) {
  const r = await tx.query<{ order_id: string | null; dep: string }>(
    `SELECT i.order_id, COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = i.id AND method = 'DEPOSIT'), 0)::text AS dep
     FROM invoices i WHERE i.id = $1`,
    [invoiceId],
  )
  const o = r.rows[0]
  if (!o?.order_id) return
  await tx.query(
    `UPDATE orders SET deposit_used = deposit_used - $2, status = 'OPEN', completed_at = NULL, updated_at = now()
     WHERE id = $1 AND status <> 'CANCELLED'`,
    [o.order_id, o.dep],
  )
  await tx.query(
    `UPDATE order_lines ol SET delivered_qty = ol.delivered_qty - x.q
     FROM (SELECT product_id, SUM(qty) AS q FROM invoice_lines WHERE invoice_id = $2 GROUP BY product_id) x
     WHERE ol.order_id = $1 AND ol.product_id = x.product_id`,
    [o.order_id, invoiceId],
  )
}
