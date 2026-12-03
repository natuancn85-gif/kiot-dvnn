/**
 * Đổi thời gian giao dịch (S18 — QĐ-02, 12 §5): chỉ chứng từ đang có hiệu lực thuộc TIME_CHANGE_DOC_TYPES (chủ dự án chốt
 * 01/12/2026: không đổi giờ chuyển hàng, kiểm kho). Mọi dòng sổ của chứng từ dời sang giờ mới (tổng hợp ngày dời theo ngày mới),
 * rồi tính lại giá vốn từ min(giờ cũ, giờ mới) — kể cả chi nhánh nhận hàng chuyển.
 * Chặn: kỳ đã khóa (PERIOD_LOCKED), làm âm tồn ở thời điểm nào đó (TIME_CHANGE_NEGATIVE_STOCK),
 * chuỗi lan truyền chạm kỳ khóa của chi nhánh khác (RECALC_CHAIN_LOCKED).
 * Số dư sau (balance_after) của sổ công nợ / điểm giữ theo thứ tự ghi sổ (seq) — không đổi.
 */
import { DomainError } from '@kiot/contracts'
import { D, type Decimal, businessDate, toD } from '@kiot/domain-core'
import { orderLocks } from './lock-order'
import { acquireLocks } from './locks'
import type { EngineProviders } from './providers'
import {
  RECALC_INLINE_LIMIT,
  type RecalcTarget,
  branchLockedAt,
  countFrom,
  enqueueTarget,
  recalcInline,
} from './recalc'
import type { DocumentHandler, SavedDocRef, StockKey, Tx } from './types'

export const TIME_CHANGE_DOC_TYPES = ['PN', 'THN', 'HD', 'TH', 'XH', 'XD'] as const

export interface TimeChangeMeta {
  clientUuid: string
  actorId: string
  reason?: string
}

export interface TimeChangeInfo {
  docType: string
  docId: string
  code: string
  oldTime: string
  newTime: string
  /** Số dòng sổ kho cần tính lại (mọi chi nhánh trong chuỗi lan truyền). */
  rows: number
  /** true: vượt giới hạn → tính lại chạy nền (báo cáo hiện "đang tính lại giá vốn"). */
  background: boolean
  /** Chứng từ bị đổi giá vốn (khi tính ngay). */
  changedDocs: { docType: string; docId: string; code: string }[]
  /** Chi nhánh khác bị lan truyền (nhận hàng chuyển). */
  propagatedBranches: string[]
}

interface Move {
  id: string
  product_id: string
  warehouse_id: string
  branch_id: string
  qty_change: string
  value_change: string
  cost_adjustment: string
}

const CURRENT = (alias: string, revCol: string, table: string) =>
  `${alias}.${revCol} IS NULL AND NOT EXISTS (SELECT 1 FROM ${table} r WHERE r.${revCol} = ${alias}.id)`

export async function applyTimeChange(
  tx: Tx,
  providers: EngineProviders,
  handler: DocumentHandler<unknown> | undefined,
  saved: SavedDocRef,
  newTime: Date,
  meta: TimeChangeMeta,
  opts: { dryRun: boolean; inlineLimit?: number },
): Promise<TimeChangeInfo> {
  if (!(TIME_CHANGE_DOC_TYPES as readonly string[]).includes(saved.docType))
    throw new DomainError('VALIDATION_FAILED', 'Loại chứng từ này không đổi được thời gian')
  if (Number.isNaN(newTime.getTime()))
    throw new DomainError('VALIDATION_FAILED', 'Thời gian mới không hợp lệ')
  const now = (await tx.query<{ t: Date }>(`SELECT clock_timestamp() AS t`)).rows[0]!.t
  if (newTime > now) throw new DomainError('VALIDATION_FAILED', 'Không đổi sang thời gian trong tương lai')
  const oldTime = saved.txnTime
  if (newTime.getTime() === oldTime.getTime())
    throw new DomainError('VALIDATION_FAILED', 'Thời gian mới trùng thời gian hiện tại')
  const tmin = newTime < oldTime ? newTime : oldTime
  const oldDate = businessDate(oldTime)
  const newDate = businessDate(newTime)

  // ── Dòng sổ kho đang có hiệu lực của chứng từ + khóa theo thứ tự chuẩn ──
  const moves = (
    await tx.query<Move>(
      `SELECT m.id, m.product_id, m.warehouse_id, m.branch_id, m.qty_change::text, m.value_change::text,
              m.cost_adjustment::text
       FROM stock_movements m
       WHERE m.doc_type = $1 AND m.doc_id = $2 AND m.doc_version = $3 AND ${CURRENT('m', 'reverses_movement_id', 'stock_movements')}`,
      [saved.docType, saved.docId, saved.version],
    )
  ).rows
  const keys = new Map<string, StockKey>()
  for (const m of moves)
    keys.set(`${m.warehouse_id}|${m.product_id}`, {
      branchId: m.branch_id,
      warehouseId: m.warehouse_id,
      productId: m.product_id,
    })
  await acquireLocks(tx, orderLocks({ stock: [...keys.values()] }))
  await providers.periodLock.assertOpen(tx, saved.branchId, oldTime)
  await providers.periodLock.assertOpen(tx, saved.branchId, newTime)

  // ── Tồn không được âm ở bất kỳ thời điểm nào sau khi dời (trừ chỗ vốn đã âm do hóa đơn offline;
  //    thiết lập "Cho phép giao dịch khi hết tồn kho" bật → bỏ kiểm, CR-032) ──
  const movedIds = new Set(moves.map((m) => m.id))
  const allowNegative = await providers.stockPolicy.allowNegative(tx, saved.branchId)
  for (const k of allowNegative ? [] : keys.values()) {
    const before = await tx.query<{ oh: string }>(
      `SELECT onhand_after::text AS oh FROM stock_movements WHERE product_id = $1 AND warehouse_id = $2 AND txn_time < $3
       ORDER BY txn_time DESC, seq DESC LIMIT 1`,
      [k.productId, k.warehouseId, tmin],
    )
    const rows = (
      await tx.query<{ id: string; seq: string; txn_time: Date; qty_change: string; onhand_after: string }>(
        `SELECT id, seq::text, txn_time, qty_change::text, onhand_after::text FROM stock_movements
         WHERE product_id = $1 AND warehouse_id = $2 AND txn_time >= $3`,
        [k.productId, k.warehouseId, tmin],
      )
    ).rows.map((r) => ({ ...r, t: movedIds.has(r.id) ? newTime : r.txn_time }))
    rows.sort((a, b) => a.t.getTime() - b.t.getTime() || (BigInt(a.seq) < BigInt(b.seq) ? -1 : 1))
    let run: Decimal = toD(before.rows[0]?.oh ?? 0)
    for (const r of rows) {
      run = run.plus(r.qty_change)
      if (run.lt(0) && run.lt(r.onhand_after)) {
        const p = await tx.query<{ code: string; name: string }>(
          `SELECT code, name FROM products WHERE id = $1`,
          [k.productId],
        )
        const ten = p.rows[0] ? `${p.rows[0].code} ${p.rows[0].name}` : 'một mặt hàng'
        throw new DomainError(
          'TIME_CHANGE_NEGATIVE_STOCK',
          `Đổi thời gian làm tồn "${ten}" bị âm (${run.toString()}) lúc ${r.t.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}. ` +
            'Bật "Cho phép giao dịch khi hết tồn kho" trong Thiết lập nếu muốn cho phép',
          {
            productId: k.productId,
            warehouseId: k.warehouseId,
            at: r.t.toISOString(),
            onHand: run.toString(),
          },
        )
      }
    }
  }

  // ── Dò chuỗi lan truyền (chuyển hàng sang chi nhánh khác) — chạm kỳ khóa → chặn ──
  const nodes = new Map<string, RecalcTarget>()
  const queue: RecalcTarget[] = []
  for (const k of keys.values()) {
    const n = { productId: k.productId, branchId: k.branchId, fromTime: tmin }
    if (!nodes.has(`${n.productId}|${n.branchId}`)) {
      nodes.set(`${n.productId}|${n.branchId}`, n)
      queue.push(n)
    }
  }
  while (queue.length) {
    const n = queue.shift()!
    const r = await tx.query<{ branch_id: string; txn_time: Date; doc_id: string }>(
      `SELECT DISTINCT ON (rc.branch_id) rc.branch_id, rc.txn_time, rc.doc_id
       FROM stock_movements s JOIN stock_movements rc ON rc.doc_type = 'CHN' AND rc.doc_id = s.doc_id
         AND rc.doc_line_id = s.doc_line_id AND rc.product_id = s.product_id AND rc.reverses_movement_id IS NULL
       WHERE s.doc_type = 'CH' AND s.product_id = $1 AND s.branch_id = $2 AND s.txn_time >= $3
         AND s.reverses_movement_id IS NULL AND rc.branch_id <> $2
         AND NOT COALESCE((SELECT price_locked_mismatch FROM transfers WHERE id = s.doc_id), false)
       ORDER BY rc.branch_id, rc.txn_time`,
      [n.productId, n.branchId, n.fromTime],
    )
    for (const x of r.rows) {
      if (await branchLockedAt(tx, x.branch_id, x.txn_time))
        throw new DomainError(
          'RECALC_CHAIN_LOCKED',
          'Đổi thời gian làm đổi giá vốn hàng đã chuyển sang chi nhánh đã khóa sổ',
          { branchId: x.branch_id, transferId: x.doc_id },
        )
      const k = `${n.productId}|${x.branch_id}`
      const cur = nodes.get(k)
      if (cur && cur.fromTime <= x.txn_time) continue
      const next = { productId: n.productId, branchId: x.branch_id, fromTime: x.txn_time }
      nodes.set(k, next)
      queue.push(next)
    }
  }
  let rows = 0
  for (const n of nodes.values()) rows += await countFrom(tx, n)
  const background = rows > (opts.inlineLimit ?? RECALC_INLINE_LIMIT)

  // ── Dời giờ mọi dòng sổ của chứng từ ──
  await tx.query(`UPDATE stock_movements SET txn_time = $2 WHERE id = ANY($1::uuid[])`, [
    [...movedIds],
    newTime,
  ])
  await tx.query(`UPDATE posted_documents SET txn_time = $3 WHERE doc_type = $1 AND doc_id = $2`, [
    saved.docType,
    saved.docId,
    newTime,
  ])
  await handler?.onTimeChanged?.(tx, saved, newTime)
  const docParams = [saved.docType, saved.docId, newTime]
  await tx.query(
    `UPDATE partner_ledger p SET txn_time = $3 WHERE p.doc_type = $1 AND p.doc_id = $2 AND ${CURRENT('p', 'reverses_entry_id', 'partner_ledger')}`,
    docParams,
  )
  await tx.query(`UPDATE open_debt_items SET doc_time = $3 WHERE doc_type = $1 AND doc_id = $2`, docParams)
  for (const t of ['point_ledger', 'customer_sale_entries', 'line_return_entries'])
    await tx.query(
      `UPDATE ${t} p SET txn_time = $3 WHERE p.doc_type = $1 AND p.doc_id = $2 AND ${CURRENT('p', 'reverses_entry_id', t)}`,
      docParams,
    )
  const vouchers = (
    await tx.query<{ id: string; fund_id: string; direction: 'IN' | 'OUT'; amount: string }>(
      `UPDATE cash_vouchers SET txn_time = $3, business_date = $4
       WHERE source_doc_type = $1 AND source_doc_id = $2 AND reverses_voucher_id IS NULL AND status = 'COMPLETED'
       RETURNING id, fund_id, direction, amount::text`,
      [...docParams, newDate],
    )
  ).rows
  const metrics = (
    await tx.query<{
      target: string
      metric: string
      method: string
      product_id: string | null
      amount: string
    }>(
      `UPDATE posted_doc_metrics p SET business_date = $3 WHERE p.doc_type = $1 AND p.doc_id = $2
         AND ${CURRENT('p', 'reverses_id', 'posted_doc_metrics')}
       RETURNING target, metric, method, product_id, amount::text`,
      [saved.docType, saved.docId, newDate],
    )
  ).rows

  // ── Tổng hợp ngày: chuyển từ ngày cũ sang ngày mới ──
  if (oldDate !== newDate) {
    const prod = new Map<string, Map<string, Decimal>>() // branch|product → cột → số
    const addP = (b: string, p: string, col: string, v: Decimal) => {
      if (v.isZero()) return
      const k = `${b}|${p}`
      const m = prod.get(k) ?? new Map<string, Decimal>()
      m.set(col, (m.get(col) ?? new D(0)).plus(v))
      prod.set(k, m)
    }
    for (const m of moves) {
      const q = toD(m.qty_change)
      if (q.lt(0)) {
        addP(m.branch_id, m.product_id, 'qty_out', q.neg())
        addP(m.branch_id, m.product_id, 'value_out', toD(m.value_change).neg())
      } else {
        addP(m.branch_id, m.product_id, 'qty_in', q)
        addP(m.branch_id, m.product_id, 'value_in', toD(m.value_change))
      }
      addP(m.branch_id, m.product_id, 'cost_adjustment', toD(m.cost_adjustment))
    }
    const branch = new Map<string, Decimal>() // metric|method
    for (const x of metrics) {
      if (x.target === 'BRANCH') {
        const k = `${x.metric}|${x.method}`
        branch.set(k, (branch.get(k) ?? new D(0)).plus(x.amount))
      } else if (x.product_id) addP(saved.branchId, x.product_id, x.metric, toD(x.amount))
    }
    for (const [date, sign] of [
      [oldDate, -1],
      [newDate, 1],
    ] as const) {
      for (const k of [...prod.keys()].sort()) {
        const [b, p] = k.split('|') as [string, string]
        const cols = [...prod.get(k)!.entries()]
        await tx.query(
          `INSERT INTO daily_product_stats(business_date, branch_id, product_id, ${cols.map(([c]) => c).join(', ')})
           VALUES ($1,$2,$3,${cols.map((_, i) => `$${i + 4}`).join(',')})
           ON CONFLICT (business_date, branch_id, product_id) DO UPDATE SET
           ${cols.map(([c]) => `${c} = daily_product_stats.${c} + EXCLUDED.${c}`).join(', ')}`,
          [date, b, p, ...cols.map(([, v]) => v.times(sign).toString())],
        )
      }
      for (const k of [...branch.keys()].sort()) {
        const [metric, method] = k.split('|') as [string, string]
        await tx.query(
          `INSERT INTO daily_branch_metrics(business_date, branch_id, metric, method, amount) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (business_date, branch_id, metric, method) DO UPDATE SET amount = daily_branch_metrics.amount + EXCLUDED.amount`,
          [date, saved.branchId, metric, method, branch.get(k)!.times(sign).toString()],
        )
      }
      for (const v of vouchers) {
        const a = toD(v.amount).times(sign).toString()
        await tx.query(
          `INSERT INTO fund_daily(fund_id, branch_id, business_date, total_in, total_out) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (fund_id, branch_id, business_date) DO UPDATE SET total_in = fund_daily.total_in + EXCLUDED.total_in,
             total_out = fund_daily.total_out + EXCLUDED.total_out`,
          [v.fund_id, saved.branchId, date, v.direction === 'IN' ? a : '0', v.direction === 'OUT' ? a : '0'],
        )
      }
    }
  }

  // ── Tính lại giá vốn: ngay (≤ giới hạn) hoặc chạy nền ──
  const originKeys = new Set([...keys.values()].map((k) => `${k.productId}|${k.branchId}`))
  const starts = [...nodes.values()].filter((n) => originKeys.has(`${n.productId}|${n.branchId}`))
  let changedDocs: TimeChangeInfo['changedDocs'] = []
  if (background) {
    if (!opts.dryRun) for (const n of nodes.values()) await enqueueTarget(tx, n, 'TIME_CHANGE')
  } else if (starts.length) {
    const r = await recalcInline(tx, starts, { isLocked: (b, at) => branchLockedAt(tx, b, at) })
    if (r.docs.length) {
      const codes = await tx.query<{ doc_type: string; doc_id: string; code: string }>(
        `SELECT doc_type, doc_id, code FROM posted_documents WHERE (doc_type, doc_id) IN
           (SELECT * FROM unnest($1::text[], $2::uuid[])) ORDER BY txn_time, code`,
        [r.docs.map((d) => d.docType), r.docs.map((d) => d.docId)],
      )
      changedDocs = codes.rows.map((x) => ({ docType: x.doc_type, docId: x.doc_id, code: x.code }))
    }
  }

  if (!opts.dryRun)
    await providers.audit.write(tx, {
      userId: meta.actorId,
      branchId: saved.branchId,
      module: 'posting',
      action: 'TIME_CHANGE',
      entityType: saved.docType,
      entityId: saved.docId,
      entityCode: saved.code,
      before: { txnTime: oldTime.toISOString() },
      after: { txnTime: newTime.toISOString(), reason: meta.reason ?? null, rows, background },
    })
  return {
    docType: saved.docType,
    docId: saved.docId,
    code: saved.code,
    oldTime: oldTime.toISOString(),
    newTime: newTime.toISOString(),
    rows,
    background,
    changedDocs,
    propagatedBranches: [
      ...new Set([...nodes.values()].map((n) => n.branchId).filter((b) => b !== saved.branchId)),
    ],
  }
}
