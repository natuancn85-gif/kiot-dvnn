/**
 * Mẫu in (01 A5; S16): HTML + biến `{Ten_Bien}`, điền ở trình duyệt (máy bán dùng được cả khi mất mạng — S19).
 *
 * Cú pháp:
 * - `{Ten_Bien}`                       → giá trị đã thoát HTML (thiếu biến → chuỗi rỗng).
 * - `{Lap_Dong}…{Het_Lap_Dong}`        → lặp khối cho từng dòng của danh sách "Dong" (hàng hóa); tên khác: `{Lap_X}…{Het_Lap_X}`.
 * - `{Neu_Ten_Bien}…{Het_Neu_Ten_Bien}` → chỉ hiện khi biến có giá trị và khác 0 (vd. dòng Thuế, Còn nợ).
 * - Biến "thô" (HTML có sẵn) không thoát HTML: truyền qua `raw`, hoặc biến có đuôi `_SVG` (vd. `{Ma_Vach_SVG}` của tem).
 * Hàm THUẦN, không dùng DOM — test được trên máy chủ.
 */
export interface PrintData {
  vars: Record<string, string>
  /** Danh sách để lặp: `Dong` (hàng hóa), `Menh_Gia`, `Tong_Ca`… Mỗi phần tử là bộ biến của 1 dòng. */
  lists?: Record<string, Record<string, string>[]>
  /** Biến HTML không thoát (mã vạch SVG…). */
  raw?: Record<string, string>
}

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Giá trị "có": khác rỗng và không phải số 0 ("0", "0,00", "0đ"…). */
export const isPresent = (v: string | undefined): boolean =>
  v !== undefined && v.trim() !== '' && !/^-?0+([.,]0+)?(\s*đ)?$/.test(v.trim())

const NAME = '[A-Za-z0-9_]+'

function fill(html: string, vars: Record<string, string>, raw: Record<string, string>): string {
  // Khối điều kiện (lồng được, xử lý từ trong ra ngoài).
  const cond = new RegExp(`\\{Neu_(${NAME})\\}([\\s\\S]*?)\\{Het_Neu_\\1\\}`, 'g')
  let out = html
  for (let i = 0; i < 5 && cond.test(out); i++) {
    cond.lastIndex = 0
    out = out.replace(cond, (_m, k: string, body: string) => (isPresent(vars[k] ?? raw[k]) ? body : ''))
  }
  return out.replace(new RegExp(`\\{(${NAME})\\}`, 'g'), (m, k: string) => {
    if (k in raw) return raw[k]!
    if (k in vars) return k.endsWith('_SVG') ? vars[k]! : escapeHtml(vars[k]!)
    return /^(Lap|Het_Lap|Neu|Het_Neu)_/.test(k) ? m : ''
  })
}

export function renderTemplate(html: string, data: PrintData): string {
  const raw = data.raw ?? {}
  const loop = new RegExp(`\\{Lap_(${NAME})\\}([\\s\\S]*?)\\{Het_Lap_\\1\\}`, 'g')
  const expanded = html.replace(loop, (_m, list: string, body: string) =>
    (data.lists?.[list] ?? [])
      .map((row, i) => fill(body, { STT: String(i + 1), ...data.vars, ...row }, { ...raw }))
      .join(''),
  )
  return fill(expanded, data.vars, raw)
}
