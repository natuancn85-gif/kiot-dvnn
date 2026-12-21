/**
 * Biểu đồ cột 1 dãy số (S17): doanh thu theo giờ / theo ngày. Cột mảnh bo 4px ở đầu dữ liệu, gốc 0 (số âm — ngày có
 * hủy chứng từ — vẽ xuống dưới), lưới nhạt, chú thích khi rê chuột (title + vùng bấm cao hết khung). 1 dãy → không cần chú giải.
 */
import type { CSSProperties } from 'react'
import { toD } from '@kiot/domain-core'
import { formatMoney } from '@kiot/ui'
import { shortMoney } from './Charts'

export interface Bar {
  key: string
  label: string
  value: string
  tip?: string
}

const H = 180
const PAD_B = 22
const PAD_L = 56

function niceMax(v: number): number {
  if (v <= 0) return 0
  const p = 10 ** Math.floor(Math.log10(v))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}
const short = shortMoney

export function BarChart({
  bars,
  title,
  labelEvery = 1,
}: {
  bars: Bar[]
  title: string
  labelEvery?: number
}) {
  const vals = bars.map((b) => toD(b.value).toNumber())
  const top = niceMax(Math.max(0, ...vals))
  const bottom = -niceMax(Math.max(0, ...vals.map((v) => -v)))
  const span = top - bottom || 1
  const W = Math.max(360, PAD_L + bars.length * 22)
  const plotH = H - PAD_B - 8
  const y = (v: number) => 8 + ((top - v) / span) * plotH
  const slot = (W - PAD_L) / Math.max(1, bars.length)
  const bw = Math.max(4, Math.min(18, slot - 6))
  const ticks = [top, top / 2, 0, ...(bottom < 0 ? [bottom] : [])].filter((v, i, a) => a.indexOf(v) === i)
  return (
    <figure className="k-chart" aria-label={title}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={title}
        preserveAspectRatio="none"
        // Ít cột (top 10, theo thứ): không kéo giãn hết bề ngang — chữ và cột bị bè ra.
        style={bars.length <= 12 ? { maxWidth: `${(W * 1.5) / 14}rem` } : undefined}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD_L}
              x2={W}
              y1={y(t)}
              y2={y(t)}
              className={t === 0 ? 'k-chart__base' : 'k-chart__grid'}
            />
            <text x={PAD_L - 6} y={y(t) + 4} textAnchor="end" className="k-chart__tick">
              {short(t)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const v = vals[i]!
          const x = PAD_L + i * slot + (slot - bw) / 2
          const y0 = y(0)
          const y1 = y(v)
          const h = Math.abs(y1 - y0)
          const r = Math.min(4, h, bw / 2)
          // Đầu dữ liệu bo tròn, đầu gốc vuông.
          const d =
            v >= 0
              ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 + r} V${y0} Z`
              : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 - r} V${y0} Z`
          return (
            <g key={b.key} className="k-chart__col" style={{ '--i': i } as CSSProperties}>
              <title>{b.tip ?? `${b.label}: ${formatMoney(b.value)}`}</title>
              <rect x={PAD_L + i * slot} y={0} width={slot} height={H - PAD_B} fill="transparent" />
              {h > 0 && <path d={d} className={v < 0 ? 'k-chart__bar k-chart__bar--neg' : 'k-chart__bar'} />}
              {i % labelEvery === 0 && (
                <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="k-chart__tick">
                  {b.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </figure>
  )
}
