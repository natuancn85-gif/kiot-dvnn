/**
 * Bộ chọn ngày riêng của app (12/2026) — thay ô ngày của trình duyệt:
 * - ô nhập gõ được "dd/mm/yyyy" (hoặc "yyyy-mm-dd"), bấm vào mở lịch;
 * - lịch to (ô ngày 44px, chữ 15px — to hơn lịch trình duyệt ~40%), có nút chọn nhanh;
 * - khung lịch nằm ở lớp trên cùng (position: fixed) nên không bị hộp / bảng cắt.
 * Giá trị luôn là chuỗi 'YYYY-MM-DD' ('' = trống).
 */
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { businessDate } from '@kiot/domain-core'

const WEEK = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

export const addDaysIso = (d: string, n: number): string => {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
const ymOf = (d: string) => d.slice(0, 7)
const addMonths = (ym: string, n: number): string => {
  const [y, m] = ym.split('-').map((x) => Number.parseInt(x, 10))
  const t = new Date(Date.UTC(y!, m! - 1 + n, 1))
  return t.toISOString().slice(0, 7)
}
const monthLabel = (ym: string) => `Tháng ${Number.parseInt(ym.slice(5), 10)}/${ym.slice(0, 4)}`

/** 'YYYY-MM-DD' → 'dd/mm/yyyy'. */
export const isoToVn = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '')

/** Đọc ngày gõ tay: dd/mm/yyyy, d/m/yyyy, dd-mm-yyyy, yyyy-mm-dd → 'YYYY-MM-DD' hoặc null. */
export function parseVnDate(s: string): string | null {
  const t = s.trim()
  let y: number, m: number, d: number
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  const vn = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
  if (iso) [y, m, d] = [+iso[1]!, +iso[2]!, +iso[3]!]
  else if (vn) [d, m, y] = [+vn[1]!, +vn[2]!, +vn[3]!]
  else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt.toISOString().slice(0, 10)
}

/** Lưới ngày của 1 tháng, bắt đầu từ thứ Hai (6 hàng × 7 cột). */
function monthCells(ym: string): string[] {
  const first = `${ym}-01`
  const wd = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7
  const start = addDaysIso(first, -wd)
  return Array.from({ length: 42 }, (_, i) => addDaysIso(start, i))
}

/** Lịch 1 tháng. Chọn 1 ngày (value) hoặc tô khoảng (rangeFrom–rangeTo). */
export function Calendar({
  month,
  onMonth,
  value,
  rangeFrom,
  rangeTo,
  hover,
  onHover,
  min,
  max,
  onPick,
}: {
  month: string
  onMonth: (ym: string) => void
  value?: string
  rangeFrom?: string
  rangeTo?: string
  hover?: string
  onHover?: (d: string | undefined) => void
  min?: string
  max?: string
  onPick: (d: string) => void
}) {
  const today = businessDate(new Date())
  const lo = rangeFrom && !rangeTo && hover ? (hover < rangeFrom ? hover : rangeFrom) : rangeFrom
  const hi = rangeFrom && !rangeTo && hover ? (hover < rangeFrom ? rangeFrom : hover) : rangeTo
  return (
    <div className="k-cal" onMouseLeave={() => onHover?.(undefined)}>
      <div className="k-cal__head">
        <button
          type="button"
          className="k-cal__nav"
          aria-label="Tháng trước"
          onClick={() => onMonth(addMonths(month, -1))}
        >
          ‹
        </button>
        <b aria-live="polite">{monthLabel(month)}</b>
        <button
          type="button"
          className="k-cal__nav"
          aria-label="Tháng sau"
          onClick={() => onMonth(addMonths(month, 1))}
        >
          ›
        </button>
      </div>
      <div className="k-cal__grid" role="grid" aria-label={monthLabel(month)}>
        {WEEK.map((w) => (
          <span key={w} className={'k-cal__wd' + (w === 'CN' ? ' is-sun' : '')}>
            {w}
          </span>
        ))}
        {monthCells(month).map((d) => {
          const off = (min && d < min) || (max && d > max)
          const sel = d === value || d === rangeFrom || d === rangeTo
          const inRange = !!lo && !!hi && d > lo && d < hi
          const cls =
            'k-cal__day' +
            (ymOf(d) !== month ? ' is-out' : '') +
            (d === today ? ' is-today' : '') +
            (sel ? ' is-sel' : '') +
            (inRange ? ' is-in' : '') +
            (d === lo && hi && lo !== hi ? ' is-start' : '') +
            (d === hi && lo && lo !== hi ? ' is-end' : '')
          return (
            <button
              key={d}
              type="button"
              className={cls}
              disabled={!!off}
              aria-label={isoToVn(d)}
              aria-pressed={sel}
              onMouseEnter={() => onHover?.(d)}
              onClick={() => onPick(d)}
            >
              {Number.parseInt(d.slice(8), 10)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Khung nổi đặt ngay dưới (hoặc trên) ô bấm, ở lớp trên cùng; đóng khi bấm ra ngoài / Esc / cuộn trang. */
function Popover({
  anchor,
  onClose,
  children,
  label,
}: {
  anchor: HTMLElement | null
  onClose: () => void
  children: ReactNode
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return
    const a = anchor.getBoundingClientRect()
    // offsetWidth/Height: kích thước thật, không bị thu nhỏ bởi hiệu ứng mở (scale)
    const pw = ref.current.offsetWidth
    const ph = ref.current.offsetHeight
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const left = Math.max(12, Math.min(a.left, vw - pw - 12))
    const below = a.bottom + 6
    const top = below + ph > vh - 12 && a.top - 6 - ph > 12 ? a.top - 6 - ph : below
    setPos({ top, left })
  }, [anchor])
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || anchor?.contains(t)) return
      onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    const scroll = (e: Event) => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      onClose()
    }
    document.addEventListener('mousedown', down)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [anchor, onClose])
  return (
    <div
      ref={ref}
      className="k-date-pop"
      role="dialog"
      aria-label={label}
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}
    >
      {children}
    </div>
  )
}

const ICON = (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    <rect x="3" y="5" width="18" height="16" rx="3" />
    <path d="M3 10h18M8 3v4M16 3v4" strokeLinecap="round" />
  </svg>
)

/** Ô 1 ngày: gõ tay hoặc bấm chọn trên lịch. */
export function DateInput({
  value,
  onChange,
  min,
  max,
  disabled,
  placeholder = 'dd/mm/yyyy',
  clearable = true,
  title,
  id,
  className,
  ...aria
}: {
  value: string
  onChange: (v: string) => void
  min?: string
  max?: string
  disabled?: boolean
  placeholder?: string
  /** Cho phép xóa trống (nút "Xóa" trong lịch, xóa hết chữ trong ô). */
  clearable?: boolean
  title?: string
  id?: string
  className?: string
  'aria-label'?: string
  'aria-labelledby'?: string
}) {
  const [draft, setDraft] = useState(isoToVn(value))
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(ymOf(value || businessDate(new Date())))
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => setDraft(isoToVn(value)), [value])
  const today = businessDate(new Date())
  const pick = (d: string) => {
    onChange(d)
    setDraft(isoToVn(d))
    setOpen(false)
  }
  const show = () => {
    if (disabled) return
    setMonth(ymOf(value || today))
    setOpen(true)
  }
  return (
    <div ref={wrap} className={'k-date' + (className ? ` ${className}` : '')}>
      <input
        id={id}
        className="k-input k-date__input"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        title={title}
        aria-label={aria['aria-label']}
        aria-labelledby={aria['aria-labelledby']}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || (e.key === 'Enter' && !open)) {
            e.preventDefault()
            show()
          }
        }}
        onChange={(e) => {
          const t = e.target.value
          setDraft(t)
          if (!t.trim() && clearable) return onChange('')
          const d = parseVnDate(t)
          if (d && (!min || d >= min) && (!max || d <= max)) {
            onChange(d)
            setMonth(ymOf(d))
          }
        }}
        onBlur={() => setDraft(isoToVn(value))}
      />
      <button
        type="button"
        className="k-date__btn"
        tabIndex={-1}
        aria-label="Mở lịch"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
      >
        {ICON}
      </button>
      {open && (
        <Popover anchor={wrap.current} onClose={() => setOpen(false)} label="Chọn ngày">
          <Calendar month={month} onMonth={setMonth} value={value} min={min} max={max} onPick={pick} />
          <div className="k-date-pop__quick">
            {[
              { label: 'Hôm nay', d: today },
              { label: 'Hôm qua', d: addDaysIso(today, -1) },
              { label: 'Đầu tháng', d: `${today.slice(0, 8)}01` },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                className="k-date-pop__chip"
                disabled={(!!min && q.d < min) || (!!max && q.d > max)}
                onClick={() => pick(q.d)}
              >
                {q.label}
              </button>
            ))}
            {clearable && value && (
              <button
                type="button"
                className="k-date-pop__chip k-date-pop__chip--ghost"
                onClick={() => pick('')}
              >
                Xóa
              </button>
            )}
          </div>
        </Popover>
      )}
    </div>
  )
}

export interface DatePreset {
  key: string
  label: string
  range: (today: string) => { from: string; to: string }
}

/**
 * Ô khoảng ngày: bấm mở khung gồm nút chọn nhanh (trái) + lịch chọn từ ngày → đến ngày (phải) + 2 ô gõ tay.
 * Dùng bên trong DateRangePicker (date-range.tsx).
 */
export function DateRangeBox({
  value,
  onChange,
  presets,
  today,
  label,
}: {
  value: { from: string; to: string }
  onChange: (r: { from: string; to: string }) => void
  presets: DatePreset[]
  today: string
  label: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(ymOf(value.to || today))
  const [start, setStart] = useState<string | null>(null)
  const [hover, setHover] = useState<string>()
  const btn = useRef<HTMLButtonElement>(null)
  const labelId = useId()
  const active = presets.find((p) => {
    const r = p.range(today)
    return r.from === value.from && r.to === value.to
  })
  const show = () => {
    setStart(null)
    setMonth(ymOf(value.to || today))
    setOpen(true)
  }
  const text = `${isoToVn(value.from)} – ${isoToVn(value.to)}`
  return (
    <div className="k-field k-date-range" style={{ marginBottom: 0 }}>
      <label id={labelId} className="k-sr-only">
        {label}
      </label>
      <button
        ref={btn}
        type="button"
        className="k-select k-date-range__btn"
        aria-labelledby={labelId}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="date-range"
        onClick={() => (open ? setOpen(false) : show())}
      >
        {ICON}
        {active && <b>{active.label}</b>}
        <span className={active ? 'k-muted' : undefined}>{text}</span>
      </button>
      {open && (
        <Popover anchor={btn.current} onClose={() => setOpen(false)} label="Chọn khoảng thời gian">
          <div className="k-date-range__pop">
            <div className="k-date-range__presets" role="listbox" aria-label="Chọn nhanh">
              {presets.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  role="option"
                  aria-selected={active?.key === p.key}
                  className={'k-date-range__preset' + (active?.key === p.key ? ' is-on' : '')}
                  onClick={() => {
                    onChange(p.range(today))
                    setOpen(false)
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="k-date-range__main">
              <div className="k-date-range__inputs">
                <DateInput
                  aria-label="Từ ngày"
                  value={value.from}
                  max={value.to}
                  clearable={false}
                  onChange={(d) => d && onChange({ ...value, from: d })}
                />
                <span className="k-muted">→</span>
                <DateInput
                  aria-label="Đến ngày"
                  value={value.to}
                  min={value.from}
                  clearable={false}
                  onChange={(d) => d && onChange({ ...value, to: d })}
                />
              </div>
              <Calendar
                month={month}
                onMonth={setMonth}
                rangeFrom={start ?? value.from}
                rangeTo={start ? undefined : value.to}
                hover={hover}
                onHover={setHover}
                onPick={(d) => {
                  if (!start) return setStart(d)
                  onChange(d < start ? { from: d, to: start } : { from: start, to: d })
                  setStart(null)
                  setOpen(false)
                }}
              />
              <p className="k-date-range__hint k-muted">
                {start ? `Từ ${isoToVn(start)} — bấm ngày kết thúc` : 'Bấm ngày bắt đầu, rồi ngày kết thúc'}
              </p>
            </div>
          </div>
        </Popover>
      )}
    </div>
  )
}
