/** KV-001: import giỏ hàng từ file — đọc cột mã hàng / SL / đơn giá, báo dòng lỗi. */
import { describe, expect, it } from 'vitest'
import { csvRows, parseCartRows } from '../src/cart-import'
import { Catalog } from '../src/catalog'

const prod = (id: string, code: string, extra: Record<string, unknown> = {}) => ({
  id,
  code,
  name: code,
  full_name: code,
  type: 'GOODS',
  category_id: 'c1',
  unit_name: 'Cái',
  conversion_value: '1.0000',
  master_unit_id: null,
  master_product_id: null,
  base_price: '1000.0000',
  vat_rate_sale: null,
  barcode: null,
  allows_sale: true,
  status: 'ACTIVE',
  deleted_at: null,
  ...extra,
})
const cat = Catalog.fromRows(
  'b1',
  new Map<string, Record<string, unknown>[]>([
    [
      'products',
      [
        prod('00000000-0000-4000-8000-000000000001', 'SP1', { barcode: '8930001' }),
        prod('00000000-0000-4000-8000-000000000002', 'SP2', { allows_sale: false }),
      ],
    ],
  ]),
)

describe('import giỏ hàng', () => {
  it('có tiêu đề: mã hàng + SL + đơn giá; mã vạch; số kiểu Việt Nam', () => {
    const r = parseCartRows(
      [
        ['Mã hàng', 'Tên', 'Số lượng', 'Đơn giá'],
        ['SP1', 'x', '2', '12.500'],
        ['8930001', 'x', '1,5', ''],
      ],
      cat,
    )
    expect(r.errors).toEqual([])
    expect(r.lines.map((l) => [l.product.code, l.qty, l.unitPrice])).toEqual([
      ['SP1', '2', '12500'],
      ['SP1', '1.5', null],
    ])
  })
  it('không tiêu đề: cột 1 mã, cột 2 SL; báo hàng không có (kể cả ngừng bán) / SL sai', () => {
    const r = parseCartRows(csvRows('SP1;3\nXX;1\nSP2;1\nSP1;abc\n'), cat)
    expect(r.lines).toHaveLength(1)
    expect(r.errors).toEqual([
      'Dòng 2: không tìm thấy hàng "XX"',
      'Dòng 3: không tìm thấy hàng "SP2"', // ngừng bán → không có trong danh mục bán
      'Dòng 4: số lượng không hợp lệ',
    ])
  })
})
