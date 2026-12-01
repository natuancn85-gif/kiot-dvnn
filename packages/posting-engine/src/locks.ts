/**
 * Tạo dòng số dư còn thiếu rồi khóa theo thứ tự cứng (12 §3.1), đọc ảnh chụp số dư đã khóa.
 */
import { DomainError } from '@kiot/contracts'
import { money, qty, toD, unitCost, value4 } from '@kiot/domain-core'
import type { OrderedLocks } from './lock-order'
import { LockedSnapshot } from './snapshot'
import type { Tx } from './types'

export async function acquireLocks(
  tx: Tx,
  o: OrderedLocks,
  opts: { txnTimeOverride?: Date } = {},
): Promise<LockedSnapshot> {
  // ── 1. Số dư kho rồi giá vốn ──
  if (o.stock.length) {
    const pIds = o.stock.map((k) => k.productId)
    const wIds = o.stock.map((k) => k.warehouseId)
    const bIds = o.stock.map((k) => k.branchId)
    // Kho phải thuộc đúng chi nhánh khai trong khóa.
    const wh = await tx.query<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM warehouses WHERE id = ANY($1::uuid[])`,
      [[...new Set(wIds)]],
    )
    const whBranch = new Map(wh.rows.map((r) => [r.id, r.branch_id]))
    for (const k of o.stock) {
      const b = whBranch.get(k.warehouseId)
      if (!b) throw new DomainError('NOT_FOUND', `Không thấy kho ${k.warehouseId}`)
      if (b !== k.branchId)
        throw new DomainError('VALIDATION_FAILED', `Kho ${k.warehouseId} không thuộc chi nhánh ${k.branchId}`)
    }
    // Tạo dòng thiếu TRƯỚC khi khóa (đúng thứ tự khóa), tránh deadlock khi 2 giao dịch cùng chèn.
    await tx.query(
      `INSERT INTO stock_balances(product_id, warehouse_id, branch_id)
       SELECT p, w, b FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY AS k(p, w, b, n) ORDER BY n
       ON CONFLICT (product_id, warehouse_id) DO NOTHING`,
      [pIds, wIds, bIds],
    )
    await tx.query(
      `INSERT INTO branch_costs(branch_id, product_id)
       SELECT b, p FROM unnest($1::uuid[], $2::uuid[]) WITH ORDINALITY AS k(b, p, n) ORDER BY n
       ON CONFLICT (branch_id, product_id) DO NOTHING`,
      [o.costs.map((k) => k.branchId), o.costs.map((k) => k.productId)],
    )
  }

  // Khóa toàn bộ stock_balances, XONG HẾT rồi mới khóa branch_costs (không xen kẽ).
  const sb = o.stock.length
    ? await tx.query<{
        product_id: string
        warehouse_id: string
        branch_id: string
        on_hand: string
        reserved: string
      }>(
        `SELECT sb.product_id, sb.warehouse_id, sb.branch_id, sb.on_hand::text, sb.reserved::text
         FROM stock_balances sb JOIN unnest($1::uuid[], $2::uuid[]) AS k(p, w) ON sb.product_id = k.p AND sb.warehouse_id = k.w
         ORDER BY sb.branch_id, sb.warehouse_id, sb.product_id
         FOR UPDATE OF sb`,
        [o.stock.map((k) => k.productId), o.stock.map((k) => k.warehouseId)],
      )
    : { rows: [] }
  const bc = o.costs.length
    ? await tx.query<{
        branch_id: string
        product_id: string
        on_hand_total: string
        stock_value: string
        avg_cost: string
      }>(
        `SELECT bc.branch_id, bc.product_id, bc.on_hand_total::text, bc.stock_value::text, bc.avg_cost::text
         FROM branch_costs bc JOIN unnest($1::uuid[], $2::uuid[]) AS k(b, p) ON bc.branch_id = k.b AND bc.product_id = k.p
         ORDER BY bc.branch_id, bc.product_id
         FOR UPDATE OF bc`,
        [o.costs.map((k) => k.branchId), o.costs.map((k) => k.productId)],
      )
    : { rows: [] }

  // ── 2. Lô: (kho, hàng), trong đó "Chưa có lô" trước, rồi HSD tăng dần, rồi lot_id ──
  const lots = o.lots.length
    ? await tx.query<{ warehouse_id: string; product_id: string; lot_id: string | null; on_hand: string }>(
        `SELECT lb.warehouse_id, lb.product_id, lb.lot_id, lb.on_hand::text
         FROM lot_balances lb
         JOIN unnest($1::uuid[], $2::uuid[]) AS k(w, p) ON lb.warehouse_id = k.w AND lb.product_id = k.p
         LEFT JOIN product_lots pl ON pl.id = lb.lot_id
         ORDER BY lb.warehouse_id, lb.product_id, (lb.lot_id IS NOT NULL), pl.expiry_date NULLS FIRST, lb.lot_id
         FOR UPDATE OF lb`,
        [o.lots.map((k) => k.warehouseId), o.lots.map((k) => k.productId)],
      )
    : { rows: [] }

  // ── 3. Serial: cập nhật nguyên tử có điều kiện trạng thái ──
  for (const s of o.serials) {
    if (!s.serialIds.length) continue
    const r = await tx.query(
      `UPDATE product_serials SET status = $1, updated_at = now()
       WHERE id = ANY($2::uuid[]) AND status = $3 AND warehouse_id = $4 RETURNING id`,
      [s.setStatus, s.serialIds, s.expectStatus, s.warehouseId],
    )
    if (r.rowCount !== new Set(s.serialIds).size)
      throw new DomainError('SERIAL_UNAVAILABLE', 'Có serial không ở trạng thái hợp lệ', {
        warehouseId: s.warehouseId,
        expected: s.expectStatus,
      })
  }

  // ── 4. Số dư đối tác (khách lẻ không có khóa) ──
  const custIds = o.partners.filter((p) => p.type === 'CUSTOMER').map((p) => p.id)
  const supIds = o.partners.filter((p) => p.type === 'SUPPLIER').map((p) => p.id)
  if (custIds.length)
    await tx.query(
      `INSERT INTO customer_stats(customer_id, branch_id)
       SELECT id, branch_id FROM customers WHERE id = ANY($1::uuid[]) ORDER BY id
       ON CONFLICT (customer_id) DO NOTHING`,
      [custIds],
    )
  if (supIds.length)
    await tx.query(
      `INSERT INTO supplier_stats(supplier_id, branch_id)
       SELECT id, branch_id FROM suppliers WHERE id = ANY($1::uuid[]) ORDER BY id
       ON CONFLICT (supplier_id) DO NOTHING`,
      [supIds],
    )
  const cs = custIds.length
    ? await tx.query<{
        id: string
        branch_id: string
        debt: string
        unallocated_credit: string
        points: string
        debt_limit: string | null
      }>(
        `SELECT cs.customer_id AS id, cs.branch_id, cs.debt::text, cs.unallocated_credit::text, cs.points::text,
                c.debt_limit::text AS debt_limit
         FROM customer_stats cs JOIN customers c ON c.id = cs.customer_id
         WHERE cs.customer_id = ANY($1::uuid[]) ORDER BY cs.customer_id FOR UPDATE OF cs`,
        [custIds],
      )
    : { rows: [] }
  const ss = supIds.length
    ? await tx.query<{ id: string; branch_id: string; debt: string; unallocated_credit: string }>(
        `SELECT supplier_id AS id, branch_id, debt::text, unallocated_credit::text
         FROM supplier_stats WHERE supplier_id = ANY($1::uuid[]) ORDER BY supplier_id FOR UPDATE`,
        [supIds],
      )
    : { rows: [] }
  if (cs.rows.length !== new Set(custIds).size) throw new DomainError('NOT_FOUND', 'Không thấy khách hàng')
  if (ss.rows.length !== new Set(supIds).size) throw new DomainError('NOT_FOUND', 'Không thấy nhà cung cấp')

  // ── 5. Khóa tư vấn quỹ tiền mặt (chỉ khi bật chặn chi vượt tồn quỹ) ──
  const fundBal: { key: string; bal: string }[] = []
  for (const f of o.funds) {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 727))`, [
      `fund:${f.fundId}:${f.branchId}`,
    ])
    const r = await tx.query<{ bal: string }>(
      `SELECT COALESCE(SUM(total_in - total_out), 0)::text AS bal FROM fund_daily WHERE fund_id = $1 AND branch_id = $2`,
      [f.fundId, f.branchId],
    )
    fundBal.push({ key: `${f.fundId}|${f.branchId}`, bal: r.rows[0]!.bal })
  }

  // Giờ ghi sổ lấy SAU khi khóa → đơn điệu theo từng (hàng × chi nhánh), khớp thứ tự seq.
  let txnTime = opts.txnTimeOverride
  if (!txnTime) {
    const t = await tx.query<{ t: Date }>(`SELECT clock_timestamp() AS t`)
    txnTime = t.rows[0]!.t
  }

  const snap = new LockedSnapshot(txnTime)
  for (const r of sb.rows)
    snap.stocks.set(`${r.warehouse_id}|${r.product_id}`, {
      branchId: r.branch_id,
      warehouseId: r.warehouse_id,
      productId: r.product_id,
      onHand: qty(r.on_hand),
      reserved: qty(r.reserved),
    })
  for (const r of bc.rows)
    snap.costs.set(`${r.branch_id}|${r.product_id}`, {
      qty: qty(r.on_hand_total),
      value: value4(r.stock_value),
      lastCost: unitCost(r.avg_cost),
    })
  for (const k of o.lots) snap.lots.set(`${k.warehouseId}|${k.productId}|*`, qty(0))
  for (const r of lots.rows)
    snap.lots.set(`${r.warehouse_id}|${r.product_id}|${r.lot_id ?? ''}`, qty(r.on_hand))
  for (const r of cs.rows)
    snap.partners.set(`CUSTOMER|${r.id}`, {
      type: 'CUSTOMER',
      id: r.id,
      branchId: r.branch_id,
      debt: money(r.debt),
      unallocatedCredit: money(r.unallocated_credit),
      points: toD(r.points),
      debtLimit: r.debt_limit === null ? null : money(r.debt_limit),
    })
  for (const r of ss.rows)
    snap.partners.set(`SUPPLIER|${r.id}`, {
      type: 'SUPPLIER',
      id: r.id,
      branchId: r.branch_id,
      debt: money(r.debt),
      unallocatedCredit: money(r.unallocated_credit),
      points: toD(0),
      debtLimit: null,
    })
  for (const f of fundBal) snap.funds.set(f.key, money(f.bal))
  return snap
}
