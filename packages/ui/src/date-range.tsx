import { businessDate } from '@kiot/domain-core'
import { DateRangeBox } from './date-picker'

export interface DateRange {
  /** 'YYYY-MM-DD' (ngày kinh doanh, giờ Việt Nam) */
  from: string
  to: string
}

const addDays = (d: string, n: number): string => {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

const weekStart = (t: string) => addDays(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7))
const quarterStart = (t: string) => {
  const m = Number.parseInt(t.slice(5, 7), 10)
  return `${t.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, '0')}-01`
}

export const DATE_PRESETS: { key: string; label: string; range: (today: string) => DateRange }[] = [
  { key: 'today', label: 'Hôm nay', range: (t) => ({ from: t, to: t }) },
  { key: 'yesterday', label: 'Hôm qua', range: (t) => ({ from: addDays(t, -1), to: addDays(t, -1) }) },
  { key: 'week', label: 'Tuần này', range: (t) => ({ from: weekStart(t), to: t }) },
  {
    key: 'lastWeek',
    label: 'Tuần trước',
    range: (t) => ({ from: addDays(weekStart(t), -7), to: addDays(weekStart(t), -1) }),
  },
  { key: '7d', label: '7 ngày qua', range: (t) => ({ from: addDays(t, -6), to: t }) },
  { key: '30d', label: '30 ngày qua', range: (t) => ({ from: addDays(t, -29), to: t }) },
  { key: 'month', label: 'Tháng này', range: (t) => ({ from: t.slice(0, 8) + '01', to: t }) },
  {
    key: 'lastMonth',
    label: 'Tháng trước',
    range: (t) => {
      const first = t.slice(0, 8) + '01'
      const lastPrev = addDays(first, -1)
      return { from: lastPrev.slice(0, 8) + '01', to: lastPrev }
    },
  },
  { key: 'quarter', label: 'Quý này', range: (t) => ({ from: quarterStart(t), to: t }) },
  { key: 'year', label: 'Năm nay', range: (t) => ({ from: `${t.slice(0, 4)}-01-01`, to: t }) },
]

export const todayRange = (now = new Date()): DateRange => {
  const t = businessDate(now)
  return { from: t, to: t }
}

/** Mốc giờ để gửi API: from 00:00 giờ VN → to là 00:00 hôm sau (khoảng nửa mở). */
export function rangeToIso(r: DateRange): { from: string; to: string } {
  return { from: `${r.from}T00:00:00+07:00`, to: `${addDays(r.to, 1)}T00:00:00+07:00` }
}

export function DateRangePicker({
  value,
  onChange,
  now,
  label = 'Thời gian',
}: {
  value: DateRange
  onChange: (r: DateRange) => void
  now?: Date
  label?: string
}) {
  const today = businessDate(now ?? new Date())
  return <DateRangeBox value={value} onChange={onChange} presets={DATE_PRESETS} today={today} label={label} />
}
