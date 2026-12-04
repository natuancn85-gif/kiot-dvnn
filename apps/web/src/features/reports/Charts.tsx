/**
 * Biểu đồ cho Tổng quan / báo cáo (12/2026): đường so sánh 2 kỳ, vòng tỷ trọng, thanh ngang xếp hạng.
 * Chỉ dùng số thực để VẼ (vị trí, độ dài); số hiển thị luôn lấy từ chuỗi tiền gốc qua formatMoney.
 * Màu: dãy 1 = màu chính của app; các phần của vòng dùng bảng màu phân loại cố định (không xoay vòng), "khác" màu xám.
 */
import { type CSSProperties, type ReactNode, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { formatMoney } from '@kiot/ui'

/** Bảng màu phân loại (thứ tự cố định — màu theo vị trí phần, không theo hạng). */
// Bảng màu nhóm (thứ tự cố định, không tím) — đã chạy bộ kiểm màu của skill dataviz: đạt cả 6 điều kiện với màu kề nhau.
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#a35c2b']
export const OTHER = '#a8a29e'

const num = (v: string | undefined) => toD(v ?? '0').toNumber()

export function shortMoney(v: number): string {
  const a = Math.abs(v)
  const f = (x: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: 1 })
  if (a >= 1e9) return `${f(v / 1e9)} tỷ`
  if (a >= 1e6) return `${f(v / 1e6)} tr`
  if (a >= 1e3) return `${f(v / 1e3)} k`
  return f(v)
}

function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="k-legend">
      {items.map((x) => (
        <span key={x.label} className="k-legend__item">
          <i
            className={x.dashed ? 'k-legend__line k-legend__line--dash' : 'k-legend__line'}
            style={{ borderColor: x.color }}
          />
          {x.label}
        </span>
      ))}
    </div>
  )
}

// ───────────────────────── Đường: nhiều dãy, 1 trục ─────────────────────────
export interface LineSeries {
  name: string
  color: string
  dashed?: boolean
  /** Giá trị theo vị trí trên trục X (thiếu → không vẽ điểm đó). */
  values: (string | undefined)[]
}

export function LineChart({
  labels,
  series,
  title,
  tipLabel,
  labelEvery = 1,
}: {
  labels: string[]
  series: LineSeries[]
  title: string
  tipLabel?: (i: number) => string
  labelEvery?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 640
  const H = 220
  const L = 56
  const R = 12
  const T = 10
  const B = 24
  const all = series.flatMap((s) => s.values.filter((v): v is string => v !== undefined).map(num))
  const top = niceMax(Math.max(0, ...all))
  const bottom = Math.min(0, ...all)
  const span = top - bottom || 1
  const n = Math.max(1, labels.length - 1)
  const x = (i: number) => L + (i / n) * (W - L - R)
  const y = (v: number) => T + ((top - v) / span) * (H - T - B)
  const ticks = [top, top / 2, 0]
  const path = (vals: (string | undefined)[]) => {
    let d = ''
    let pen = false
    vals.forEach((v, i) => {
      if (v === undefined) {
        pen = false
        return
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(num(v)).toFixed(1)} `
      pen = true
    })
    return d
  }
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - L) / (W - L - R)) * n)
    setHover(i < 0 || i > labels.length - 1 ? null : i)
  }
  return (
    <figure className="k-chart k-chart--line" aria-label={title}>
      <Legend items={series.map((s) => ({ label: s.name, color: s.color, dashed: s.dashed }))} />
      <div className="k-chart__plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={title}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={L}
                x2={W - R}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? 'k-chart__base' : 'k-chart__grid'}
              />
              <text x={L - 8} y={y(t) + 4} textAnchor="end" className="k-chart__tick">
                {shortMoney(t)}
              </text>
            </g>
          ))}
          {labels.map((lb, i) =>
            i % labelEvery === 0 ? (
              <text key={lb + i} x={x(i)} y={H - 6} textAnchor="middle" className="k-chart__tick">
                {lb}
              </text>
            ) : null,
          )}
          {hover !== null && (
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="k-chart__cross" />
          )}
          {series.map((s) => (
            <path
              key={s.name}
              d={path(s.values)}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={s.dashed ? '5 4' : undefined}
              pathLength={s.dashed ? undefined : 1}
              className={s.dashed ? 'k-chart__line k-chart__line--dash' : 'k-chart__line'}
            />
          ))}
          {hover !== null &&
            series.map((s) =>
              s.values[hover] !== undefined ? (
                <circle
                  key={s.name}
                  cx={x(hover)}
                  cy={y(num(s.values[hover]))}
                  r={4.5}
                  fill={s.color}
                  stroke="#fff"
                  strokeWidth={2}
                />
              ) : null,
            )}
        </svg>
        {hover !== null && (
          <div
            className="k-chart__tip"
            style={{
              left: `${(x(hover) / W) * 100}%`,
              transform: hover > n / 2 ? 'translateX(-105%)' : 'translateX(5%)',
            }}
          >
            <b>{tipLabel ? tipLabel(hover) : labels[hover]}</b>
            {series.map((s) => (
              <div key={s.name} className="k-chart__tip-row">
                <i style={{ background: s.color }} />
                <span>{s.name}</span>
                <b>{s.values[hover] !== undefined ? formatMoney(s.values[hover]) : '—'}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}

// ───────────────────────── Vòng tỷ trọng ─────────────────────────
export interface Slice {
  label: string
  value: string
  /** Phần "khác" → màu xám. */
  other?: boolean
}

export function Donut({ slices, title, center }: { slices: Slice[]; title: string; center?: ReactNode }) {
  const [hover, setHover] = useState<number | null>(null)
  const vals = slices.map((x) => Math.max(0, num(x.value)))
  const total = vals.reduce((a, b) => a + b, 0)
  if (total <= 0) return <p className="k-muted">Chưa có số liệu</p>
  const R = 70
  const r = 46
  const C = 80
  let a0 = -Math.PI / 2
  const color = (i: number) => (slices[i]!.other ? OTHER : SERIES[i % SERIES.length]!)
  const arcs = vals.map((v, i) => {
    const a = (v / total) * Math.PI * 2
    const a1 = a0 + a
    // 2px khe giữa các phần: viền trắng.
    const big = a > Math.PI ? 1 : 0
    const p = (rad: number, ang: number) => `${C + rad * Math.cos(ang)},${C + rad * Math.sin(ang)}`
    const d =
      a >= Math.PI * 2 - 1e-6
        ? `M${C},${C - R} A${R},${R} 0 1 1 ${C - 0.01},${C - R} L${C - 0.01},${C - r} A${r},${r} 0 1 0 ${C},${C - r} Z`
        : `M${p(R, a0)} A${R},${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r},${r} 0 ${big} 0 ${p(r, a0)} Z`
    a0 = a1
    return { d, i }
  })
  const pct = (v: number) => `${((v / total) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`
  return (
    <figure className="k-donut" aria-label={title}>
      <svg viewBox="0 0 160 160" role="img" aria-label={title}>
        {arcs.map(({ d, i }) => (
          <path
            key={i}
            d={d}
            fill={color(i)}
            stroke="#fff"
            strokeWidth={2}
            opacity={hover === null || hover === i ? 1 : 0.35}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <title>{`${slices[i]!.label}: ${formatMoney(slices[i]!.value)} (${pct(vals[i]!)})`}</title>
          </path>
        ))}
        <text x={C} y={C - 2} textAnchor="middle" className="k-donut__center">
          {hover === null ? (center ?? 'Tổng') : pct(vals[hover]!)}
        </text>
        <text x={C} y={C + 16} textAnchor="middle" className="k-donut__sub">
          {shortMoney(hover === null ? total : vals[hover]!)}
        </text>
      </svg>
      <ul className="k-donut__legend">
        {slices.map((x, i) => (
          <li
            key={x.label}
            className={hover === i ? 'is-on' : undefined}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <i style={{ background: color(i) }} />
            <span className="k-donut__name">{x.label}</span>
            <span className="k-donut__pct">{pct(vals[i]!)}</span>
            <b>{formatMoney(x.value)}</b>
          </li>
        ))}
      </ul>
    </figure>
  )
}

// ───────────────────────── Thanh ngang xếp hạng ─────────────────────────
export interface HBar {
  key: string
  label: string
  value: string
  sub?: string
}

export function HBarList({
  bars,
  title,
  format = formatMoney,
}: {
  bars: HBar[]
  title: string
  format?: (v: string) => string
}) {
  const vals = bars.map((b) => num(b.value))
  const max = Math.max(0, ...vals) || 1
  if (!bars.length) return <p className="k-muted">Chưa có số liệu</p>
  return (
    <ol className="k-hbars" aria-label={title}>
      {bars.map((b, i) => (
        <li
          key={b.key}
          className="k-hbars__row"
          title={`${b.label}: ${format(b.value)}`}
          style={{ '--i': i } as CSSProperties}
        >
          <span className="k-hbars__rank">{i + 1}</span>
          <div className="k-hbars__main">
            <div className="k-hbars__head">
              <span className="k-hbars__label">{b.label}</span>
              <b className="k-hbars__value">{format(b.value)}</b>
            </div>
            <div className="k-hbars__track">
              <div className="k-hbars__fill" style={{ width: `${Math.max(0, (vals[i]! / max) * 100)}%` }} />
            </div>
            {b.sub && <span className="k-hbars__sub">{b.sub}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}
