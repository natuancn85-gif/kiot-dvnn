/**
 * Ảnh chụp số dư đã khóa + hàm tiện ích cho handler dựng dòng sổ kho bằng applyStockStep.
 */
import type { DocSource, StockStepKind } from '@kiot/contracts'
import {
  D,
  type DecimalInput,
  type Money,
  type Qty,
  type StockState,
  applyStockStep,
  businessDate,
  money,
  qty,
  toD,
  value4,
} from '@kiot/domain-core'
import type { PartnerSnap, PlanStockLine, Snapshot, StockBalanceSnap, Violation, LedgerPlan } from './types'

const k2 = (a: string, b: string) => `${a}|${b}`

export class LockedSnapshot implements Snapshot {
  readonly businessDate: string
  readonly stocks = new Map<string, StockBalanceSnap>()
  readonly costs = new Map<string, StockState>()
  readonly lots = new Map<string, Qty>()
  readonly partners = new Map<string, PartnerSnap>()
  readonly funds = new Map<string, Money>()
  /** Engine gán sau khi khóa (providers.stockPolicy). */
  allowNegativeStock = false

  constructor(public readonly txnTime: Date) {
    this.businessDate = businessDate(txnTime)
  }

  stock(warehouseId: string, productId: string): StockBalanceSnap {
    const s = this.stocks.get(k2(warehouseId, productId))
    if (!s)
      throw new Error(
        `Snapshot: chưa khóa tồn kho ${warehouseId}/${productId} — thiếu trong lockKeys().stock`,
      )
    return s
  }
  cost(branchId: string, productId: string): StockState {
    const s = this.costs.get(k2(branchId, productId))
    if (!s)
      throw new Error(`Snapshot: chưa khóa giá vốn ${branchId}/${productId} — thiếu trong lockKeys().stock`)
    return s
  }
  lot(warehouseId: string, productId: string, lotId: string | null): Qty {
    const key = `${warehouseId}|${productId}|${lotId ?? ''}`
    if (!this.lots.has(`${warehouseId}|${productId}|*`))
      throw new Error(`Snapshot: chưa khóa lô ${warehouseId}/${productId} — thiếu trong lockKeys().lots`)
    return this.lots.get(key) ?? qty(0)
  }
  partner(type: 'CUSTOMER' | 'SUPPLIER', id: string): PartnerSnap {
    const p = this.partners.get(k2(type, id))
    if (!p) throw new Error(`Snapshot: chưa khóa đối tác ${type}/${id} — thiếu trong lockKeys().partners`)
    return p
  }
  fundBalance(fundId: string, branchId: string): Money {
    const f = this.funds.get(k2(fundId, branchId))
    if (!f) throw new Error(`Snapshot: quỹ ${fundId}/${branchId} không nằm trong lockKeys().cashLimitFunds`)
    return f
  }
}

export interface StockLineInput {
  warehouseId: string
  productId: string
  kind: StockStepKind
  /** SL theo đơn vị cơ bản, > 0. Dấu do kind quyết định. */
  qty: DecimalInput
  /** v của IN_PRICED (giá trị nhập) và SUPPLIER_RETURN (giá trị trả NCC). */
  value?: DecimalInput
  docLineId: string | null
  lotId?: string | null
  serialIds?: string[]
  reversesMovementId?: string
  partner?: PlanStockLine['partner']
}

const isOutKind = (k: StockStepKind) => k === 'OUT' || k === 'SUPPLIER_RETURN'

/**
 * Dựng dòng sổ kho bằng applyStockStep trên trạng thái đã khóa (không sửa snapshot).
 * Nhiều dòng cùng (hàng × chi nhánh) được áp nối tiếp theo thứ tự.
 */
export function buildStockLines(snap: Snapshot, inputs: readonly StockLineInput[]): PlanStockLine[] {
  const running = new Map<string, StockState>()
  return inputs.map((i) => {
    const { branchId } = snap.stock(i.warehouseId, i.productId)
    const key = k2(branchId, i.productId)
    const state = running.get(key) ?? snap.cost(branchId, i.productId)
    const q = toD(i.qty).abs()
    const r = applyStockStep(state, { kind: i.kind, qty: q, value: i.value })
    running.set(key, r.next)
    const line: PlanStockLine = {
      warehouseId: i.warehouseId,
      productId: i.productId,
      qtyChange: qty(isOutKind(i.kind) ? q.neg() : q),
      kind: i.kind,
      unitCost: r.unitCost,
      valueChange: r.valueChange,
      costAdjustment: r.costAdjustment,
      docLineId: i.docLineId,
    }
    if (i.value !== undefined) line.value = value4(i.value)
    if (i.lotId !== undefined) line.lotId = i.lotId
    if (i.serialIds) line.serialIds = i.serialIds
    if (i.reversesMovementId) line.reversesMovementId = i.reversesMovementId
    if (i.partner) line.partner = i.partner
    return line
  })
}

/**
 * Kiểm tồn đủ sau kế hoạch (QĐ-03: online cấm bán âm; hóa đơn offline luôn nhận;
 * thiết lập "Cho phép giao dịch khi hết tồn kho" bật → online cũng nhận — CR-032).
 * Chỉ báo lỗi ở (kho × hàng) mà kế hoạch làm giảm tồn.
 */
export function checkStockAvailable(plan: LedgerPlan, snap: Snapshot, source: DocSource): Violation[] {
  if (source === 'offline' || snap.allowNegativeStock) return []
  const delta = new Map<
    string,
    { wh: string; p: string; d: InstanceType<typeof D>; supplierReturn: boolean }
  >()
  for (const l of plan.stock) {
    const key = k2(l.warehouseId, l.productId)
    const cur = delta.get(key) ?? { wh: l.warehouseId, p: l.productId, d: new D(0), supplierReturn: false }
    cur.d = cur.d.plus(l.qtyChange)
    if (l.kind === 'SUPPLIER_RETURN' && !l.reversesMovementId) cur.supplierReturn = true
    delta.set(key, cur)
  }
  const out: Violation[] = []
  for (const { wh, p, d, supplierReturn } of delta.values()) {
    if (d.gte(0)) continue
    const s = snap.stock(wh, p)
    const after = s.onHand.plus(d)
    if (after.lt(0))
      out.push({
        code: supplierReturn ? 'SUPPLIER_RETURN_EXCEEDS_STOCK' : 'STOCK_INSUFFICIENT',
        message: `Tồn không đủ: còn ${s.onHand.toString()}, cần ${d.neg().toString()}`,
        details: { warehouseId: wh, productId: p, onHand: s.onHand.toString(), required: d.neg().toString() },
      })
  }
  return out
}

/** Nợ còn lại của khách / NCC sau kế hoạch (để handler kiểm hạn mức, khách lẻ…). */
export function partnerDebtAfter(
  plan: LedgerPlan,
  snap: Snapshot,
  type: 'CUSTOMER' | 'SUPPLIER',
  id: string,
): Money {
  const p = snap.partner(type, id)
  return money(
    plan.partner
      .filter((l) => l.type === type && l.partnerId === id)
      .reduce((a, l) => a.plus(l.amountChange), toD(p.debt)),
  )
}
