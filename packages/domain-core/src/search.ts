/**
 * H13 — tìm hàng như KiotViet: không dấu, nhiều từ (mỗi từ khớp ở đâu cũng được), xếp hạng kết quả. Dùng chung cho máy chủ
 * (khớp với hàm SQL `bo_dau`), trang quản lý và máy bán.
 */

/** Bỏ dấu tiếng Việt + chữ thường: "Bánh Quy BƠ" → "banh quy bo". */
export function boDau(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()
}

/** Các từ cần tìm (đã bỏ dấu), bỏ trùng; ký tự đặc biệt của LIKE được giữ nguyên để so chuỗi con. */
export function tuKhoa(q: string): string[] {
  return [...new Set(boDau(q.trim()).split(/\s+/).filter(Boolean))]
}

export interface SearchTarget {
  code: string
  name: string
  /** Mã vạch (chính + phụ). */
  barcodes?: readonly string[]
}

/**
 * Hạng khớp (nhỏ = khớp hơn), null = không khớp:
 * 0 đúng mã / mã vạch · 1 mã bắt đầu bằng từ khóa · 2 tên bắt đầu bằng cụm từ · 3 tên bắt đầu bằng từ đầu tiên và mọi từ đều là
 * đầu một từ trong tên ("sua tuoi h13" → "Sữa tươi Vinamilk H13") · 4 tên chứa nguyên cụm · 5 mọi từ là đầu từ · 6 còn lại.
 */
export function hangKhop(t: SearchTarget, q: string): number | null {
  const raw = q.trim().toLowerCase()
  if (!raw) return null
  const words = tuKhoa(q)
  const code = t.code.toLowerCase()
  const name = boDau(t.name)
  const all = `${boDau(t.code)} ${name} ${(t.barcodes ?? []).join(' ').toLowerCase()}`
  if (!words.every((w) => all.includes(w))) return null
  if (code === raw || (t.barcodes ?? []).some((b) => b.toLowerCase() === raw)) return 0
  const phrase = words.join(' ')
  if (code.startsWith(boDau(raw))) return 1
  if (name.startsWith(phrase)) return 2
  const starts = name.split(/[^a-z0-9]+/).filter(Boolean)
  const allStarts = words.every((w) => starts.some((x) => x.startsWith(w)))
  if (allStarts && name.startsWith(words[0]!)) return 3
  if (name.includes(phrase)) return 4
  if (allStarts) return 5
  return 6
}
