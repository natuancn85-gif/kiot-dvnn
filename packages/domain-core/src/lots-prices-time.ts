/** Phân bổ lô (QĐ-10, 12 §6.4) · chọn bảng giá (QĐ-07) · ngày kinh doanh. */
import { D, type DecimalInput, type Qty, qty as toQty, toD } from './decimal'

// ---------------------------------------------------------------------------- Lô
export interface LotBalance {
  /** null = "Chưa có lô". */
  lotId: string | null
  expiryDate?: string | null
  onHand: DecimalInput
}

/**
 * Trừ SL không chọn lô: "Chưa có lô" trước, rồi lô hạn gần nhất (FEFO; lô không có HSD xếp cuối).
 * Thiếu → phần thiếu vào "Chưa có lô" (lotId null, được âm).
 */
export function allocateLots(
  balances: readonly LotBalance[],
  quantity: DecimalInput,
): { lotId: string | null; qty: Qty }[] {
  let rest = toD(quantity)
  const ordered = [...balances].sort((a, b) => {
    if (a.lotId === null) return -1
    if (b.lotId === null) return 1
    const ea = a.expiryDate ?? '9999-12-31'
    const eb = b.expiryDate ?? '9999-12-31'
    return ea < eb ? -1 : ea > eb ? 1 : a.lotId < b.lotId ? -1 : a.lotId > b.lotId ? 1 : 0
  })
  const out = new Map<string | null, InstanceType<typeof D>>()
  for (const b of ordered) {
    if (rest.lte(0)) break
    const avail = toD(b.onHand)
    if (avail.lte(0)) continue
    const take = avail.lt(rest) ? avail : rest
    out.set(b.lotId, (out.get(b.lotId) ?? new D(0)).plus(take))
    rest = rest.minus(take)
  }
  if (rest.gt(0)) out.set(null, (out.get(null) ?? new D(0)).plus(rest))
  const res = [...out.entries()].map(([lotId, q]) => ({ lotId, qty: toQty(q) }))
  // "Chưa có lô" luôn đứng đầu kết quả
  return res.sort((a, b) => (a.lotId === null ? -1 : b.lotId === null ? 1 : 0))
}

// ---------------------------------------------------------------------- Bảng giá
/** Bảng giá chung = products.base_price (không có dòng trong price_books). */
export const GENERAL_PRICE_BOOK = 'GENERAL'

export interface PriceBookMeta {
  id: string
  status: 'ACTIVE' | 'INACTIVE'
  startAt?: Date | string | null
  endAt?: Date | string | null
  scopes: { type: 'BRANCH' | 'CUSTOMER_GROUP' | 'USER'; id: string }[]
}
export interface PriceBookContext {
  manualId?: string | null
  lastUsedId?: string | null
  branchId: string
  userId: string
  customerGroupIds: readonly string[]
  at: Date
}

const t = (x: Date | string | null | undefined) => (x == null ? null : new Date(x).getTime())

/** Bảng giá áp dụng được cho ngữ cảnh: đang hoạt động, trong hiệu lực, khớp mọi loại phạm vi có khai. */
export function isPriceBookApplicable(b: PriceBookMeta, ctx: PriceBookContext): boolean {
  if (b.status !== 'ACTIVE') return false
  const now = ctx.at.getTime()
  const s = t(b.startAt)
  const e = t(b.endAt)
  if (s !== null && now < s) return false
  if (e !== null && now > e) return false
  const byType = (type: PriceBookMeta['scopes'][number]['type']) =>
    b.scopes.filter((x) => x.type === type).map((x) => x.id)
  const br = byType('BRANCH')
  const us = byType('USER')
  const cg = byType('CUSTOMER_GROUP')
  if (br.length && !br.includes(ctx.branchId)) return false
  if (us.length && !us.includes(ctx.userId)) return false
  if (cg.length && !cg.some((g) => ctx.customerGroupIds.includes(g))) return false
  return true
}

function best(cands: PriceBookMeta[]): PriceBookMeta | undefined {
  // phạm vi hẹp hơn (nhiều loại phạm vi hơn) trước, rồi ngày bắt đầu hiệu lực mới nhất, rồi id
  return [...cands].sort((a, b) => {
    const na = new Set(a.scopes.map((x) => x.type)).size
    const nb = new Set(b.scopes.map((x) => x.type)).size
    if (na !== nb) return nb - na
    const sa = t(a.startAt) ?? 0
    const sb = t(b.startAt) ?? 0
    if (sa !== sb) return sb - sa
    return a.id < b.id ? -1 : 1
  })[0]
}

/**
 * Chọn bảng giá cho hóa đơn (QĐ-07): chọn tay → bảng vừa dùng → bảng theo nhóm khách → bảng theo chi nhánh / người bán
 * → Bảng giá chung. Bảng không áp dụng được thì bỏ qua (tự lùi).
 */
export function pickPriceBook(ctx: PriceBookContext, books: readonly PriceBookMeta[]): string {
  const ok = books.filter((b) => isPriceBookApplicable(b, ctx))
  const find = (id?: string | null) => (id ? ok.find((b) => b.id === id) : undefined)
  if (ctx.manualId === GENERAL_PRICE_BOOK) return GENERAL_PRICE_BOOK
  const manual = find(ctx.manualId)
  if (manual) return manual.id
  if (ctx.lastUsedId === GENERAL_PRICE_BOOK) return GENERAL_PRICE_BOOK
  const last = find(ctx.lastUsedId)
  if (last) return last.id
  const group = best(ok.filter((b) => b.scopes.some((s) => s.type === 'CUSTOMER_GROUP')))
  if (group) return group.id
  const branchOrUser = best(ok.filter((b) => b.scopes.some((s) => s.type === 'BRANCH' || s.type === 'USER')))
  if (branchOrUser) return branchOrUser.id
  return GENERAL_PRICE_BOOK
}

// ------------------------------------------------------------------ Thời gian
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Ngày kinh doanh 'YYYY-MM-DD' theo giờ Asia/Ho_Chi_Minh (hợp đồng mục 3.1). */
export function businessDate(ts: Date | string): string {
  return fmt.format(new Date(ts))
}
