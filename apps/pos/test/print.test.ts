import { describe, expect, it } from 'vitest'
import { receiptHtml } from '../src/print'

describe('mẫu in K80 (tạm, S12)', () => {
  it('có mã, dòng hàng, khách cần trả, tiền thừa; chữ đặc biệt được thoát', () => {
    const html = receiptHtml({
      code: 'HD000123',
      txnTime: '2026-11-30T03:00:00.000Z',
      branchName: 'Cửa hàng <CN1>',
      cashierName: 'Thu ngân',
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
      taxMode: 'NONE',
      payments: [{ method: 'CASH', amount: '3017' }],
    })
    expect(html).toContain('HD000123')
    expect(html).toContain('Cửa hàng &lt;CN1&gt;')
    expect(html).toContain('0,335 × 10.005 − 335')
    expect(html).toContain('Khách lẻ')
    expect(html).toMatch(/Khách cần trả<\/td><td class="r">3\.017/)
    expect(html).toMatch(/Tiền thừa trả khách<\/td><td class="r">1\.983/)
    expect(html).toContain('10:00')
  })
})
