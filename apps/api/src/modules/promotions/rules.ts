/** Kiểm cấu trúc quy tắc khuyến mại (jsonb) theo loại — lỗi trả câu tiếng Việt. */
import { DomainError } from '@kiot/contracts'
import type { PromotionKind, PromotionRules } from '@kiot/domain-core'
import { toD } from '@kiot/domain-core'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DEC = /^\d{1,14}(\.\d{1,4})?$/
const bad = (m: string): never => {
  throw new DomainError('VALIDATION_FAILED', m)
}
const dec = (v: unknown, what: string, opt = false): string | null => {
  if (v === undefined || v === null || v === '') return opt ? null : bad(`Thiếu ${what}`)
  const s = String(v)
  if (!DEC.test(s)) bad(`${what} không hợp lệ`)
  return toD(s).toString()
}
const id = (v: unknown, what: string): string =>
  typeof v === 'string' && UUID.test(v) ? v : bad(`${what} không hợp lệ`)
const arr = (v: unknown, what: string): unknown[] => {
  if (!Array.isArray(v) || !v.length) bad(`Cần ít nhất 1 ${what}`)
  if ((v as unknown[]).length > 200) bad(`Tối đa 200 ${what}`)
  return v as unknown[]
}
const ratio = (v: string | null, what: string) => {
  if (v !== null && toD(v).gt(100)) bad(`${what} không quá 100%`)
  return v
}

/** Trả quy tắc đã chuẩn hóa + danh sách hàng / nhóm nhắc tới (để kiểm tồn tại). */
export function normalizeRules(kind: PromotionKind, raw: unknown) {
  const r = (raw ?? {}) as Record<string, unknown>
  const productIds = new Set<string>()
  const categoryIds = new Set<string>()
  const out: PromotionRules = {}
  if (kind === 'INVOICE_DISCOUNT' || kind === 'INVOICE_GIFT') {
    out.tiers = arr(r.tiers, 'mốc tổng tiền').map((x) => {
      const t = x as Record<string, unknown>
      const minTotal = dec(t.minTotal, 'Mốc tổng tiền')!
      if (kind === 'INVOICE_DISCOUNT') {
        const discount = dec(t.discount, 'Số tiền giảm', true)
        const discountRatio = ratio(dec(t.discountRatio, '% giảm', true), '% giảm')
        if ((discount === null) === (discountRatio === null)) bad('Mỗi mốc chọn giảm theo tiền HOẶC theo %')
        return { minTotal, discount, discountRatio }
      }
      const gifts = arr(t.gifts, 'hàng tặng').map((g) => {
        const gg = g as Record<string, unknown>
        const productId = id(gg.productId, 'Hàng tặng')
        productIds.add(productId)
        const qty = dec(gg.qty, 'SL tặng')!
        if (!toD(qty).gt(0)) bad('SL tặng phải > 0')
        return { productId, qty }
      })
      return { minTotal, gifts }
    })
  } else if (kind === 'PRODUCT_DISCOUNT') {
    out.items = arr(r.items, 'hàng / nhóm hàng').map((x) => {
      const it = x as Record<string, unknown>
      const productId = it.productId ? id(it.productId, 'Hàng') : null
      const categoryId = !productId && it.categoryId ? id(it.categoryId, 'Nhóm hàng') : null
      if (!productId && !categoryId) bad('Mỗi dòng chọn hàng hoặc nhóm hàng')
      if (productId) productIds.add(productId)
      if (categoryId) categoryIds.add(categoryId)
      const discount = dec(it.discount, 'Giảm (đ)', true)
      const discountRatio = ratio(dec(it.discountRatio, '% giảm', true), '% giảm')
      const salePrice = dec(it.salePrice, 'Giá bán', true)
      if ([discount, discountRatio, salePrice].filter((v) => v !== null).length !== 1)
        bad('Mỗi dòng chọn 1 cách: giảm tiền, giảm % hoặc giá bán')
      return {
        productId,
        categoryId,
        minQty: dec(it.minQty, 'SL tối thiểu', true),
        discount,
        discountRatio,
        salePrice,
      }
    })
  } else {
    out.buyGet = arr(r.buyGet, 'dòng mua - tặng').map((x) => {
      const b = x as Record<string, unknown>
      const buyProductId = id(b.buyProductId, 'Hàng mua')
      const giftProductId = id(b.giftProductId, 'Hàng tặng')
      productIds.add(buyProductId)
      productIds.add(giftProductId)
      const buyQty = dec(b.buyQty, 'SL mua')!
      const giftQty = dec(b.giftQty, 'SL tặng')!
      if (!toD(buyQty).gt(0) || !toD(giftQty).gt(0)) bad('SL mua / tặng phải > 0')
      return { buyProductId, buyQty, giftProductId, giftQty }
    })
  }
  return { rules: out, productIds: [...productIds], categoryIds: [...categoryIds] }
}
