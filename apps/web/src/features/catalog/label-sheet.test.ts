/** KV-056: bản in tem theo khổ giấy có sẵn — đủ số tem, thoát ký tự HTML, tùy chọn giá / đơn vị / mã vạch. */
import { describe, expect, it } from 'vitest'
import { labelSheetHtml } from './LabelPrintDialog'

const item = {
  code: 'SP1',
  name: 'Phân <b>NPK</b>',
  barcode: '893',
  price: '125000',
  unitName: 'Bao',
  copies: 3,
}
const svg = () => '<svg/>'

describe('labelSheetHtml', () => {
  it('cuộn 2 tem: 3 tem, khổ 72mm, giá kèm VND và đơn vị, tên được thoát', () => {
    const h = labelSheetHtml(
      'roll2',
      [item],
      { price: true, unit: true, shop: true, barcode: true },
      'Cửa hàng A',
      svg,
    )
    expect(h.match(/class="t"/g)).toHaveLength(3)
    expect(h).toContain('size:72mm 22mm')
    expect(h).toContain('grid-template-columns:repeat(2,35mm)')
    expect(h).toContain('125.000 VND / Bao')
    expect(h).toContain('Phân &lt;b&gt;NPK&lt;/b&gt;')
    expect(h).not.toContain('<b>NPK')
    expect(h).toContain('Cửa hàng A')
  })
  it('A4 65 tem không mã vạch, không giá: in mã hàng to', () => {
    const h = labelSheetHtml(
      'a4_65',
      [{ ...item, copies: 1 }],
      { price: false, unit: false, shop: false, barcode: false },
      'X',
      svg,
    )
    expect(h).toContain('size:A4')
    expect(h).toContain('class="c big">SP1')
    expect(h).not.toContain('VND')
    expect(h).not.toContain('<svg')
  })
})
