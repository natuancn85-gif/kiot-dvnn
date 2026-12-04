/**
 * Đọc số từ 1 ô bảng tính (Excel / CSV) — CR-044 (thử 100 lần T5). Dùng chung cho mọi màn hình nhập Excel.
 * - Ô kiểu SỐ thật (Excel lưu 8000.5) → giữ nguyên phần lẻ ("8000.5"), KHÔNG coi dấu "." là phân cách nghìn.
 * - Ô kiểu CHỮ theo cách viết Việt Nam: "25.000" / "1.234.567" (dấu nghìn), "0,335" / "1.234,5" (dấu phẩy thập phân).
 * - Ô công thức → lấy kết quả. Ô trống → null. Không kiểm hợp lệ (nơi gọi tự kiểm — trả nguyên chuỗi lạ để báo lỗi).
 */
export function sheetNumber(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return String(v) // số thật của Excel: chuỗi ngắn nhất đúng giá trị (8000.5)
  if (typeof v === 'object') {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] }
    if ('result' in o) return sheetNumber(o.result)
    if (Array.isArray(o.richText)) return sheetNumber(o.richText.map((t) => t.text).join(''))
    if ('text' in o) return sheetNumber(String(o.text))
    return null
  }
  const t = String(v).replace(/\s/g, '')
  if (t === '') return null
  // "1.234.567" / "25.000" / "1.234,5" — dấu chấm là phân cách nghìn khi đi theo nhóm 3 chữ số.
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return t.replace(/\./g, '').replace(',', '.')
  // "0,335" — dấu phẩy thập phân.
  if (/^-?\d+,\d+$/.test(t)) return t.replace(',', '.')
  return t
}
