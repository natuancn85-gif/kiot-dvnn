/**
 * Giá trị tồn kho & giá vốn bình quân — MỘT hàm duy nhất `applyStockStep` (tài liệu 12 §1.4).
 * Dùng chung cho: bộ ghi sổ (ghi mới), bộ tính lại giá vốn (chạy lại), chạy thử, kiểm thử bất biến số 9.
 * Hàm KHÔNG BAO GIỜ ném lỗi: chặn nghiệp vụ (không bán âm, không trả vượt tồn) nằm ở checkConstraints.
 */
import type { StockStepKind } from '@kiot/contracts'
import {
  D,
  type Decimal,
  type DecimalInput,
  type Qty,
  type UnitCost,
  type Value4,
  qty as toQty,
  toD,
  unitCost,
  value4,
} from './decimal'

/** Trạng thái giá vốn của (hàng × chi nhánh). */
export interface StockState {
  qty: Qty
  value: Value4
  /** Giá vốn gần nhất; khi qty > 0 = value ÷ qty. */
  lastCost: UnitCost
}

export interface StockStep {
  kind: StockStepKind
  /** SL theo đơn vị cơ bản, luôn > 0 (dấu do `kind` quyết định). */
  qty: DecimalInput
  /** v — giá trị đầu vào cho IN_PRICED (giá trị nhập) và SUPPLIER_RETURN (giá trị trả NCC). */
  value?: DecimalInput
}

export interface StockStepResult {
  next: StockState
  unitCost: UnitCost
  valueChange: Value4
  costAdjustment: Value4
}

export const emptyStockState = (): StockState => ({ qty: toQty(0), value: value4(0), lastCost: unitCost(0) })

function safe(x: DecimalInput | undefined): Decimal {
  try {
    if (x === undefined) return new D(0)
    const d = toD(x)
    return d.isFinite() ? d : new D(0)
  } catch {
    return new D(0)
  }
}

const avgOf = (s: StockState): Decimal => (s.qty.gt(0) ? s.value.div(s.qty) : s.lastCost)

function finish(
  s: StockState,
  q: Decimal,
  sign: 1 | -1,
  uc: Decimal,
  vc: Decimal,
  adj: Decimal,
  keepLast: Decimal,
): StockStepResult {
  const nextQty = toQty(s.qty.plus(q.times(sign)))
  let valueChange = value4(vc)
  let nextValue = value4(s.value.plus(valueChange))
  // SL = 0 ⇒ giá trị = 0 (không còn "giá trị ma" do làm tròn).
  if (nextQty.isZero() && !nextValue.isZero()) {
    valueChange = value4(s.value.neg())
    nextValue = value4(0)
  }
  const lastCost = nextQty.gt(0) ? unitCost(nextValue.div(nextQty)) : unitCost(keepLast)
  return {
    next: { qty: nextQty, value: nextValue, lastCost },
    unitCost: unitCost(uc),
    valueChange,
    costAdjustment: value4(adj),
  }
}

/** Áp 1 dòng sổ kho lên trạng thái (hàng × chi nhánh). Xem bảng quy tắc ở 12 §1.4. */
export function applyStockStep(state: StockState, step: StockStep): StockStepResult {
  const s: StockState = {
    qty: toQty(safe(state.qty)),
    value: value4(safe(state.value)),
    lastCost: unitCost(safe(state.lastCost)),
  }
  const q = safe(step.qty).abs()
  if (q.isZero()) return { next: s, unitCost: s.lastCost, valueChange: value4(0), costAdjustment: value4(0) }
  const v = safe(step.value)
  const Q = s.qty
  const last = s.lastCost

  switch (step.kind) {
    case 'OUT': {
      if (Q.gt(q)) {
        const avg = unitCost(avgOf(s))
        return finish(s, q, -1, avg, q.times(avg).neg(), new D(0), avg)
      }
      if (Q.eq(q)) {
        const uc = s.value.div(q)
        return finish(s, q, -1, uc, s.value.neg(), new D(0), Q.gt(0) ? uc : last)
      }
      // Q < q (kể cả Q ≤ 0): xuống âm, phần âm mang last_cost.
      return finish(s, q, -1, last, s.value.neg().minus(q.minus(Q).times(last)), new D(0), last)
    }
    case 'IN_PRICED': {
      const c = v.div(q)
      if (Q.gt(0)) return finish(s, q, 1, c, v, new D(0), c)
      // Q ≤ 0: giá vốn mới = c; phần chênh khi nhập bù hàng đang âm vào cost_adjustment.
      return finish(s, q, 1, c, Q.plus(q).times(c).minus(s.value), s.value.minus(Q.times(c)), c)
    }
    case 'IN_AT_CURRENT': {
      const c = Q.gt(0) ? unitCost(avgOf(s)) : last
      return finish(s, q, 1, c, q.times(c), new D(0), c)
    }
    case 'SUPPLIER_RETURN': {
      const uc = v.div(q)
      let vc: Decimal
      if (Q.gt(q)) vc = (v.lte(s.value) ? v : s.value).neg()
      else if (Q.eq(q)) vc = s.value.neg()
      else vc = s.value.neg().minus(q.minus(Q).times(last))
      const vcR = value4(vc)
      // Ở cả 3 trường hợp: cost_adjustment = −value_change − v.
      return finish(s, q, -1, uc, vcR, vcR.neg().minus(v), last)
    }
    default:
      return { next: s, unitCost: last, valueChange: value4(0), costAdjustment: value4(0) }
  }
}

/**
 * Bút toán đảo khi hủy / sửa (12 §1.4): đảo dòng xuất → IN_PRICED với v = |value_change gốc|;
 * đảo dòng nhập → SUPPLIER_RETURN với v = value_change gốc.
 */
export function reversalStep(original: {
  kind: StockStepKind
  qty: DecimalInput
  valueChange: DecimalInput
}): StockStep & { value: Value4 } {
  const q = toQty(safe(original.qty).abs())
  const vc = value4(safe(original.valueChange))
  const isOut = original.kind === 'OUT' || original.kind === 'SUPPLIER_RETURN'
  return isOut
    ? { kind: 'IN_PRICED', qty: q, value: value4(vc.abs()) }
    : { kind: 'SUPPLIER_RETURN', qty: q, value: vc }
}

/** Chạy lại cả chuỗi bước từ 1 trạng thái (bộ tính lại giá vốn, bất biến số 9). */
export function replaySteps(start: StockState, steps: readonly StockStep[]): StockStepResult[] {
  const out: StockStepResult[] = []
  let s = start
  for (const st of steps) {
    const r = applyStockStep(s, st)
    out.push(r)
    s = r.next
  }
  return out
}
