/** Gói 4: combo trên máy bán — "tồn" combo = số combo ráp được từ tồn thành phần; trừ tồn đệm theo thành phần. */
import { describe, expect, it } from 'vitest'
import { Catalog } from '../src/catalog'

const B1 = '00000000-0000-4000-8000-0000000000b1'
const WH = '00000000-0000-4000-8000-00000000000a'
const A = '00000000-0000-4000-8000-000000000001'
const AT = '00000000-0000-4000-8000-000000000002'
const S = '00000000-0000-4000-8000-000000000003'
const C = '00000000-0000-4000-8000-000000000009'
const prod = (id: string, code: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  code,
  name: code,
  full_name: code,
  type,
  category_id: null,
  unit_name: 'Cái',
  conversion_value: '1.0000',
  master_unit_id: null,
  master_product_id: null,
  base_price: '10000.0000',
  vat_rate_sale: null,
  barcode: null,
  allows_sale: true,
  status: 'ACTIVE',
  deleted_at: null,
  ...extra,
})
const catalog = (onHandA: string, onHandS: string) =>
  Catalog.fromRows(
    B1,
    new Map<string, Record<string, unknown>[]>([
      [
        'products',
        [
          prod(A, 'A', 'GOODS'),
          prod(AT, 'AT', 'GOODS', { master_unit_id: A, conversion_value: '6.0000' }),
          prod(S, 'S', 'GOODS'),
          prod(C, 'COMBO1', 'COMBO'),
        ],
      ],
      [
        'product_formulas',
        [
          { product_id: C, component_id: AT, quantity: '1.0000' },
          { product_id: C, component_id: S, quantity: '2.0000' },
        ],
      ],
      [
        'stock_balances',
        [
          { product_id: A, warehouse_id: WH, branch_id: B1, on_hand: onHandA },
          { product_id: S, warehouse_id: WH, branch_id: B1, on_hand: onHandS },
        ],
      ],
    ]),
  )

describe('combo trên máy bán', () => {
  it('thành phần quy về đơn vị cơ bản', () => {
    const c = catalog('20', '9')
    const p = c.products.get(C)!
    expect(c.stockParts(p)).toEqual([
      { baseId: A, qtyPerUnit: '6' },
      { baseId: S, qtyPerUnit: '2' },
    ])
  })
  it('tồn combo = số combo ráp được (làm tròn xuống), không âm', () => {
    expect(catalog('20', '9').available(WH, catalog('20', '9').products.get(C)!)).toBe('3')
    expect(catalog('20', '5').available(WH, catalog('20', '5').products.get(C)!)).toBe('2')
    const neg = catalog('-3', '9')
    expect(neg.available(WH, neg.products.get(C)!)).toBe('0')
  })
  it('hàng thường: tồn theo đơn vị của hàng', () => {
    const c = catalog('20', '9')
    expect(c.available(WH, c.products.get(AT)!)).toBe('3.3333')
    expect(c.available(WH, c.products.get(A)!)).toBe('20')
  })
})
