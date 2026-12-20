/** S16 — mã vạch Code 128 + điền mẫu hóa đơn: đúng số tiền, thuế, khách lẻ. */
import { describe, expect, it } from 'vitest'
import { builtinTemplate, renderTemplate } from '@kiot/contracts'
import {
  CODE128_PATTERNS,
  type InvoicePrintInput,
  code128Values,
  code128Widths,
  invoicePrintData,
  labelPrintData,
  code128Svg,
  shiftPrintData,
} from '../src/print'

const decode = (widths: number[]): number[] => {
  const out: number[] = []
  for (let i = 0; i < widths.length;) {
    const n = out.length && i + 7 === widths.length ? 7 : 6
    const p = widths.slice(i, i + n).join('')
    out.push(CODE128_PATTERNS.indexOf(p as (typeof CODE128_PATTERNS)[number]))
    i += n
  }
  return out
}

describe('Code 128', () => {
  it('bảng mẫu: 107 mẫu khác nhau, mỗi mẫu 11 module (mã dừng 13)', () => {
    expect(new Set(CODE128_PATTERNS).size).toBe(107)
    for (const [i, p] of CODE128_PATTERNS.entries())
      expect([...p].reduce((t, d) => t + d.charCodeAt(0) - 48, 0)).toBe(i === 106 ? 13 : 11)
  })
  it('chữ số chẵn → bộ C; có chữ → bộ B; số kiểm tra đúng; giải mã ngược ra đúng giá trị', () => {
    const c = code128Values('8934567000017'.slice(0, 12))
    expect(c[0]).toBe(105)
    expect(c.slice(1, 7)).toEqual([89, 34, 56, 70, 0, 1])
    const b = code128Values('SP0001')
    expect(b[0]).toBe(104)
    expect(b.slice(1, 7)).toEqual([51, 48, 16, 16, 16, 17])
    const sum = [104, ...b.slice(1, 7).map((v, i) => v * (i + 1))].reduce((t, x) => t + x, 0)
    expect(b[7]).toBe(sum % 103)
    expect(b.at(-1)).toBe(106)
    expect(decode(code128Widths('SP0001'))).toEqual(b)
  })
  it('ký tự ngoài ASCII → lỗi; SVG có vạch', () => {
    expect(() => code128Values('Bánh')).toThrow()
    expect(code128Svg('123456')).toMatch(/^<svg[^>]*>(<rect [^>]+\/>)+<\/svg>$/)
  })
})

const shop = { branchName: 'Chi nhánh 1', address: '12 Lê Lợi', phone: '0901' }
const inv = (over: Partial<InvoicePrintInput> = {}): InvoicePrintInput => ({
  code: 'HD000123',
  txnTime: '2026-12-01T02:30:00Z',
  taxMode: 'NONE',
  customer: null,
  cashierName: 'Thu ngân 1',
  soldByName: 'Thu ngân 1',
  totals: {
    totalGoods: '450000',
    lineDiscountTotal: '0',
    discount: '0',
    surchargeTotal: '0',
    cashRounding: '0',
    vatTotal: '0',
    total: '450000',
    paid: '450000',
    debt: '0',
    customerGiven: '500000',
    change: '50000',
  },
  lines: [
    {
      productCode: 'SP1',
      productName: 'Gạo <ST25>',
      unitName: 'Bao',
      qty: '1.5',
      unitPrice: '300000',
      lineDiscount: '0',
      grossAmount: '450000',
    },
  ],
  payments: [{ method: 'CASH', amount: '450000' }],
  ...over,
})
const text = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

describe('mẫu hóa đơn', () => {
  for (const paper of ['K80', 'K57', 'A4'])
    it(`${paper}: khách lẻ, đúng tiền, tiền thừa, không có dòng thuế khi không thuế`, () => {
      const out = text(renderTemplate(builtinTemplate('HD', paper).html, invoicePrintData(shop, inv())))
      expect(out).toContain('Khách lẻ')
      expect(out).toContain('450.000')
      expect(out).toContain('1,5')
      expect(out).toContain('Gạo &lt;ST25&gt;') // tên hàng được thoát HTML
      expect(out).not.toMatch(/thuế GTGT/i)
      expect(out).not.toContain('Còn nợ')
      if (paper !== 'A4') expect(out).toContain('Tiền thừa trả khách 50.000')
      else expect(out).toContain('Bốn trăm năm mươi nghìn đồng')
    })
  it('có thuế (giá đã gồm thuế) + khách có nợ + người bán khác thu ngân', () => {
    const d = inv({
      taxMode: 'INCLUSIVE',
      customer: { code: 'KH1', name: 'Chị Lan', phone: '0912' },
      soldByName: 'NV bán 2',
      totals: {
        ...inv().totals,
        vatTotal: '33333',
        paid: '400000',
        debt: '50000',
        customerGiven: null,
        change: '0',
      },
    })
    const out = text(renderTemplate(builtinTemplate('HD', 'K80').html, invoicePrintData(shop, d)))
    expect(out).toContain('Trong đó thuế GTGT 33.333')
    expect(out).toContain('Chị Lan — 0912')
    expect(out).toContain('Còn nợ 50.000')
    expect(out).toContain('Người bán: NV bán 2')
    expect(out).not.toContain('Khách lẻ')
  })
  it('in lại có chữ (IN LẠI)', () => {
    const out = renderTemplate(builtinTemplate('HD').html, invoicePrintData(shop, inv(), { reprint: true }))
    expect(out).toContain('HÓA ĐƠN BÁN HÀNG (IN LẠI)')
  })
})

describe('phiếu bàn giao ca + tem', () => {
  it('phiếu KC hiện số chốt, mệnh giá và ghi chú chứng từ hủy sau khi đóng ca', () => {
    const out = text(
      renderTemplate(
        builtinTemplate('KC').html,
        shiftPrintData(shop, {
          code: 'KC000001',
          userName: 'Thu ngân 1',
          openedAt: '2026-12-01T00:00:00Z',
          closedAt: '2026-12-01T08:00:00Z',
          openingCash: '500000',
          expectedCash: '513000',
          actualCash: '510000',
          difference: '-3000',
          differenceReason: null,
          note: null,
          cashIn: '30000',
          cashOut: '17000',
          invoiceCount: 1,
          invoiceTotal: '30000',
          invoiceDebt: '0',
          returnCount: 1,
          returnTotal: '10000',
          totals: [{ kind: 'SALE', method: 'CASH', amount: '30000' }],
          cashCounts: [{ denomination: 500000, count: 1 }],
          cancelledAfterClose: [{ code: 'HD000009' }],
        }),
      ),
    )
    expect(out).toContain('Tiền mặt dự kiến 513.000')
    expect(out).toContain('Chênh lệch -3.000')
    expect(out).toContain('500.000 × 1 500.000')
    expect(out).toContain('Bán hàng — Tiền mặt 30.000')
    expect(out).toContain('Có chứng từ bị hủy sau khi đóng ca: HD000009')
  })
  it('tem: đúng số bản, mã vạch SVG không bị thoát', () => {
    const data = labelPrintData(
      shop,
      [{ code: 'SP1', name: 'Nước', barcode: '8930001', price: '5000', copies: 3 }],
      (c) => code128Svg(c),
    )
    const out = renderTemplate(builtinTemplate('TEM').html, data)
    expect(out.match(/class="tem"/g)).toHaveLength(3)
    expect(out.match(/<svg /g)).toHaveLength(3)
    expect(out).toContain('5.000')
  })
})

describe('mẫu phiếu đặt hàng (KV-072)', () => {
  it('A4 và K80: khách, hàng, tiền cọc, còn phải trả', async () => {
    const { orderPrintData } = await import('../src/print')
    const data = orderPrintData(
      { branchName: 'Chi nhánh 1' },
      {
        code: 'DH000001',
        txnTime: '2026-12-20T03:00:00Z',
        note: 'Giao buổi sáng',
        expectedAt: '2026-12-22T03:00:00Z',
        customerName: 'Khách A',
        customerCode: 'KH000001',
        createdByName: 'Thu ngân 1',
        phone: '0900000001',
        receiverName: null,
        receiverPhone: null,
        deliveryAddress: '1 Đường <B>',
        totalGoods: '100000',
        lineDiscountTotal: '5000',
        discount: '5000',
        total: '90000',
        deposit: '30000',
        depositUsed: '0',
        lines: [
          {
            code: 'SP1',
            name: 'Hàng 1',
            unitName: 'Cái',
            qty: '2',
            unitPrice: '50000',
            lineAmount: '100000',
            lineDiscount: '5000',
            note: null,
          },
        ],
      },
    )
    expect(data.vars).toMatchObject({
      Khach_Hang: 'Khách A',
      Nguoi_Nhan: 'Khách A',
      Dien_Thoai_Nhan: '0900000001',
      Giam_Gia: '10.000',
      Khach_Can_Tra: '90.000',
      Tien_Coc: '30.000',
      Con_Phai_Tra: '60.000',
    })
    for (const paper of ['A4', 'K80']) {
      const html = renderTemplate(builtinTemplate('DH', paper).html, data)
      expect(html).toContain('PHIẾU ĐẶT HÀNG')
      expect(html).toContain('DH000001')
      expect(html).toContain('Hàng 1')
      expect(html).toContain('95.000')
      expect(html).toContain('60.000')
      expect(html).not.toContain('<B>')
      expect(html).not.toMatch(/\{[A-Z][A-Za-z_]+\}/)
    }
  })
})
