/**
 * Nguồn giá do module khác cung cấp (đảo phụ thuộc: catalog không import purchasing — CR-006).
 * Nhập hàng (S09) cài `lastPurchase`: giá nhập cuối 1 ĐƠN VỊ CƠ BẢN theo hàng × chi nhánh.
 */
import type { Decimal } from '@kiot/domain-core'
import type { Queryable } from '@kiot/posting-engine'

export type LastPurchaseSource = (
  db: Queryable,
  branchId: string,
  baseProductIds: readonly string[],
) => Promise<Map<string, Decimal>>

let lastPurchase: LastPurchaseSource | null = null

export const PriceSources = {
  setLastPurchase(fn: LastPurchaseSource): void {
    lastPurchase = fn
  },
  lastPurchase(): LastPurchaseSource | null {
    return lastPurchase
  },
}
