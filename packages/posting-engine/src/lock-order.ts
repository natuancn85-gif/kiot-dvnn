/**
 * Sắp thứ tự khóa (tài liệu 12 §3.1) — hàm thuần, test được không cần CSDL.
 * 1a. stock_balances theo (branch, warehouse, product) tăng dần — xong HẾT rồi mới
 * 1b. branch_costs theo (branch, product) tăng dần (không xen kẽ từng mặt hàng)
 * 2.  lot_balances theo (warehouse, product)
 * 4.  customer_stats / supplier_stats theo (type, id) — khách lẻ không có ở đây
 * 5.  khóa tư vấn quỹ theo (fund, branch)
 */
import type { FundKey, LockKeys, LotKey, PartnerKey, SerialKey, StockKey } from './types'

export interface OrderedLocks {
  stock: StockKey[]
  costs: { branchId: string; productId: string }[]
  lots: LotKey[]
  serials: SerialKey[]
  partners: PartnerKey[]
  funds: FundKey[]
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
function cmpBy<T>(...fs: ((x: T) => string)[]) {
  return (a: T, b: T): number => {
    for (const f of fs) {
      const c = cmp(f(a), f(b))
      if (c) return c
    }
    return 0
  }
}
function uniq<T>(xs: readonly T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>()
  for (const x of xs) if (!m.has(key(x))) m.set(key(x), x)
  return [...m.values()]
}

export function mergeLockKeys(...all: LockKeys[]): LockKeys {
  return {
    stock: all.flatMap((k) => k.stock),
    lots: all.flatMap((k) => k.lots ?? []),
    serials: all.flatMap((k) => k.serials ?? []),
    partners: all.flatMap((k) => k.partners ?? []),
    cashLimitFunds: all.flatMap((k) => k.cashLimitFunds ?? []),
  }
}

export function orderLocks(keys: LockKeys): OrderedLocks {
  const stock = uniq(keys.stock, (k) => `${k.warehouseId}|${k.productId}`).sort(
    cmpBy<StockKey>(
      (k) => k.branchId,
      (k) => k.warehouseId,
      (k) => k.productId,
    ),
  )
  const costs = uniq(
    stock.map((k) => ({ branchId: k.branchId, productId: k.productId })),
    (k) => `${k.branchId}|${k.productId}`,
  ).sort(
    cmpBy(
      (k) => k.branchId,
      (k) => k.productId,
    ),
  )
  const lots = uniq(keys.lots ?? [], (k) => `${k.warehouseId}|${k.productId}`).sort(
    cmpBy<LotKey>(
      (k) => k.warehouseId,
      (k) => k.productId,
    ),
  )
  const serials = [...(keys.serials ?? [])].sort(cmpBy<SerialKey>((k) => k.warehouseId))
  const partners = uniq(keys.partners ?? [], (k) => `${k.type}|${k.id}`).sort(
    cmpBy<PartnerKey>(
      (k) => k.type,
      (k) => k.id,
    ),
  )
  const funds = uniq(keys.cashLimitFunds ?? [], (k) => `${k.fundId}|${k.branchId}`).sort(
    cmpBy<FundKey>(
      (k) => k.fundId,
      (k) => k.branchId,
    ),
  )
  return { stock, costs, lots, serials, partners, funds }
}

/**
 * Danh sách bước khóa theo đúng thứ tự sẽ thực hiện — để test kiểm "không xen kẽ".
 * Mỗi phần tử: [nhóm, khóa].
 */
export function lockSequence(o: OrderedLocks): [string, string][] {
  return [
    ...o.stock.map((k): [string, string] => ['stock', `${k.branchId}|${k.warehouseId}|${k.productId}`]),
    ...o.costs.map((k): [string, string] => ['cost', `${k.branchId}|${k.productId}`]),
    ...o.lots.map((k): [string, string] => ['lot', `${k.warehouseId}|${k.productId}`]),
    ...o.serials.map((k): [string, string] => ['serial', k.warehouseId]),
    ...o.partners.map((k): [string, string] => ['partner', `${k.type}|${k.id}`]),
    ...o.funds.map((k): [string, string] => ['fund', `${k.fundId}|${k.branchId}`]),
  ]
}
