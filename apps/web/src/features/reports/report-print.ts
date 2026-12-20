/**
 * Bản in khổ A4 của một bảng báo cáo (KV-065): tiêu đề, kỳ xem, các cột đang hiện, dòng tổng.
 * Hàm thuần — mọi chữ đưa vào HTML đều qua `esc` (tên hàng / khách do người dùng nhập).
 */
const esc = (v: string) =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

export interface ReportPrint {
  title: string
  sub?: string
  head: { title: string; right?: boolean }[]
  rows: string[][]
  foot?: string[]
}

export function reportPrintHtml(r: ReportPrint): string {
  const cell = (tag: 'td' | 'th', v: string, i: number) =>
    `<${tag}${r.head[i]?.right ? ' class="r"' : ''}>${esc(v)}</${tag}>`
  const line = (tag: 'td' | 'th', vs: string[]) => `<tr>${vs.map((v, i) => cell(tag, v, i)).join('')}</tr>`
  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>${esc(r.title)}</title>` +
    `<style>@page{size:A4;margin:12mm}body{font:12px sans-serif;margin:0}h2,p{margin:4px 0;text-align:center}` +
    `table{width:100%;border-collapse:collapse;margin-top:8px}th,td{padding:3px 5px;border:1px solid #999;text-align:left}` +
    `.r{text-align:right}thead{display:table-header-group}tfoot td{font-weight:bold}</style></head><body>` +
    `<h2>${esc(r.title)}</h2>${r.sub ? `<p>${esc(r.sub)}</p>` : ''}` +
    `<table><thead>${line(
      'th',
      r.head.map((h) => h.title),
    )}</thead><tbody>${r.rows.map((x) => line('td', x)).join('')}</tbody>` +
    `${r.foot ? `<tfoot>${line('td', r.foot)}</tfoot>` : ''}</table></body></html>`
  )
}
