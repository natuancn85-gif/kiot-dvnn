import { businessDate } from '@kiot/domain-core'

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

export const DATE_PRESETS: { key: string; label: string; range: (today: string) => DateRange }[] = [
  { key: 'today', label: 'Hôm nay', range: (t) => ({ from: t, to: t }) },
  { key: 'yesterday', label: 'Hôm qua', range: (t) => ({ from: addDays(t, -1), to: addDays(t, -1) }) },
  { key: '7d', label: '7 ngày qua', range: (t) => ({ from: addDays(t, -6), to: t }) },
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
}: {
  value: DateRange
  onChange: (r: DateRange) => void
  now?: Date
}) {
  const today = businessDate(now ?? new Date())
  const active = DATE_PRESETS.find((p) => {
    const r = p.range(today)
    return r.from === value.from && r.to === value.to
  })?.key
  return (
    <div className="k-field" style={{ marginBottom: 0 }}>
      <label>Thời gian</label>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          className="k-select"
          aria-label="Chọn nhanh"
          value={active ?? ''}
          onChange={(e) => {
            const p = DATE_PRESETS.find((x) => x.key === e.target.value)
            if (p) onChange(p.range(today))
          }}
        >
          <option value="">Tùy chọn</option>
          {DATE_PRESETS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
        <input
          className="k-input"
          type="date"
          aria-label="Từ ngày"
          value={value.from}
          max={value.to}
          onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
        />
        <span>→</span>
        <input
          className="k-input"
          type="date"
          aria-label="Đến ngày"
          value={value.to}
          min={value.from}
          onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
        />
      </div>
    </div>
  )
}
