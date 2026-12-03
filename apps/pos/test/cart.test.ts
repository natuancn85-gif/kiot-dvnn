/**
 * Giỏ hàng trên máy bán ra CÙNG số với máy chủ (S12 — test bắt buộc): các ca giống hệt test máy chủ S11
 * (`apps/api/test/sales.int.test.ts`): 3 chế độ thuế, hàng cân + giảm %, làm tròn tiền mặt, bảng giá, giới hạn giảm giá.
 */
import { describe, expect, it } from 'vitest'
import { GENERAL_PRICE_BOOK } from '@kiot/domain-core'
import { invoiceBody, lineDiscountOf, priceCart, suggestCash } from '../src/cart'
import { Catalog, fold } from '../src/catalog'
import type { DraftInvoice } from '../src/db'

const B1 = '00000000-0000-4000-8000-0000000000b1'
const WH = '00000000-0000-4000-8000-00000000000a'
const prod = (
  id: string,
  code: string,
  name: string,
  price: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  code,
  name,
  full_name: name,
  type: 'GOODS',
  category_id: 'c1',
  unit_name: 'Cái',
  conversion_value: '1.0000',
  master_unit_id: null,
  master_product_id: null,
  base_price: price,
  vat_rate_sale: null,
  barcode: null,
  allows_sale: true,
  status: 'ACTIVE',
  deleted_at: null,
  ...extra,
})
const P = {
  soda: '00000000-0000-4000-8000-000000000001',
  pork: '00000000-0000-4000-8000-000000000002',
  candy: '00000000-0000-4000-8000-000000000003',
  box: '00000000-0000-4000-8000-000000000004',
  phone: '00000000-0000-4000-8000-000000000005',
}
const BOOK = '00000000-0000-4000-8000-0000000000f1'
const catalog = (settings: Record<string, unknown> = {}) =>
  Catalog.fromRows(
    B1,
    new Map<string, Record<string, unknown>[]>([
      [
        'products',
        [
          prod(P.soda, 'SP1', 'Nước ngọt', '10000.0000', { barcode: '8930001' }),
          prod(P.pork, 'SP2', 'Thịt heo', '10005.0000', { unit_name: 'kg' }),
          prod(P.candy, 'SP3', 'Kẹo dừa', '12400.0000'),
          prod(P.box, 'SP1T', 'Nước ngọt thùng 24', '230000.0000', {
            master_unit_id: P.soda,
            conversion_value: '24.0000',
          }),
          prod(P.phone, 'DT1', 'Điện thoại', '3000000.0000', {
            is_serial_tracked: true,
            serial_required: true,
          }),
        ],
      ],
      ['product_barcodes', [{ id: 'x', product_id: P.candy, barcode: '8930003' }]],
      [
        'settings',
        Object.entries(settings).map(([key, value]) => ({
          id: key,
          scope: ['cash_rounding', 'serial_tracking_enabled'].includes(key) ? 'BRANCH' : 'SYSTEM',
          branch_id: ['cash_rounding', 'serial_tracking_enabled'].includes(key) ? B1 : null,
          key,
          value,
        })),
      ],
      [
        'price_books',
        [
          {
            id: BOOK,
            name: 'Giá sỉ',
            status: 'ACTIVE',
            start_at: null,
            end_at: null,
            outside_rule: 'ALLOW_WARN',
          },
        ],
      ],
      ['price_book_items', [{ price_book_id: BOOK, product_id: P.soda, price: '9000.0000' }]],
      ['stock_balances', [{ product_id: P.soda, warehouse_id: WH, branch_id: B1, on_hand: '48.0000' }]],
      [
        'warehouses',
        [
          {
            id: WH,
            branch_id: B1,
            name: 'Kho CN1',
            status: 'ACTIVE',
            allows_direct_sale: true,
            is_default: true,
          },
        ],
      ],
    ]),
  )
const draft = (lines: DraftInvoice['lines'], extra: Partial<DraftInvoice> = {}): DraftInvoice => ({
  id: 'd1',
  userId: 'u1',
  branchId: B1,
  title: 'Hóa đơn 1',
  customerId: null,
  priceBookId: null,
  lines,
  updatedAt: '',
  ...extra,
})
const line = (productId: string, qty: string, more: Partial<DraftInvoice['lines'][number]> = {}) => ({
  lineId: `l-${productId}-${qty}`,
  productId,
  qty,
  unitPrice: null,
  discount: '0',
  discountIsRatio: false,
  ...more,
})
const ALL = new Set(['sales.price.edit', 'sales.discount.limit'])
const ctx = (c: Catalog, extra: Partial<Parameters<typeof priceCart>[1]> = {}) => ({
  catalog: c,
  bookId: GENERAL_PRICE_BOOK,
  warehouseId: WH,
  cashPayment: true,
  permissions: ALL,
  ...extra,
})

describe('giỏ hàng POS = máy chủ (S11 / S12)', () => {
  it('3 chế độ thuế: tắt VAT 30.000 / gồm thuế 27.273 + 2.727 / chưa gồm thuế 30.000 + 3.000', () => {
    const d = draft([line(P.soda, '3')])
    expect(priceCart(d, ctx(catalog())).quote.payable.toString()).toBe('30000')
    const inc = priceCart(d, ctx(catalog({ vat_enabled: true, vat_default_rate: 10 })))
    expect([
      inc.taxMode,
      inc.quote.preTaxTotal.toString(),
      inc.quote.vatTotal.toString(),
      inc.quote.payable.toString(),
    ]).toEqual(['INCLUSIVE', '27273', '2727', '30000'])
    const exc = priceCart(
      d,
      ctx(catalog({ vat_enabled: true, vat_default_rate: 10, price_includes_vat: false })),
    )
    expect([exc.taxMode, exc.quote.vatTotal.toString(), exc.quote.payable.toString()]).toEqual([
      'EXCLUSIVE',
      '3000',
      '33000',
    ])
  })

  it('hàng cân 0,335 kg × 10.005 → 3.352, giảm 10% → 3.017', () => {
    const v = priceCart(
      draft([line(P.pork, '0.335', { discount: '10', discountIsRatio: true })]),
      ctx(catalog()),
    )
    expect(v.lines[0]).toMatchObject({ lineAmount: '3352', lineDiscount: '335', grossAmount: '3017' })
  })

  it('làm tròn tiền mặt nghìn: 12.400 → 12.000 khi trả tiền mặt; chuyển khoản giữ 12.400', () => {
    const c = catalog({ cash_rounding: 'THOUSAND' })
    const d = draft([line(P.candy, '1')])
    const cash = priceCart(d, ctx(c))
    expect([
      cash.quote.total.toString(),
      cash.quote.cashRoundingDiff.toString(),
      cash.quote.payable.toString(),
    ]).toEqual(['12400', '-400', '12000'])
    expect(priceCart(d, ctx(c, { cashPayment: false })).quote.payable.toString()).toBe('12400')
  })

  it('bảng giá: hàng trong bảng lấy giá bảng, ngoài bảng → giá chung + cảnh báo', () => {
    const v = priceCart(draft([line(P.soda, '2'), line(P.candy, '1')]), ctx(catalog(), { bookId: BOOK }))
    expect(v.lines.map((l) => l.unitPrice)).toEqual(['9000.0000', '12400.0000'])
    expect(v.quote.payable.toString()).toBe('30400')
    expect(v.warnings).toHaveLength(1)
  })

  it('không có quyền: sửa giá → lỗi; giảm 15% khi giới hạn 10% → lỗi (04 C1 nghiệm thu 5)', () => {
    const c = catalog({ max_discount_ratio: 10 })
    const none = new Set<string>()
    expect(
      priceCart(draft([line(P.soda, '1', { unitPrice: '8000' })]), ctx(c, { permissions: none })).errors[0],
    ).toMatch(/sửa giá/)
    expect(
      priceCart(
        draft([line(P.soda, '1', { discount: '15', discountIsRatio: true })]),
        ctx(c, { permissions: none }),
      ).errors[0],
    ).toMatch(/vượt 10%/)
    expect(
      priceCart(
        draft([line(P.soda, '1', { discount: '10', discountIsRatio: true })]),
        ctx(c, { permissions: none }),
      ).errors,
    ).toEqual([])
  })

  it('thân lệnh gửi máy chủ: expectedTotal = số đang hiện; giá chỉ gửi khi sửa tay', () => {
    const d = draft([line(P.soda, '2'), line(P.candy, '1', { unitPrice: '12000' })], {
      discount: '5',
      discountIsRatio: true,
    })
    const v = priceCart(d, ctx(catalog()))
    const b = invoiceBody(d, v, { warehouseId: WH, payments: [{ method: 'CASH', amount: '50000' }] })
    expect(b.lines).toEqual([
      { productId: P.soda, qty: '2' },
      { productId: P.candy, qty: '1', unitPrice: '12000' },
    ])
    expect(b.discountRatio).toBe('5')
    expect(b.expectedTotal).toBe(v.quote.payable.toString())
    expect(b.expectedTotal).toBe('30400')
  })

  it('tìm hàng: bỏ dấu, mã vạch phụ, đơn vị quy đổi; tồn theo đơn vị dòng', () => {
    const c = catalog()
    expect(c.search('nuoc ngot').map((p) => p.code)).toEqual(['SP1', 'SP1T'])
    expect(c.lookup('8930003')?.code).toBe('SP3')
    expect(c.unitsOf(c.products.get(P.soda)!).map((p) => p.code)).toEqual(['SP1', 'SP1T'])
    expect(priceCart(draft([line(P.box, '1')]), ctx(c)).lines[0]!.onHand).toBe('2')
    expect(fold('Đường Biên Hòa')).toBe('duong bien hoa')
  })

  it('gợi ý tiền khách đưa: 450.000 → có 500.000 (04 C1 nghiệm thu 2)', () => {
    expect(suggestCash('450000')).toEqual(['450000', '460000', '500000', '600000'])
    expect(suggestCash('0')).toEqual([])
  })

  it('"Giá bán" sau giảm (KV-008): giảm = (đơn giá − giá bán) × SL; đổi SL tự tính lại; gửi máy chủ đúng số', () => {
    // 3 × 10.000, giá bán 9.500 → giảm 1.500 → 28.500.
    const d = draft([line(P.soda, '3', { salePrice: '9500' })])
    const v = priceCart(d, ctx(catalog()))
    expect(v.lines[0]!.lineDiscount).toBe('1500')
    expect(v.quote.payable.toString()).toBe('28500')
    expect(invoiceBody(d, v, { warehouseId: WH, payments: [] }).lines[0]).toMatchObject({
      lineDiscount: '1500',
    })
    // Đổi SL 5 → giảm 2.500.
    const d5 = draft([line(P.soda, '5', { salePrice: '9500' })])
    expect(priceCart(d5, ctx(catalog())).quote.payable.toString()).toBe('47500')
    // Hàng cân: 0,335 × (10.005 − 9.000) = 336,675 → 337; 3.352 − 337 = 3.015.
    const w = priceCart(draft([line(P.pork, '0.335', { salePrice: '9000' })]), ctx(catalog()))
    expect([w.lines[0]!.lineDiscount, w.quote.payable.toString()]).toEqual(['337', '3015'])
    // Giá bán ≥ đơn giá → không giảm; ô giảm giá bị bỏ qua khi có giá bán.
    expect(
      lineDiscountOf({ qty: '2', discount: '0', discountIsRatio: false, salePrice: '11000' }, '10000'),
    ).toBe(null)
    expect(
      lineDiscountOf({ qty: '2', discount: '10', discountIsRatio: true, salePrice: '9000' }, '10000'),
    ).toEqual({ amount: '2000' })
    expect(lineDiscountOf({ qty: '2', discount: '10', discountIsRatio: true }, '10000')).toEqual({
      ratio: '10',
    })
  })
  it('ghi chú dòng (KV-009) gửi lines[].note; dòng trống không gửi', () => {
    const d = draft([line(P.soda, '1', { note: '  ít đá ' }), line(P.candy, '1', { lineId: 'x', note: ' ' })])
    const body = invoiceBody(d, priceCart(d, ctx(catalog())), { warehouseId: WH, payments: [] })
    expect(body.lines[0]).toMatchObject({ note: 'ít đá' })
    expect(body.lines[1]).not.toHaveProperty('note')
  })
})

describe('Gói 2 — khuyến mại trên máy bán (cùng hàm với máy chủ)', () => {
  const promo = (
    id: string,
    kind: string,
    rules: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    code: `KM${id}`,
    name: `KM ${id}`,
    kind: kind as 'PRODUCT_DISCOUNT',
    status: 'ACTIVE' as const,
    startAt: null,
    endAt: null,
    branchIds: null,
    customerGroupIds: null,
    rules,
    ...extra,
  })
  const withPromos = () => {
    const c = catalog()
    c.promotions = [
      promo('1', 'PRODUCT_DISCOUNT', { items: [{ productId: P.soda, discountRatio: '10' }] }),
      promo('2', 'BUY_GET', {
        buyGet: [{ buyProductId: P.soda, buyQty: '2', giftProductId: P.candy, giftQty: '1' }],
      }),
      promo('3', 'INVOICE_DISCOUNT', { tiers: [{ minTotal: '15000', discount: '3000' }] }),
      promo(
        '4',
        'INVOICE_DISCOUNT',
        { tiers: [{ minTotal: '1', discount: '9999' }] },
        { branchIds: ['khac'] },
      ),
    ]
    return c
  }

  it('giảm 10% dòng, tặng kẹo 0đ, giảm hóa đơn 3.000 → 15.000 (như test máy chủ)', () => {
    const v = priceCart(draft([line(P.soda, '2')]), ctx(withPromos()))
    expect(v.lines[0]).toMatchObject({ lineDiscount: '2000', promotionName: 'KM 1' })
    expect(v.gifts).toHaveLength(1)
    expect(v.gifts[0]).toMatchObject({ grossAmount: '0', promotionName: 'KM 2' })
    expect(v.docPromotionId).toBe('3')
    expect(v.quote.payable.toString()).toBe('15000')
    expect(v.promotions.map((p) => p.id).sort()).toEqual(['1', '2', '3'])
  })

  it('giới hạn % giảm không chặn khuyến mại; giảm tay thắng', () => {
    const c = withPromos()
    const v = priceCart(draft([line(P.soda, '2')]), ctx(c, { permissions: new Set() }))
    expect(v.errors).toEqual([])
    const m = priceCart(draft([line(P.soda, '2', { discount: '500' })], { discount: '1000' }), ctx(c))
    expect(m.lines[0]!.lineDiscount).toBe('500')
    expect(m.docPromotionId).toBeNull()
    expect(m.quote.docDiscount.toString()).toBe('1000')
  })

  it('online gửi giỏ gốc (máy chủ tự áp); offline gửi luôn giảm giá + dòng tặng', () => {
    const d = draft([line(P.soda, '2')])
    const v = priceCart(d, ctx(withPromos()))
    const on = invoiceBody(d, v, { warehouseId: WH, payments: [{ method: 'CASH', amount: '15000' }] })
    expect(on.lines).toEqual([{ productId: P.soda, qty: '2' }])
    expect(on).not.toHaveProperty('discount')
    expect(on.expectedTotal).toBe('15000')
    const off = invoiceBody(d, v, {
      warehouseId: WH,
      payments: [{ method: 'CASH', amount: '15000' }],
      withPromotions: true,
    })
    expect(off.lines).toEqual([
      { productId: P.soda, qty: '2', lineDiscount: '2000', promotionId: '1' },
      { productId: P.candy, qty: '1', lineDiscountRatio: '100', note: 'Hàng tặng', promotionId: '2' },
    ])
    expect(off).toMatchObject({ discount: '3000', promotionId: '3' })
  })

  it('voucher gửi mã, số tiền để máy chủ tính', () => {
    const d = draft([line(P.soda, '1')])
    const v = priceCart(d, ctx(catalog()))
    const b = invoiceBody(d, v, {
      warehouseId: WH,
      payments: [
        { method: 'VOUCHER', amount: '5000', voucherCode: 'ABCD1234' },
        { method: 'CASH', amount: '5000' },
      ],
    })
    expect(b.payments).toEqual([
      { method: 'VOUCHER', amount: '5000', voucherCode: 'ABCD1234' },
      { method: 'CASH', amount: '5000' },
    ])
  })
})

describe('Gói 3 — đổi điểm ở máy bán', () => {
  it('gửi số điểm, số tiền để máy chủ tính', () => {
    const d = draft([line(P.soda, '1')])
    const v = priceCart(d, ctx(catalog()))
    const b = invoiceBody(d, v, {
      warehouseId: WH,
      payments: [
        { method: 'POINTS', amount: '5000', points: '5' },
        { method: 'CASH', amount: '5000' },
      ],
    })
    expect(b.payments[0]).toEqual({ method: 'POINTS', amount: '0', points: '5' })
  })

  it('CR-035: chi nhánh bật Serial/IMEI — hàng bắt buộc serial phải đủ số serial = SL; serial gửi kèm dòng', () => {
    const on = catalog({ serial_tracking_enabled: true })
    const need = priceCart(draft([line(P.phone, '2', { serials: ['IMEI-1'] })]), ctx(on))
    expect(need.errors.join(' ')).toMatch(/DT1 cần nhập đủ 2 Serial\/IMEI \(đang có 1\)/)
    expect(priceCart(draft([line(P.phone, '1')]), ctx(on)).errors.join(' ')).toMatch(/cần nhập đủ 1/)
    const d = draft([line(P.phone, '2', { serials: ['IMEI-1', 'IMEI-2'] })])
    const v = priceCart(d, ctx(on))
    expect(v.errors).toEqual([])
    expect(invoiceBody(d, v, { warehouseId: WH, payments: [] }).lines[0]).toMatchObject({
      productId: P.phone,
      serials: ['IMEI-1', 'IMEI-2'],
    })
    // Chi nhánh tắt → không đòi serial.
    expect(priceCart(draft([line(P.phone, '1')]), ctx(catalog())).errors).toEqual([])
  })
})
