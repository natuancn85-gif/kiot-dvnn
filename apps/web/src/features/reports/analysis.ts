/**
 * Phân tích kinh doanh (KV-039): hàm thuần cho trang phân tích — kỳ trước cùng độ dài, % thay đổi, doanh thu theo thứ trong tuần.
 * Số liệu lấy từ báo cáo bán hàng sẵn có; ở đây chỉ so sánh và gom lại để vẽ.
 */
import { toD } from '@kiot/domain-core'

const DAY = 86_400_000
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const at = (d: string) => Date.parse(`${d}T00:00:00Z`)

/** Kỳ liền trước, cùng số ngày: 01–10/12 → 21–30/11. */
export function prevRange(from: string, to: string): { from: string; to: string } {
  const days = Math.round((at(to) - at(from)) / DAY) + 1
  return { from: iso(at(from) - days * DAY), to: iso(at(from) - DAY) }
}

/** % thay đổi so với kỳ trước, 1 chữ số lẻ; kỳ trước = 0 → null (không chia được). */
export function pctChange(cur: string, prev: string): string | null {
  const p = toD(prev || '0')
  if (p.isZero()) return null
  return toD(cur || '0')
    .minus(p)
    .div(p.abs())
    .times(100)
    .toDecimalPlaces(1)
    .toString()
}

/** Câu so sánh dưới thẻ tổng: "▲ 12,5% so với kỳ trước". */
export function changeText(cur: string, prev: string): string {
  const c = pctChange(cur, prev)
  if (c === null) return 'Kỳ trước chưa có số liệu'
  const d = toD(c)
  const mark = d.isZero() ? '=' : d.isNegative() ? '▼' : '▲'
  return `${mark} ${d.abs().toString().replace('.', ',')}% so với kỳ trước`
}

const WEEKDAYS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN']

/** Doanh thu thuần trung bình mỗi ngày theo thứ trong tuần (Thứ 2 → CN) — biết ngày nào bán chạy. */
export function byWeekday(rows: { label: string; netRevenue: string }[]) {
  const sum = WEEKDAYS.map(() => toD(0))
  const n = WEEKDAYS.map(() => 0)
  for (const r of rows) {
    const i = (new Date(at(r.label)).getUTCDay() + 6) % 7
    sum[i] = sum[i]!.plus(toD(r.netRevenue || '0'))
    n[i]!++
  }
  return WEEKDAYS.map((label, i) => ({
    key: label,
    label,
    value: n[i] ? sum[i]!.div(n[i]!).toDecimalPlaces(0).toString() : '0',
    tip: `${label}: trung bình ${n[i]} ngày`,
  }))
}
