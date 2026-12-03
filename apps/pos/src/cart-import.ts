/** KV-001: đọc bảng giỏ hàng từ file (Excel / CSV) — hàm thuần, test được. */
import { toD } from '@kiot/domain-core'
import type { Catalog, PosProduct } from './catalog'

export interface ImportLine {
  product: PosProduct
  qty: string
  unitPrice: string | null
}

const DEC = /^\d+(\.\d+)?$/
/** "1.500" / "1,5" / "2" → chuỗi số chuẩn; ô Excel kiểu số đọc về đã đúng dạng. */
const normNum = (raw: string): string | null => {
  let s = raw.trim().replace(/\s/g, '')
  if (!s) return null
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  s = s.replace(',', '.')
  return DEC.test(s) ? s : null
}

/** Đọc bảng (dòng đầu là tiêu đề): cột mã hàng + số lượng (+ đơn giá nếu có). */
export function parseCartRows(rows: string[][], catalog: Catalog): { lines: ImportLine[]; errors: string[] } {
  const errors: string[] = []
  const lines: ImportLine[] = []
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase())
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)))
  let iCode = find('mã hàng', 'mã vạch', 'ma hang', 'code', 'mã')
  let iQty = find('số lượng', 'so luong', 'sl', 'qty')
  const iPrice = find('đơn giá', 'don gia', 'giá', 'price')
  let start = 1
  if (iCode < 0 || iQty < 0) {
    // Không có tiêu đề: cột 1 = mã, cột 2 = SL.
    iCode = 0
    iQty = 1
    start = 0
  }
  for (let r = start; r < rows.length; r++) {
    const row = rows[r]!
    const code = (row[iCode] ?? '').trim()
    if (!code) continue
    const p = catalog.lookup(code)
    if (!p) {
      errors.push(`Dòng ${r + 1}: không tìm thấy hàng "${code}"`)
      continue
    }
    if (!p.sellable) {
      errors.push(`Dòng ${r + 1}: "${code}" đang ngừng bán`)
      continue
    }
    const qty = normNum(row[iQty] ?? '')
    if (!qty || !toD(qty).gt(0)) {
      errors.push(`Dòng ${r + 1}: số lượng không hợp lệ`)
      continue
    }
    const price = iPrice >= 0 ? normNum(row[iPrice] ?? '') : null
    lines.push({ product: p, qty, unitPrice: price })
  }
  return { lines, errors }
}

export const csvRows = (text: string): string[][] => {
  const sep = text.split('\n')[0]!.includes(';') ? ';' : ','
  return text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.split(sep).map((c) => c.replace(/^"|"$/g, '')))
}
