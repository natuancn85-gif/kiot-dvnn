import { describe, expect, it } from 'vitest'
import { builtinTemplate } from '@kiot/contracts'
import { receiptHtml } from '../src/print'

const d = {
  code: 'HD000123',
  txnTime: '2026-11-30T03:00:00.000Z',
  taxMode: 'NONE',
  cashierName: 'Thu ngân',
  soldByName: 'Thu ngân',
  customer: null,
  lines: [
    {
      productName: 'Thịt heo',
      unitName: 'kg',
      qty: '0.335',
      unitPrice: '10005',
      lineDiscount: '335',
      grossAmount: '3017',
    },
  ],
  totals: {
    totalGoods: '3352',
    lineDiscountTotal: '335',
    discount: '0',
    surchargeTotal: '0',
    cashRounding: '0',
    total: '3017',
    paid: '3017',
    debt: '0',
    customerGiven: '5000',
    change: '1983',
    vatTotal: '0',
  },
  payments: [{ method: 'CASH', amount: '3017' }],
}

describe('in hóa đơn trên máy bán (mẫu chuẩn S16)', () => {
  for (const paper of ['K80', 'K57'])
    it(`${paper}: mã, dòng hàng, khách cần trả, tiền thừa; chữ đặc biệt được thoát`, () => {
      const html = receiptHtml(builtinTemplate('HD', paper).html, { branchName: 'Cửa hàng <CN1>' }, d)
      expect(html).toContain('HD000123')
      expect(html).toContain('Cửa hàng &lt;CN1&gt;')
      expect(html).toContain('0,335 × 10.005 − 335')
      expect(html).toContain('Khách lẻ')
      expect(html).toMatch(/Khách cần trả<\/td><td class="r">3\.017/)
      expect(html).toMatch(/Tiền thừa trả khách<\/td><td class="r">1\.983/)
      expect(html).toContain('10:00')
      expect(html).toContain(`size: ${paper.slice(1)}mm auto`)
    })
  it('in lại: tiêu đề có (IN LẠI)', () => {
    expect(receiptHtml(builtinTemplate('HD').html, { branchName: 'CN1' }, d, true)).toContain('(IN LẠI)')
  })
  it('phiếu tạm tính (KV-015): tiêu đề PHIẾU TẠM TÍNH; ghi chú dòng in sau tên hàng (KV-009)', () => {
    const t = { ...d, lines: [{ ...d.lines[0]!, note: 'thái mỏng' }] }
    const html = receiptHtml(builtinTemplate('HD').html, { branchName: 'CN1' }, t, false, true)
    expect(html).toContain('PHIẾU TẠM TÍNH')
    expect(html).not.toContain('HÓA ĐƠN BÁN HÀNG')
    expect(html).toContain('Thịt heo (thái mỏng)')
  })
})
