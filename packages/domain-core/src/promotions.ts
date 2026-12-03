/**
 * Khuyến mại (Gói 2 — CR-020, học theo nghiệp vụ KiotViet): hàm thuần, máy bán và máy chủ gọi CÙNG hàm → cùng số tiền.
 * Khuyến mại không thêm phép tính tiền mới: nó chỉ đổi thành **giảm giá dòng**, **giảm giá hóa đơn** và **dòng tặng**
 * (giảm 100%), rồi `computeInvoice` tính như hóa đơn thường.
 *
 * Quy tắc chọn (đơn giản, dễ đoán cho thu ngân):
 * - Dòng đã giảm giá tay → không áp khuyến mại hàng (giảm tay thắng).
 * - Mỗi dòng lấy 1 khuyến mại hàng giảm nhiều nhất (theo hàng hoặc theo nhóm hàng; điều kiện SL tối thiểu của dòng).
 * - Mua X tặng Y: mỗi đủ `buyQty` của hàng mua (cộng mọi dòng) → tặng `giftQty`; dòng tặng giảm 100%.
 * - Hóa đơn: tổng tiền hàng sau giảm dòng (không tính dòng tặng) đạt mốc → mỗi chương trình lấy mốc cao nhất đạt được.
 *   Giảm giá hóa đơn: lấy chương trình giảm nhiều nhất, chỉ khi hóa đơn chưa giảm tay. Tặng hàng theo hóa đơn: mọi chương trình đạt.
 */
import { type DecimalInput, type Money, D, money, min, roundMoney, toD } from './decimal'
import { lineAmountOf } from './amounts'

export type PromotionKind = 'INVOICE_DISCOUNT' | 'INVOICE_GIFT' | 'PRODUCT_DISCOUNT' | 'BUY_GET'

export interface PromotionRules {
  /** INVOICE_DISCOUNT: giảm theo mốc tổng tiền hàng (đ hoặc %). INVOICE_GIFT: tặng hàng theo mốc. */
  tiers?: {
    minTotal: string
    discount?: string | null
    discountRatio?: string | null
    gifts?: PromotionGift[]
  }[]
  /** PRODUCT_DISCOUNT: theo hàng hoặc nhóm hàng; giảm đ / 1 đơn vị, % hoặc đồng giá. */
  items?: {
    productId?: string | null
    categoryId?: string | null
    minQty?: string | null
    discount?: string | null
    discountRatio?: string | null
    salePrice?: string | null
  }[]
  /** BUY_GET: mua đủ buyQty hàng X → tặng giftQty hàng Y. */
  buyGet?: { buyProductId: string; buyQty: string; giftProductId: string; giftQty: string }[]
}
export interface PromotionGift {
  productId: string
  qty: string
}

export interface Promotion {
  id: string
  code: string
  name: string
  kind: PromotionKind
  status: 'ACTIVE' | 'INACTIVE'
  /** ISO; null = không giới hạn. */
  startAt: string | null
  endAt: string | null
  /** null / rỗng = mọi chi nhánh / mọi khách (kể cả khách lẻ). */
  branchIds: string[] | null
  customerGroupIds: string[] | null
  rules: PromotionRules
}

/** Chương trình áp được lúc này ở chi nhánh, cho khách (nhóm khách) này. */
export function activePromotions(
  all: readonly Promotion[],
  x: { now: Date; branchId: string; customerGroupIds: readonly string[] | null },
): Promotion[] {
  const t = x.now.getTime()
  return all.filter(
    (p) =>
      p.status === 'ACTIVE' &&
      (!p.startAt || new Date(p.startAt).getTime() <= t) &&
      (!p.endAt || new Date(p.endAt).getTime() >= t) &&
      (!p.branchIds?.length || p.branchIds.includes(x.branchId)) &&
      (!p.customerGroupIds?.length ||
        (x.customerGroupIds ?? []).some((g) => p.customerGroupIds!.includes(g))),
  )
}

export interface PromoLineInput {
  productId: string
  categoryId: string
  qty: DecimalInput
  unitPrice: DecimalInput
  /** Giảm tay của dòng (đ ưu tiên, rồi %). */
  lineDiscount?: DecimalInput | null
  lineDiscountRatio?: DecimalInput | null
}

export interface PromoResult {
  /** Theo thứ tự dòng vào: giảm giá khuyến mại (đ, cả dòng) — null = không áp. */
  lines: ({ promotionId: string; discount: Money } | null)[]
  /** Dòng tặng (thêm cuối hóa đơn, giảm 100%). */
  gifts: { productId: string; qty: string; promotionId: string }[]
  /** Giảm giá hóa đơn (đ). */
  docDiscount: { promotionId: string; amount: Money } | null
  /** Chương trình đã áp (hiện cho thu ngân / in hóa đơn). */
  applied: { id: string; code: string; name: string }[]
}

const has = (v: DecimalInput | null | undefined): v is DecimalInput =>
  v !== null && v !== undefined && v !== ''

function manualDiscount(l: PromoLineInput, amount: Money): Money {
  if (has(l.lineDiscount)) return min(money(l.lineDiscount), amount) as Money
  if (has(l.lineDiscountRatio)) return roundMoney(amount.times(toD(l.lineDiscountRatio)).div(100))
  return money(0)
}

export function applyPromotions(
  lines: readonly PromoLineInput[],
  promos: readonly Promotion[],
  opt: { manualDocDiscount: boolean },
): PromoResult {
  const applied = new Map<string, Promotion>()
  const amounts = lines.map((l) => lineAmountOf(l.qty, l.unitPrice))
  // 1. Khuyến mại hàng.
  const out: PromoResult['lines'] = lines.map((l, i) => {
    const amount = amounts[i]!
    if (manualDiscount(l, amount).gt(0) || !amount.gt(0)) return null
    const q = toD(l.qty)
    let best: { promotionId: string; discount: Money } | null = null
    for (const p of promos) {
      if (p.kind !== 'PRODUCT_DISCOUNT') continue
      for (const it of p.rules.items ?? []) {
        const match = it.productId
          ? it.productId === l.productId
          : !!it.categoryId && it.categoryId === l.categoryId
        if (!match || (has(it.minQty) && q.lt(toD(it.minQty)))) continue
        const d = has(it.discount)
          ? roundMoney(toD(it.discount).times(q))
          : has(it.discountRatio)
            ? roundMoney(amount.times(toD(it.discountRatio)).div(100))
            : has(it.salePrice)
              ? money(D.max(0, amount.minus(lineAmountOf(q, it.salePrice))))
              : money(0)
        const disc = min(d, amount) as Money
        if (disc.gt(0) && (!best || disc.gt(best.discount))) best = { promotionId: p.id, discount: disc }
      }
    }
    if (best)
      applied.set(
        best.promotionId,
        promos.find((p) => p.id === best!.promotionId)!,
      )
    return best
  })
  // 2. Mua X tặng Y.
  const gifts: PromoResult['gifts'] = []
  const qtyOf = (productId: string) =>
    lines.reduce((t, l) => (l.productId === productId ? t.plus(toD(l.qty)) : t), new D(0))
  for (const p of promos) {
    if (p.kind !== 'BUY_GET') continue
    for (const r of p.rules.buyGet ?? []) {
      if (!toD(r.buyQty).gt(0)) continue
      const n = qtyOf(r.buyProductId).div(toD(r.buyQty)).floor()
      if (n.gt(0)) {
        gifts.push({ productId: r.giftProductId, qty: n.times(toD(r.giftQty)).toString(), promotionId: p.id })
        applied.set(p.id, p)
      }
    }
  }
  // 3. Theo hóa đơn: tổng tiền hàng sau giảm dòng (tay + khuyến mại).
  const subtotal = lines.reduce(
    (t, l, i) => t.plus(amounts[i]!.minus(out[i]?.discount ?? manualDiscount(l, amounts[i]!))),
    new D(0),
  )
  const reached = (p: Promotion) =>
    [...(p.rules.tiers ?? [])]
      .filter((t) => subtotal.gte(toD(t.minTotal)))
      .sort((a, b) => toD(b.minTotal).cmp(toD(a.minTotal)))[0]
  let docDiscount: PromoResult['docDiscount'] = null
  for (const p of promos) {
    const t = reached(p)
    if (!t) continue
    if (p.kind === 'INVOICE_GIFT') {
      for (const g of t.gifts ?? [])
        gifts.push({ productId: g.productId, qty: toD(g.qty).toString(), promotionId: p.id })
      if (t.gifts?.length) applied.set(p.id, p)
    } else if (p.kind === 'INVOICE_DISCOUNT' && !opt.manualDocDiscount) {
      const amt = min(
        has(t.discount)
          ? money(t.discount)
          : has(t.discountRatio)
            ? roundMoney(subtotal.times(toD(t.discountRatio)).div(100))
            : money(0),
        money(subtotal),
      ) as Money
      if (amt.gt(0) && (!docDiscount || amt.gt(docDiscount.amount)))
        docDiscount = { promotionId: p.id, amount: amt }
    }
  }
  if (docDiscount)
    applied.set(
      docDiscount.promotionId,
      promos.find((p) => p.id === docDiscount!.promotionId)!,
    )
  return {
    lines: out,
    gifts,
    docDiscount,
    applied: [...applied.values()].map((p) => ({ id: p.id, code: p.code, name: p.name })),
  }
}
