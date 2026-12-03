/** Gói 2 — khuyến mại: cùng 1 hàm cho máy bán và máy chủ (CR-020). */
import { describe, expect, it } from 'vitest'
import { type Promotion, activePromotions, applyPromotions } from '../src'

const P = (x: Partial<Promotion> & Pick<Promotion, 'id' | 'kind' | 'rules'>): Promotion => ({
  code: x.id.toUpperCase(),
  name: `KM ${x.id}`,
  status: 'ACTIVE',
  startAt: null,
  endAt: null,
  branchIds: null,
  customerGroupIds: null,
  ...x,
})
const line = (productId: string, qty: string, unitPrice: string, extra = {}) => ({
  productId,
  categoryId: 'c1',
  qty,
  unitPrice,
  ...extra,
})

describe('activePromotions', () => {
  it('lọc theo trạng thái, thời gian, chi nhánh, nhóm khách', () => {
    const now = new Date('2026-12-03T05:00:00Z')
    const all = [
      P({ id: 'a', kind: 'INVOICE_DISCOUNT', rules: {} }),
      P({ id: 'b', kind: 'INVOICE_DISCOUNT', rules: {}, status: 'INACTIVE' }),
      P({ id: 'c', kind: 'INVOICE_DISCOUNT', rules: {}, endAt: '2026-12-01T00:00:00Z' }),
      P({ id: 'd', kind: 'INVOICE_DISCOUNT', rules: {}, branchIds: ['b2'] }),
      P({ id: 'e', kind: 'INVOICE_DISCOUNT', rules: {}, customerGroupIds: ['vip'] }),
    ]
    expect(activePromotions(all, { now, branchId: 'b1', customerGroupIds: null }).map((p) => p.id)).toEqual([
      'a',
    ])
    expect(
      activePromotions(all, { now, branchId: 'b2', customerGroupIds: ['vip'] }).map((p) => p.id),
    ).toEqual(['a', 'd', 'e'])
  })
})

describe('applyPromotions', () => {
  it('giảm theo hàng: lấy mức giảm nhiều nhất; dòng đã giảm tay không áp; SL tối thiểu', () => {
    const promos = [
      P({ id: 'p1', kind: 'PRODUCT_DISCOUNT', rules: { items: [{ productId: 'x', discount: '1000' }] } }),
      P({
        id: 'p2',
        kind: 'PRODUCT_DISCOUNT',
        rules: { items: [{ categoryId: 'c1', discountRatio: '10' }] },
      }),
      P({
        id: 'p3',
        kind: 'PRODUCT_DISCOUNT',
        rules: { items: [{ productId: 'y', minQty: '3', salePrice: '8000' }] },
      }),
    ]
    const r = applyPromotions(
      [
        line('x', '2', '15000'), // 2.000 (p1) < 3.000 (p2 10%) → p2
        line('y', '2', '10000'), // chưa đủ 3 → p2 10% = 2.000
        line('y', '3', '10000'), // đồng giá 8.000 → 6.000 > 3.000
        line('x', '1', '15000', { lineDiscount: '500' }), // giảm tay → bỏ qua
      ],
      promos,
      { manualDocDiscount: false },
    )
    expect(r.lines.map((x) => x && [x.promotionId, x.discount.toString()])).toEqual([
      ['p2', '3000'],
      ['p2', '2000'],
      ['p3', '6000'],
      null,
    ])
  })
  it('mua 2 tặng 1 (cộng các dòng, làm tròn xuống); hóa đơn đạt mốc → giảm + tặng', () => {
    const promos = [
      P({
        id: 'bg',
        kind: 'BUY_GET',
        rules: { buyGet: [{ buyProductId: 'x', buyQty: '2', giftProductId: 'g', giftQty: '1' }] },
      }),
      P({
        id: 'hd',
        kind: 'INVOICE_DISCOUNT',
        rules: {
          tiers: [
            { minTotal: '100000', discount: '5000' },
            { minTotal: '200000', discountRatio: '5' },
          ],
        },
      }),
      P({ id: 'hd2', kind: 'INVOICE_DISCOUNT', rules: { tiers: [{ minTotal: '50000', discount: '4000' }] } }),
      P({
        id: 'tg',
        kind: 'INVOICE_GIFT',
        rules: { tiers: [{ minTotal: '150000', gifts: [{ productId: 't', qty: '2' }] }] },
      }),
    ]
    const r = applyPromotions([line('x', '3', '40000'), line('x', '2', '40000')], promos, {
      manualDocDiscount: false,
    })
    // 5 × x → 2 lần đủ 2 → tặng 2 g; tổng 200.000 → mốc 5% = 10.000 (> 4.000); đạt mốc tặng 2 t.
    expect(r.gifts).toEqual([
      { productId: 'g', qty: '2', promotionId: 'bg' },
      { productId: 't', qty: '2', promotionId: 'tg' },
    ])
    expect(r.docDiscount).toEqual({ promotionId: 'hd', amount: expect.anything() })
    expect(r.docDiscount!.amount.toString()).toBe('10000')
    expect(r.applied.map((x) => x.id).sort()).toEqual(['bg', 'hd', 'tg'])
    // Hóa đơn đã giảm tay → không giảm hóa đơn theo khuyến mại.
    expect(
      applyPromotions([line('x', '5', '40000')], promos, { manualDocDiscount: true }).docDiscount,
    ).toBeNull()
  })
})
