import { describe, expect, it } from 'vitest'
import { reportPrintHtml } from './report-print'

describe('reportPrintHtml (KV-065: bản in A4 của báo cáo)', () => {
  const html = reportPrintHtml({
    title: 'BÁO CÁO BÁN HÀNG',
    sub: 'Bảng giá · 01/12/2026 – 20/12/2026',
    head: [{ title: 'Bảng giá' }, { title: 'Doanh thu', right: true }],
    rows: [
      ['Bảng giá chung', '1.200.000'],
      ['<b>Sỉ</b> & "đại lý"', '300.000'],
    ],
    foot: ['Tổng (2 dòng)', '1.500.000'],
  })
  it('có tiêu đề, kỳ xem, đủ dòng và dòng tổng', () => {
    expect(html).toContain('<h2>BÁO CÁO BÁN HÀNG</h2>')
    expect(html).toContain('01/12/2026 – 20/12/2026')
    expect(html.match(/<tr>/g)).toHaveLength(4)
    expect(html).toContain('<tfoot><tr><td>Tổng (2 dòng)</td><td class="r">1.500.000</td></tr></tfoot>')
    expect(html).toContain('size:A4')
  })
  it('chữ người dùng nhập không thành thẻ HTML', () => {
    expect(html).not.toContain('<b>Sỉ</b>')
    expect(html).toContain('&lt;b&gt;Sỉ&lt;/b&gt; &amp; &quot;đại lý&quot;')
  })
})
