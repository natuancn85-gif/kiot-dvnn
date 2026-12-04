/**
 * Ghi kế hoạch bút toán vào CSDL (bước commit của 12 §2.1):
 * sổ kho → số dư kho/giá vốn → công nợ (+ phân bổ) → quỹ → điểm → chỉ số → tổng hợp ngày → outbox.
 * Chỉ file này (và cancel.ts) ghi các bảng sổ.
 */
import { randomUUID } from 'node:crypto'
import { DomainError, type DocSource, type OutboxEvent } from '@kiot/contracts'
import { D, type Decimal, applyStockStep, money, qty, toD, value4 } from '@kiot/domain-core'
import { assertReturnParentPosted } from './child-docs'
import { allocateOldestFirst } from './debt'
import type { EngineProviders } from './providers'
import type { LockedSnapshot } from './snapshot'
import {
  ENGINE_PRODUCT_COLUMNS,
  HANDLER_PRODUCT_COLUMNS,
  LINE_COST_TABLES,
  LINE_RETURN_TABLES,
  type LedgerPlan,
  type PartnerKey,
  type PlanLineReturn,
  type PlanStockLine,
  type Tx,
  type Warning,
} from './types'

export interface DocInfo {
  docType: string
  docId: string
  code: string
  version: number
  branchId: string
  txnTime: Date
  actorId: string
  deviceId?: string
  source: DocSource
  /** S16 (CR-012): ca chứa chứng từ → cash_vouchers.shift_id. */
  shiftId?: string | null
}

/** Tích lũy cộng dồn cho các bảng tổng hợp ngày — ghi 1 lần ở cuối theo khóa tăng dần. */
export class DailyAccumulator {
  branch = new Map<string, Decimal>() // date|branch|metric|method
  product = new Map<string, Map<string, Decimal>>() // date|branch|product → cột → số
  fund = new Map<string, { in: Decimal; out: Decimal }>() // fund|branch|date
  partnersTouched = new Map<string, PartnerKey>()

  addBranch(date: string, branchId: string, metric: string, method: string, amount: Decimal) {
    const k = `${date}|${branchId}|${metric}|${method}`
    this.branch.set(k, (this.branch.get(k) ?? new D(0)).plus(amount))
  }
  addProduct(date: string, branchId: string, productId: string, column: string, amount: Decimal) {
    if (amount.isZero()) return
    const k = `${date}|${branchId}|${productId}`
    const m = this.product.get(k) ?? new Map<string, Decimal>()
    m.set(column, (m.get(column) ?? new D(0)).plus(amount))
    this.product.set(k, m)
  }
  addFund(fundId: string, branchId: string, date: string, dir: 'IN' | 'OUT', amount: Decimal) {
    const k = `${fundId}|${branchId}|${date}`
    const cur = this.fund.get(k) ?? { in: new D(0), out: new D(0) }
    if (dir === 'IN') cur.in = cur.in.plus(amount)
    else cur.out = cur.out.plus(amount)
    this.fund.set(k, cur)
  }
}

const voucherTypeCache = new WeakMap<Tx, Map<string, string>>()
async function voucherTypeId(tx: Tx, systemCode: string): Promise<string> {
  let m = voucherTypeCache.get(tx)
  if (!m) voucherTypeCache.set(tx, (m = new Map()))
  const hit = m.get(systemCode)
  if (hit) return hit
  const r = await tx.query<{ id: string }>(`SELECT id FROM cash_voucher_types WHERE system_code = $1`, [
    systemCode,
  ])
  if (!r.rows[0])
    throw new Error(`Chưa có loại thu/chi system_code = ${systemCode || '(trống — thiếu voucherTypeId)'}`)
  m.set(systemCode, r.rows[0].id)
  return r.rows[0].id
}

const same = (a: Decimal, b: Decimal) => a.eq(b)

/**
 * Ghi kế hoạch. Bộ ghi sổ TÍNH LẠI mọi dòng kho bằng applyStockStep trên trạng thái đã khóa và
 * đối chiếu với số handler đưa — lệch nghĩa là handler không dùng buildStockLines → lỗi lập trình.
 * Snapshot được cập nhật theo (để kế hoạch kế tiếp trong cùng giao dịch — vd. sửa = hủy + tạo — đọc đúng).
 */
export async function executePlan(
  tx: Tx,
  snap: LockedSnapshot,
  plan: LedgerPlan,
  doc: DocInfo,
  providers: EngineProviders,
  acc: DailyAccumulator,
): Promise<Warning[]> {
  const warnings: Warning[] = []
  const date = snap.businessDate
  const outbox: OutboxEvent[] = [...plan.outbox]

  // ── Sổ kho ──
  const touchedStock = new Set<string>()
  const touchedCost = new Set<string>()
  for (const l of plan.stock) {
    const bal = snap.stock(l.warehouseId, l.productId)
    const costKey = `${bal.branchId}|${l.productId}`
    const state = snap.cost(bal.branchId, l.productId)
    const q = l.qtyChange.abs()
    const isOut = l.kind === 'OUT' || l.kind === 'SUPPLIER_RETURN'
    if (q.isZero() || isOut !== l.qtyChange.lt(0))
      throw new Error(`Dòng sổ kho sai dấu: kind=${l.kind}, qtyChange=${l.qtyChange.toString()}`)
    const r = applyStockStep(state, { kind: l.kind, qty: q, value: l.value })
    if (
      !same(r.unitCost, l.unitCost) ||
      !same(r.valueChange, l.valueChange) ||
      !same(r.costAdjustment, l.costAdjustment)
    )
      throw new Error(
        `Kế hoạch lệch applyStockStep (hàng ${l.productId}): dùng buildStockLines() trên snapshot đã khóa`,
      )
    const before = bal.onHand
    bal.onHand = qty(bal.onHand.plus(l.qtyChange))
    snap.costs.set(costKey, r.next)
    touchedStock.add(`${l.warehouseId}|${l.productId}`)
    touchedCost.add(costKey)

    await tx.query(
      `INSERT INTO stock_movements(id, branch_id, warehouse_id, product_id, lot_id, serial_id, doc_type, doc_id, doc_line_id,
         doc_code, doc_version, txn_time, step_kind, qty_change, step_value, unit_cost, value_change, cost_adjustment,
         onhand_after, branch_qty_after, branch_value_after, cost_after, reverses_movement_id, partner_type, partner_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
      [
        randomUUID(),
        bal.branchId,
        l.warehouseId,
        l.productId,
        l.lotId ?? null,
        l.serialIds?.length === 1 ? l.serialIds[0] : null,
        doc.docType,
        doc.docId,
        l.docLineId,
        doc.code,
        doc.version,
        doc.txnTime,
        l.kind,
        l.qtyChange.toString(),
        l.value?.toString() ?? null,
        r.unitCost.toString(),
        r.valueChange.toString(),
        r.costAdjustment.toString(),
        bal.onHand.toString(),
        r.next.qty.toString(),
        r.next.value.toString(),
        r.next.lastCost.toString(),
        l.reversesMovementId ?? null,
        l.partner?.type ?? null,
        l.partner?.id ?? null,
      ],
    )
    if (l.lotId !== undefined) {
      await tx.query(
        `INSERT INTO lot_balances(product_id, warehouse_id, lot_id, on_hand) VALUES ($1,$2,$3,$4)
         ON CONFLICT (product_id, warehouse_id, lot_id) DO UPDATE SET on_hand = lot_balances.on_hand + EXCLUDED.on_hand, updated_at = now()`,
        [l.productId, l.warehouseId, l.lotId, l.qtyChange.toString()],
      )
    }
    // Tổng hợp ngày theo hàng: dòng đảo trừ vào đúng nhóm của dòng gốc (ngày hủy ghi số âm).
    const bucketOut = l.reversesMovementId ? l.qtyChange.gt(0) : l.qtyChange.lt(0)
    if (bucketOut) {
      acc.addProduct(date, bal.branchId, l.productId, 'qty_out', l.qtyChange.neg())
      acc.addProduct(date, bal.branchId, l.productId, 'value_out', r.valueChange.neg())
    } else {
      acc.addProduct(date, bal.branchId, l.productId, 'qty_in', l.qtyChange)
      acc.addProduct(date, bal.branchId, l.productId, 'value_in', r.valueChange)
    }
    acc.addProduct(date, bal.branchId, l.productId, 'cost_adjustment', r.costAdjustment)

    // Âm kho (chỉ xảy ra với hóa đơn offline — QĐ-03) / bù tồn.
    if (bal.onHand.lt(0) && l.qtyChange.lt(0)) {
      warnings.push({
        code: 'NEGATIVE_STOCK',
        message: 'Bán âm kho khi đồng bộ',
        details: { warehouseId: l.warehouseId, productId: l.productId, onHandAfter: bal.onHand.toString() },
      })
      if (doc.source === 'offline')
        outbox.push({
          type: 'stock.negative_after_sync',
          payload: {
            invoiceId: doc.docId,
            lineId: l.docLineId,
            warehouseId: l.warehouseId,
            productId: l.productId,
            onhandBefore: before.toString(),
            onhandAfter: bal.onHand.toString(),
          },
        })
    }
    if (before.lt(0) && bal.onHand.gte(0))
      outbox.push({
        type: 'stock.recovered',
        payload: { warehouseId: l.warehouseId, productId: l.productId },
      })
  }
  // ── Giá vốn dòng chứng từ (cột ⚙) — CR-008, CR-009 ──
  if (plan.lineCostTable) await writeLineCosts(tx, plan, doc.docId)
  // ── Lũy kế "đã trả" trên dòng chứng từ gốc (cột ⚙) — CR-009 ──
  for (const r of plan.lineReturns ?? []) await writeLineReturn(tx, r, doc, snap.txnTime)
  for (const k of touchedStock) {
    const [w, p] = k.split('|') as [string, string]
    const b = snap.stock(w, p)
    await tx.query(
      `UPDATE stock_balances SET on_hand = $3, updated_at = now() WHERE product_id = $1 AND warehouse_id = $2`,
      [p, w, b.onHand.toString()],
    )
  }
  for (const k of touchedCost) {
    const [b, p] = k.split('|') as [string, string]
    const s = snap.cost(b, p)
    await tx.query(
      `UPDATE branch_costs SET on_hand_total = $3, stock_value = $4, avg_cost = $5, updated_at = now()
       WHERE branch_id = $1 AND product_id = $2`,
      [b, p, s.qty.toString(), s.value.toString(), s.lastCost.toString()],
    )
  }

  // ── Sổ công nợ ──
  const open = new Map<
    string,
    { partner: PartnerKey; docType: string; docId: string; code: string; time: Date; amt: Decimal }
  >()
  for (const l of plan.partner) {
    if (l.amountChange.isZero()) continue
    const p = snap.partner(l.type, l.partnerId)
    if (p.branchId !== doc.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Đối tác thuộc chi nhánh khác (QĐ-09)', {
        partnerId: l.partnerId,
      })
    p.debt = money(p.debt.plus(l.amountChange))
    const d = l.asDoc ?? { docType: doc.docType, docId: doc.docId, code: doc.code, time: doc.txnTime }
    await tx.query(
      `INSERT INTO partner_ledger(id, partner_type, partner_id, branch_id, doc_type, doc_id, doc_code, txn_time,
         amount_change, balance_after, reverses_entry_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        randomUUID(),
        l.type,
        l.partnerId,
        p.branchId,
        d.docType,
        d.docId,
        d.code,
        doc.txnTime,
        l.amountChange.toString(),
        p.debt.toString(),
        l.reversesEntryId ?? null,
      ],
    )
    acc.partnersTouched.set(`${l.type}|${l.partnerId}`, { type: l.type, id: l.partnerId })
    if (!l.reversesEntryId) {
      const k = `${l.type}|${l.partnerId}|${d.docType}|${d.docId}`
      const cur = open.get(k) ?? { partner: { type: l.type, id: l.partnerId }, ...d, amt: new D(0) }
      if (l.openSince && !l.asDoc && l.openSince < cur.time) cur.time = l.openSince
      cur.amt = cur.amt.plus(l.amountChange)
      open.set(k, cur)
    }
  }
  for (const o of open.values()) {
    if (o.amt.isZero()) continue
    const side = o.amt.gt(0) ? 'DEBIT' : 'CREDIT'
    const r = await tx.query<{ partner_id: string }>(
      `INSERT INTO open_debt_items(partner_type, partner_id, branch_id, doc_type, doc_id, doc_code, doc_time, side,
         original_amount, remaining)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)
       ON CONFLICT (doc_type, doc_id, side) DO UPDATE SET original_amount = EXCLUDED.original_amount,
         remaining = EXCLUDED.remaining, doc_time = EXCLUDED.doc_time, doc_code = EXCLUDED.doc_code, updated_at = now()
       RETURNING partner_id`,
      [
        o.partner.type,
        o.partner.id,
        doc.branchId,
        o.docType,
        o.docId,
        o.code,
        o.time,
        side,
        o.amt.abs().toString(),
      ],
    )
    if (r.rows[0]!.partner_id !== o.partner.id)
      throw new Error('Một chứng từ chỉ có 1 đối tác mỗi phía nợ/có')
  }
  for (const a of plan.allocations) await applyAllocation(tx, doc, a.partner, a)

  // ── Sổ quỹ ──
  for (const c of plan.cash) {
    if (c.amount.lte(0)) throw new Error('Phiếu thu/chi phải có số tiền > 0')
    const code = c.useDocCode
      ? doc.code
      : await providers.codes.next(tx, c.direction === 'IN' ? 'PT' : 'PC', doc.branchId)
    const id = randomUUID()
    await tx.query(
      `INSERT INTO cash_vouchers(id, code, direction, fund_id, branch_id, voucher_type_id, method, amount, txn_time,
         business_date, partner_type, partner_id, payer_payee_name, business_result, status, source_doc_type,
         source_doc_id, source_doc_code, reverses_voucher_id, created_by, note, shift_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'COMPLETED',$15,$16,$17,$18,$19,$20,$21)`,
      [
        id,
        code,
        c.direction,
        c.fundId,
        doc.branchId,
        c.voucherTypeId ?? (await voucherTypeId(tx, c.voucherType ?? '')),
        c.method,
        c.amount.toString(),
        doc.txnTime,
        date,
        c.partner?.type ?? null,
        c.partner?.id ?? null,
        c.partner?.name ?? c.payerPayeeName ?? null,
        c.affectsPnl,
        doc.docType,
        doc.docId,
        doc.code,
        c.reversesVoucherId ?? null,
        doc.actorId,
        c.note ?? null,
        doc.shiftId ?? null,
      ],
    )
    // Phiếu đảo: cùng chiều với phiếu gốc, trừ vào cột của chiều đó ở NGÀY HỦY.
    const signed = c.reversesVoucherId ? c.amount.neg() : c.amount
    acc.addFund(c.fundId, doc.branchId, date, c.direction, signed)
    const fk = `${c.fundId}|${doc.branchId}`
    const fb = snap.funds.get(fk)
    if (fb) snap.funds.set(fk, money(fb.plus(c.direction === 'IN' ? signed : signed.neg())))
  }

  // ── Sổ điểm ──
  for (const pt of plan.points) {
    if (pt.pointsChange.isZero()) continue
    const p = snap.partner('CUSTOMER', pt.customerId)
    p.points = p.points.plus(pt.pointsChange)
    await tx.query(
      `INSERT INTO point_ledger(id, customer_id, branch_id, doc_type, doc_id, doc_line_id, txn_time, points_change,
         balance_after, reason, reverses_entry_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        randomUUID(),
        pt.customerId,
        p.branchId,
        doc.docType,
        doc.docId,
        pt.docLineId ?? null,
        doc.txnTime,
        pt.pointsChange.toString(),
        p.points.toString(),
        pt.reason,
        pt.reversesEntryId ?? null,
      ],
    )
    const earned = pt.reversesEntryId ? pt.pointsChange.neg() : pt.pointsChange
    await tx.query(`UPDATE customer_stats SET total_points = total_points + $2 WHERE customer_id = $1`, [
      pt.customerId,
      earned.gt(0) ? pt.pointsChange.toString() : '0',
    ])
    acc.partnersTouched.set(`CUSTOMER|${pt.customerId}`, { type: 'CUSTOMER', id: pt.customerId })
  }

  // ── Chỉ số mua hàng của khách — CR-008 ──
  for (const cs of plan.customerSales ?? []) {
    const p = snap.partner('CUSTOMER', cs.customerId)
    await tx.query(
      `INSERT INTO customer_sale_entries(id, customer_id, branch_id, doc_type, doc_id, txn_time, invoiced, net, invoice_count,
         reverses_entry_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        randomUUID(),
        cs.customerId,
        p.branchId,
        doc.docType,
        doc.docId,
        doc.txnTime,
        cs.invoiced.toString(),
        cs.net.toString(),
        cs.count,
        cs.reversesEntryId ?? null,
      ],
    )
    await tx.query(
      `UPDATE customer_stats SET total_invoiced = total_invoiced + $2, total_net = total_net + $3, invoice_count = invoice_count + $4,
         last_purchase_at = (SELECT max(e.txn_time) FROM customer_sale_entries e WHERE e.customer_id = $1 AND e.invoice_count > 0
                               AND e.reverses_entry_id IS NULL
                               AND NOT EXISTS (SELECT 1 FROM customer_sale_entries r WHERE r.reverses_entry_id = e.id)),
         updated_at = now()
       WHERE customer_id = $1`,
      [cs.customerId, cs.invoiced.toString(), cs.net.toString(), cs.count],
    )
    acc.partnersTouched.set(`CUSTOMER|${cs.customerId}`, { type: 'CUSTOMER', id: cs.customerId })
    if (!cs.reversesEntryId && cs.count > 0)
      outbox.push({
        type: 'customer.purchase_recorded',
        payload: { customerId: cs.customerId, docType: doc.docType, docId: doc.docId },
        dedupeKey: `customer.purchase_recorded:${doc.docType}:${doc.docId}:${doc.version}`,
      })
  }

  // ── Chỉ số tổng hợp ngày do handler khai ──
  for (const m of plan.metrics) {
    await tx.query(
      `INSERT INTO posted_doc_metrics(doc_type, doc_id, branch_id, business_date, target, metric, method, amount, reverses_id)
       VALUES ($1,$2,$3,$4,'BRANCH',$5,$6,$7,$8)`,
      [
        doc.docType,
        doc.docId,
        doc.branchId,
        date,
        m.metric,
        m.method ?? '',
        m.amount.toString(),
        m.reversesId ?? null,
      ],
    )
    acc.addBranch(date, doc.branchId, m.metric, m.method ?? '', toD(m.amount))
  }
  for (const s of plan.productStats) {
    if (!(HANDLER_PRODUCT_COLUMNS as readonly string[]).includes(s.column))
      throw new Error(`Cột ${s.column} không cho handler khai`)
    await tx.query(
      `INSERT INTO posted_doc_metrics(doc_type, doc_id, branch_id, business_date, target, metric, product_id, amount, reverses_id)
       VALUES ($1,$2,$3,$4,'PRODUCT',$5,$6,$7,$8)`,
      [
        doc.docType,
        doc.docId,
        doc.branchId,
        date,
        s.column,
        s.productId,
        s.amount.toString(),
        s.reversesId ?? null,
      ],
    )
    acc.addProduct(date, doc.branchId, s.productId, s.column, toD(s.amount))
  }

  // ── Outbox (gửi sau commit) ──
  for (const e of outbox)
    await tx.query(
      `INSERT INTO outbox_events(event_type, payload, dedupe_key) VALUES ($1,$2,$3) ON CONFLICT (dedupe_key) DO NOTHING`,
      [e.type, JSON.stringify(e.payload), e.dedupeKey ?? null],
    )
  return warnings
}

/** Trừ 1 khoản có vào 1 khoản nợ (cả hai phải còn đủ). */
export async function applyAllocation(
  tx: Tx,
  doc: { branchId: string },
  partner: PartnerKey,
  a: {
    creditDocType: string
    creditDocId: string
    debitDocType: string
    debitDocId: string
    amount: Decimal
  },
): Promise<void> {
  if (a.amount.lte(0)) return
  for (const [t, id, side] of [
    [a.creditDocType, a.creditDocId, 'CREDIT'],
    [a.debitDocType, a.debitDocId, 'DEBIT'],
  ] as const) {
    const r = await tx.query(
      `UPDATE open_debt_items SET remaining = remaining - $4, updated_at = now()
       WHERE doc_type = $1 AND doc_id = $2 AND side = $3 AND remaining >= $4 AND partner_type = $5 AND partner_id = $6`,
      [t, id, side, a.amount.toString(), partner.type, partner.id],
    )
    if (r.rowCount !== 1) {
      // Báo theo mã chứng từ (HD000123) và số còn lại — không lộ id.
      const cur = await tx.query<{ doc_code: string; remaining: string }>(
        `SELECT doc_code, replace(to_char(remaining, 'FM999,999,999,990'), ',', '.') AS remaining FROM open_debt_items WHERE doc_type = $1 AND doc_id = $2 AND side = $3`,
        [t, id, side],
      )
      const c = cur.rows[0]
      throw new DomainError(
        'VALIDATION_FAILED',
        c
          ? `Phân bổ vượt số còn nợ của ${c.doc_code} (còn ${c.remaining}đ)`
          : `Chứng từ phân bổ không còn nợ (${t})`,
        { side },
      )
    }
  }
  await tx.query(
    `INSERT INTO debt_allocations(id, partner_type, partner_id, branch_id, credit_doc_type, credit_doc_id,
       debit_doc_type, debit_doc_id, amount) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      randomUUID(),
      partner.type,
      partner.id,
      doc.branchId,
      a.creditDocType,
      a.creditDocId,
      a.debitDocType,
      a.debitDocId,
      a.amount.toString(),
    ],
  )
}

/**
 * Sau mọi kế hoạch trong giao dịch: tự phân bổ khoản có → khoản nợ cũ trước cho các đối tác bị động tới,
 * cập nhật customer_stats / supplier_stats, rồi upsert tổng hợp ngày theo khóa tăng dần (làm sau cùng).
 */
export async function finalizeTransaction(
  tx: Tx,
  snap: LockedSnapshot,
  acc: DailyAccumulator,
): Promise<void> {
  const partners = [...acc.partnersTouched.values()].sort((a, b) =>
    `${a.type}|${a.id}` < `${b.type}|${b.id}` ? -1 : 1,
  )
  for (const pk of partners) {
    const p = snap.partner(pk.type, pk.id)
    const items = await tx.query<{
      doc_type: string
      doc_id: string
      doc_code: string
      doc_time: Date
      side: string
      remaining: string
    }>(
      `SELECT doc_type, doc_id, doc_code, doc_time, side, remaining::text FROM open_debt_items
       WHERE partner_type = $1 AND partner_id = $2 AND remaining > 0`,
      [pk.type, pk.id],
    )
    const toItem = (r: (typeof items.rows)[number]) => ({
      docType: r.doc_type,
      docId: r.doc_id,
      code: r.doc_code,
      time: r.doc_time,
      remaining: r.remaining,
    })
    const allocs = allocateOldestFirst(
      items.rows.filter((r) => r.side === 'DEBIT').map(toItem),
      items.rows.filter((r) => r.side === 'CREDIT').map(toItem),
    )
    for (const a of allocs) await applyAllocation(tx, { branchId: p.branchId }, pk, a)
    const agg = await tx.query<{ credit: string; oldest: Date | null }>(
      `SELECT COALESCE(SUM(remaining) FILTER (WHERE side = 'CREDIT'), 0)::text AS credit,
              MIN(doc_time) FILTER (WHERE side = 'DEBIT' AND remaining > 0) AS oldest
       FROM open_debt_items WHERE partner_type = $1 AND partner_id = $2 AND remaining > 0`,
      [pk.type, pk.id],
    )
    p.unallocatedCredit = money(agg.rows[0]!.credit)
    if (pk.type === 'CUSTOMER')
      await tx.query(
        `UPDATE customer_stats SET debt = $2, unallocated_credit = $3, points = $4, oldest_open_debt_at = $5, updated_at = now()
         WHERE customer_id = $1`,
        [pk.id, p.debt.toString(), p.unallocatedCredit.toString(), p.points.toString(), agg.rows[0]!.oldest],
      )
    else
      await tx.query(
        `UPDATE supplier_stats SET debt = $2, unallocated_credit = $3, updated_at = now() WHERE supplier_id = $1`,
        [pk.id, p.debt.toString(), p.unallocatedCredit.toString()],
      )
  }

  // Tổng hợp ngày: theo thứ tự bảng cố định, trong bảng theo khóa tăng dần.
  for (const k of [...acc.branch.keys()].sort()) {
    const [date, branchId, metric, method] = k.split('|') as [string, string, string, string]
    await tx.query(
      `INSERT INTO daily_branch_metrics(business_date, branch_id, metric, method, amount) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (business_date, branch_id, metric, method) DO UPDATE SET amount = daily_branch_metrics.amount + EXCLUDED.amount`,
      [date, branchId, metric, method, acc.branch.get(k)!.toString()],
    )
  }
  const allowed = new Set<string>([...HANDLER_PRODUCT_COLUMNS, ...ENGINE_PRODUCT_COLUMNS])
  for (const k of [...acc.product.keys()].sort()) {
    const [date, branchId, productId] = k.split('|') as [string, string, string]
    const cols = [...acc.product.get(k)!.entries()].filter(([c]) => allowed.has(c))
    if (!cols.length) continue
    const names = cols.map(([c]) => c)
    await tx.query(
      `INSERT INTO daily_product_stats(business_date, branch_id, product_id, ${names.join(', ')})
       VALUES ($1,$2,$3,${names.map((_, i) => `$${i + 4}`).join(',')})
       ON CONFLICT (business_date, branch_id, product_id) DO UPDATE SET
       ${names.map((c) => `${c} = daily_product_stats.${c} + EXCLUDED.${c}`).join(', ')}`,
      [date, branchId, productId, ...cols.map(([, v]) => v.toString())],
    )
  }
  for (const k of [...acc.fund.keys()].sort()) {
    const [fundId, branchId, date] = k.split('|') as [string, string, string]
    const v = acc.fund.get(k)!
    await tx.query(
      `INSERT INTO fund_daily(fund_id, branch_id, business_date, total_in, total_out) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (fund_id, branch_id, business_date) DO UPDATE SET total_in = fund_daily.total_in + EXCLUDED.total_in,
         total_out = fund_daily.total_out + EXCLUDED.total_out`,
      [fundId, branchId, date, v.in.toString(), v.out.toString()],
    )
  }
}

export const zeroValue = () => value4(0)

/** Cột ⚙ giá vốn dòng (CR-008, CR-009): gom dòng sổ kho gốc theo docLineId (và thành phần combo theo docLineId + hàng). */
/** Bảng dòng kho nội bộ (CR-010): dòng → cột giá trị, đầu phiếu nhận tổng. */
const INVENTORY_LINE_TABLES: Record<
  string,
  { header: string; fk: string; valueCol: string; totalCol: string; unitCol?: string }
> = {
  transfer_lines: {
    header: 'transfers',
    fk: 'transfer_id',
    valueCol: 'value',
    totalCol: 'total_value',
    unitCol: 'transfer_price',
  },
  stocktake_lines: {
    header: 'stocktakes',
    fk: 'stocktake_id',
    valueCol: 'diff_value',
    totalCol: 'total_diff_value',
  },
  disposal_lines: { header: 'disposals', fk: 'disposal_id', valueCol: 'value', totalCol: 'total_value' },
  internal_issue_lines: {
    header: 'internal_issues',
    fk: 'internal_issue_id',
    valueCol: 'value',
    totalCol: 'total_value',
  },
}

/** Cũng dùng cho bộ tính lại giá vốn (S18): plan.stock dựng lại từ dòng sổ kho đang lưu của chứng từ. */
export async function writeLineCosts(
  tx: Tx,
  plan: Pick<LedgerPlan, 'stock' | 'lineCostTable'>,
  docId: string,
): Promise<void> {
  const table = plan.lineCostTable!
  if (!(LINE_COST_TABLES as readonly string[]).includes(table))
    throw new Error(`Bảng ${table} không nhận giá vốn dòng`)
  const inv = INVENTORY_LINE_TABLES[table]
  if (inv) return writeInventoryLineCosts(tx, plan, docId, table, inv)
  const inbound = table === 'sales_return_lines'
  type Acc = { qty: Decimal; value: Decimal; adj: Decimal }
  const per = new Map<string, Acc>()
  const perComp = new Map<string, Acc>()
  const add = (m: Map<string, Acc>, k: string, l: PlanStockLine) => {
    const cur = m.get(k) ?? { qty: new D(0), value: new D(0), adj: new D(0) }
    cur.qty = cur.qty.plus(l.qtyChange.abs())
    cur.value = cur.value.plus(inbound ? l.valueChange : l.valueChange.neg())
    cur.adj = cur.adj.plus(l.costAdjustment)
    m.set(k, cur)
  }
  for (const l of plan.stock) {
    if (!l.docLineId || l.reversesMovementId) continue
    if (inbound ? !l.qtyChange.gt(0) : !l.qtyChange.lt(0)) continue
    add(per, l.docLineId, l)
    add(perComp, `${l.docLineId}|${l.productId}`, l)
  }
  const unit = (c: Acc) => (c.qty.isZero() ? '0' : c.value.div(c.qty).toDecimalPlaces(6).toString())
  for (const [lineId, c] of per) {
    if (table === 'invoice_lines')
      await tx.query(`UPDATE invoice_lines SET unit_cost = $2, cost_amount = $3 WHERE id = $1`, [
        lineId,
        unit(c),
        c.value.toDecimalPlaces(4).toString(),
      ])
    else if (table === 'sales_return_lines')
      await tx.query(`UPDATE sales_return_lines SET unit_cost = $2 WHERE id = $1`, [lineId, unit(c)])
    else
      await tx.query(
        `UPDATE purchase_return_lines SET unit_cost = $2, value_change = $3, cost_adjustment = $4 WHERE id = $1`,
        [lineId, unit(c), c.value.neg().toDecimalPlaces(4).toString(), c.adj.toDecimalPlaces(4).toString()],
      )
  }
  const comp =
    table === 'invoice_lines'
      ? { t: 'invoice_line_components', fk: 'invoice_line_id' }
      : table === 'sales_return_lines'
        ? { t: 'sales_return_line_components', fk: 'sales_return_line_id' }
        : null
  if (comp)
    for (const [k, c] of perComp) {
      const [lineId, productId] = k.split('|') as [string, string]
      await tx.query(
        `UPDATE ${comp.t} SET unit_cost = $3 WHERE ${comp.fk} = $1 AND component_product_id = $2`,
        [lineId, productId, unit(c)],
      )
    }
}

/**
 * Kiểm kho / xuất hủy / xuất dùng nội bộ (CR-010): giá vốn dòng = |Σ giá trị| ÷ Σ SL; giá trị dòng có dấu theo sổ kho
 * (kiểm kho: thừa +, thiếu −; xuất: giá trị xuất dương). Tổng đầu phiếu = Σ dòng.
 */
async function writeInventoryLineCosts(
  tx: Tx,
  plan: Pick<LedgerPlan, 'stock'>,
  docId: string,
  table: string,
  t: { header: string; fk: string; valueCol: string; totalCol: string; unitCol?: string },
): Promise<void> {
  const signed = table === 'stocktake_lines'
  const per = new Map<string, { qty: Decimal; value: Decimal }>()
  for (const l of plan.stock) {
    if (!l.docLineId || l.reversesMovementId) continue
    if (!signed && !l.qtyChange.lt(0)) continue
    const cur = per.get(l.docLineId) ?? { qty: new D(0), value: new D(0) }
    cur.qty = cur.qty.plus(l.qtyChange.abs())
    cur.value = cur.value.plus(signed ? l.valueChange : l.valueChange.neg())
    per.set(l.docLineId, cur)
  }
  for (const [lineId, c] of per)
    await tx.query(`UPDATE ${table} SET ${t.unitCol ?? 'unit_cost'} = $2, ${t.valueCol} = $3 WHERE id = $1`, [
      lineId,
      c.qty.isZero() ? '0' : c.value.abs().div(c.qty).toDecimalPlaces(6).toString(),
      c.value.toDecimalPlaces(4).toString(),
    ])
  await tx.query(
    `UPDATE ${t.header} SET ${t.totalCol} = (SELECT COALESCE(sum(${t.valueCol}), 0) FROM ${table} WHERE ${t.fk} = $1)
     WHERE id = $1`,
    [docId],
  )
}

/** Cột ⚙ "đã trả" (CR-009): ghi sổ line_return_entries + cộng vào dòng gốc; kiểm SL đã trả handler dùng để tính. */
async function writeLineReturn(tx: Tx, r: PlanLineReturn, info: DocInfo, at: Date): Promise<void> {
  if (!(LINE_RETURN_TABLES as readonly string[]).includes(r.table))
    throw new Error(`Bảng ${r.table} không nhận "đã trả"`)
  const z = (v: Decimal | undefined) => (v ?? new D(0)).toString()
  await tx.query(
    `INSERT INTO line_return_entries(id, doc_type, doc_id, target_table, target_line_id, qty, gross, pre_tax, vat, points,
       txn_time, reverses_entry_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      randomUUID(),
      info.docType,
      info.docId,
      r.table,
      r.lineId,
      r.qty.toString(),
      z(r.gross),
      z(r.preTax),
      z(r.vat),
      z(r.points),
      at,
      r.reversesEntryId ?? null,
    ],
  )
  const params: unknown[] = [r.lineId, r.qty.toString()]
  let sql =
    r.table === 'invoice_lines'
      ? `UPDATE invoice_lines SET qty_returned = qty_returned + $2, refunded_gross = refunded_gross + $3,
           refunded_pre_tax = refunded_pre_tax + $4, refunded_vat = refunded_vat + $5, refunded_points = refunded_points + $6
         WHERE id = $1`
      : `UPDATE ${r.table} SET qty_returned = qty_returned + $2 WHERE id = $1`
  if (r.table === 'invoice_lines') params.push(z(r.gross), z(r.preTax), z(r.vat), z(r.points))
  if (r.expectQtyReturned) {
    params.push(r.expectQtyReturned.toString())
    sql += ` AND qty_returned = $${params.length}`
  }
  const u = await tx.query(sql + ' RETURNING id', params)
  if (!u.rowCount)
    throw new DomainError(
      'VERSION_CONFLICT',
      'Dòng hàng vừa được trả ở giao dịch khác — tải lại rồi thử lại',
      {
        table: r.table,
        lineId: r.lineId,
      },
    )
  // CR-044: phiếu trả mới (không phải dòng đảo khi hủy) — chứng từ gốc phải còn hiệu lực SAU khi đã khóa dòng gốc
  // (lệnh hủy gốc chạy song song đã xong trước thì chặn tại đây).
  if (!r.reversesEntryId) await assertReturnParentPosted(tx, r.table, r.lineId)
}
