/** S16 — bộ điền mẫu in, đọc số thành chữ, mẫu gốc đủ loại. */
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_TEMPLATES,
  PRINT_DOC_TYPES,
  PRINT_VARIABLES,
  builtinTemplate,
  moneyToWords,
  renderTemplate,
  samplePrintData,
} from '../src'

describe('renderTemplate', () => {
  it('điền biến, thoát HTML, biến thiếu → rỗng', () => {
    expect(renderTemplate('<b>{A}</b>{Thieu}', { vars: { A: '<x>&' } })).toBe('<b>&lt;x&gt;&amp;</b>')
  })
  it('lặp dòng có STT, biến chung dùng được trong dòng', () => {
    const html = '{Lap_Dong}<tr><td>{STT}</td><td>{Ten}</td><td>{Ma_Chung_Tu}</td></tr>{Het_Lap_Dong}'
    expect(
      renderTemplate(html, { vars: { Ma_Chung_Tu: 'HD1' }, lists: { Dong: [{ Ten: 'A' }, { Ten: 'B' }] } }),
    ).toBe('<tr><td>1</td><td>A</td><td>HD1</td></tr><tr><td>2</td><td>B</td><td>HD1</td></tr>')
  })
  it('khối điều kiện: ẩn khi trống hoặc bằng 0; lồng được', () => {
    const html = '{Neu_No}Nợ {No}{Neu_Ghi_Chu} ({Ghi_Chu}){Het_Neu_Ghi_Chu}{Het_Neu_No}|'
    expect(renderTemplate(html, { vars: { No: '0' } })).toBe('|')
    expect(renderTemplate(html, { vars: { No: '' } })).toBe('|')
    expect(renderTemplate(html, { vars: { No: '10.000', Ghi_Chu: '' } })).toBe('Nợ 10.000|')
    expect(renderTemplate(html, { vars: { No: '10.000', Ghi_Chu: 'x' } })).toBe('Nợ 10.000 (x)|')
  })
  it('biến đuôi _SVG và raw không thoát HTML', () => {
    expect(renderTemplate('{Ma_Vach_SVG}{R}', { vars: { Ma_Vach_SVG: '<svg/>' }, raw: { R: '<i/>' } })).toBe(
      '<svg/><i/>',
    )
  })
})

describe('moneyToWords', () => {
  it.each([
    ['0', 'Không đồng'],
    ['15', 'Mười lăm đồng'],
    ['21', 'Hai mươi mốt đồng'],
    ['105', 'Một trăm linh năm đồng'],
    ['29000', 'Hai mươi chín nghìn đồng'],
    ['1005000', 'Một triệu không trăm linh năm nghìn đồng'],
    ['120000', 'Một trăm hai mươi nghìn đồng'],
    ['1000000000', 'Một tỷ đồng'],
    ['2500000000000', 'Hai nghìn năm trăm tỷ đồng'],
    ['-54000', 'Âm năm mươi tư nghìn đồng'],
    ['450000.00', 'Bốn trăm năm mươi nghìn đồng'],
  ])('%s → %s', (n, w) => expect(moneyToWords(n)).toBe(w))
})

describe('mẫu gốc', () => {
  it('mỗi loại có mẫu; hóa đơn có K80, K57, A4; khổ lạ → khổ mặc định', () => {
    for (const t of PRINT_DOC_TYPES) expect(builtinTemplate(t).html).toContain('<html')
    expect(['K80', 'K57', 'A4'].map((p) => builtinTemplate('HD', p).paperSize)).toEqual(['K80', 'K57', 'A4'])
    expect(builtinTemplate('PN', 'K57').paperSize).toBe('A4')
  })
  it('mọi biến trong mẫu gốc đều có trong danh sách biến (để người sửa mẫu biết)', () => {
    for (const t of BUILTIN_TEMPLATES) {
      const known = new Set(['STT', ...PRINT_VARIABLES[t.docType].map((v) => v.key)])
      const used = [...t.html.matchAll(/\{([A-Za-z0-9_]+)\}/g)]
        .map((m) => m[1]!)
        .filter((k) => !/^(Lap|Het_Lap|Neu|Het_Neu)_/.test(k))
      const extra = ['So_Menh_Gia', 'Nguoi_Ban_Khac', 'Tieu_De']
      expect(
        used.filter((k) => !known.has(k) && !extra.includes(k)),
        `${t.docType} ${t.paperSize}`,
      ).toEqual([])
    }
  })
  it('xem trước bằng dữ liệu mẫu không còn sót cú pháp {…}', () => {
    for (const t of BUILTIN_TEMPLATES) {
      const out = renderTemplate(t.html, samplePrintData(t.docType))
      expect(out, `${t.docType} ${t.paperSize}`).not.toMatch(/\{[A-Za-z0-9_]+\}/)
    }
  })
})

describe('sanitizeTemplateHtml (rà bảo mật 04/12/2026)', () => {
  it('bỏ thẻ chạy mã, thuộc tính on…, địa chỉ javascript:', async () => {
    const { sanitizeTemplateHtml } = await import('../src')
    const bad =
      '<div onclick="x()">A</div><script>steal()</script><SCRIPT src=//x></SCRIPT><img src=x onerror=alert(1)>' +
      '<a href="javascript:alert(1)">b</a><iframe src="//x"></iframe><scr<script></script>ipt>c</script>' +
      '<svg><a xlink:href=\'javascript:1\'>s</a></svg><p style="width:expression(alert(1))">e</p><meta http-equiv="refresh">'
    const out = sanitizeTemplateHtml(bad)
    expect(out).not.toMatch(/<script|onerror|onclick|javascript:|<iframe|expression\(|<meta/i)
    expect(out).toContain('<div>A</div>')
    expect(out).toContain('<a>b</a>')
  })
  it('vòng 2: kiểu viết liền, mã hóa ký tự, ">" trong nháy, svg animate', async () => {
    const { sanitizeTemplateHtml } = await import('../src')
    const cases = [
      '<img/onerror=alert(1) src=x>',
      '<svg/onload=alert(1)>',
      '<a href="java&#115;cript:alert(1)">x</a>',
      '<a href="java&#x09;script:alert(1)">x</a>',
      '<a href="javascript&colon;alert(1)">x</a>',
      '<img alt=">" onerror=alert(1)>',
      '<div style="background:url(java&#x73;cript:x)">d</div>',
      '<a href="data:text/html,<b>x</b>">x</a>',
      '<svg><animate attributeName="href" values="javascript:alert(1)"/></svg>',
    ]
    for (const c of cases) {
      const out = sanitizeTemplateHtml(c)
      expect(out, c).not.toMatch(/\son|\/on|java|data:text|attributename/i)
    }
    expect(sanitizeTemplateHtml('<img alt=">" onerror=alert(1)>')).toBe('<img alt=">">')
    expect(sanitizeTemplateHtml('<img src="data:image/png;base64,AA">')).toBe(
      '<img src="data:image/png;base64,AA">',
    )
  })
  it('mẫu gốc giữ nguyên', async () => {
    const { sanitizeTemplateHtml } = await import('../src')
    for (const t of BUILTIN_TEMPLATES) expect(sanitizeTemplateHtml(t.html)).toBe(t.html)
  })
})
