/**
 * Hàng đợi tính lại giá vốn (12 §5.2) — S04 chỉ có hàm XẾP YÊU CẦU; worker làm ở S18.
 * Mỗi (hàng × chi nhánh) tối đa 1 yêu cầu chưa nhận; yêu cầu mới gộp vào, giữ from_time nhỏ nhất.
 */
import { randomUUID } from 'node:crypto'
import type { Tx } from './types'

export async function enqueueCostRecalc(
  tx: Tx,
  r: { productId: string; branchId: string; fromTime: Date; reason: string },
): Promise<void> {
  await tx.query(
    `INSERT INTO cost_recalc_queue(id, product_id, branch_id, from_time, reason) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (product_id, branch_id) WHERE claimed_at IS NULL
     DO UPDATE SET from_time = LEAST(cost_recalc_queue.from_time, EXCLUDED.from_time),
                   reason = CASE WHEN EXCLUDED.from_time < cost_recalc_queue.from_time THEN EXCLUDED.reason
                                 ELSE cost_recalc_queue.reason END`,
    [randomUUID(), r.productId, r.branchId, r.fromTime, r.reason],
  )
}
