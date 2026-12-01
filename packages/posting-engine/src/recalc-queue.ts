/**
 * Hàng đợi tính lại giá vốn (12 §5.2): mỗi (hàng × chi nhánh) tối đa 1 yêu cầu chưa nhận; yêu cầu mới gộp vào, giữ from_time
 * nhỏ nhất. Worker: `CostRecalcWorker` (recalc.ts, S18).
 */
import { enqueueTarget } from './recalc'
import type { Tx } from './types'

export async function enqueueCostRecalc(
  tx: Tx,
  r: { productId: string; branchId: string; fromTime: Date; reason: string },
): Promise<void> {
  await enqueueTarget(tx, r, r.reason)
}
