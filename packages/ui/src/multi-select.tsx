/**
 * Ô lọc chọn nhiều giá trị (lọc nhiều điều kiện như KiotViet): bấm mở danh sách đánh dấu, có ô tìm khi nhiều lựa chọn.
 * Giá trị: mảng rỗng = "tất cả" (không lọc). Gửi API bằng `multiParam(value)` (id cách dấu phẩy).
 * Dùng lại lớp CSS của bộ chọn chi nhánh (`k-branch-multi`) để cùng giao diện.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Checkbox } from './inputs'

export interface MultiOption {
  value: string
  label: string
}

/** [] → undefined (không gửi) · còn lại → giá trị cách dấu phẩy. */
export function multiParam(v: readonly string[]): string | undefined {
  return v.length ? v.join(',') : undefined
}

const norm = (x: string) =>
  x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

export function MultiSelect({
  label,
  options,
  value,
  onChange,
  allLabel = 'tất cả',
  testId,
}: {
  /** Tên bộ lọc, vd. "Người bán" — cũng là aria-label. */
  label: string
  options: readonly MultiOption[]
  value: readonly string[]
  onChange: (v: string[]) => void
  /** Chữ khi chưa chọn gì (mặc định "tất cả"). */
  allLabel?: string
  testId?: string
}) {
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  const shown = useMemo(() => {
    const k = norm(q.trim())
    return k ? options.filter((o) => norm(o.label).includes(k)) : options
  }, [q, options])
  const picked = options.filter((o) => value.includes(o.value))
  const text =
    value.length === 0
      ? `${label}: ${allLabel}`
      : value.length === 1
        ? `${label}: ${picked[0]?.label ?? '1 mục'}`
        : `${label}: ${value.length} mục`
  return (
    <details ref={ref} className="k-branch-multi k-multi" data-testid={testId}>
      <summary className="k-select" aria-label={label} title={picked.map((o) => o.label).join(', ') || text}>
        <span className="k-branch-multi__label">{text}</span>
      </summary>
      <div className="k-branch-multi__list" role="group">
        <div className="k-branch-multi__quick">
          <button
            type="button"
            className={`k-branch-multi__opt${value.length === 0 ? ' is-on' : ''}`}
            onClick={() => onChange([])}
          >
            Tất cả
          </button>
          {shown.length > 1 && (
            <button
              type="button"
              className="k-branch-multi__opt"
              onClick={() => onChange([...new Set([...value, ...shown.map((o) => o.value)])])}
            >
              Chọn hết
            </button>
          )}
        </div>
        {options.length > 8 && (
          <input
            className="k-input"
            placeholder="Tìm"
            aria-label="Tìm trong danh sách lọc"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        )}
        {shown.map((o) => (
          <Checkbox
            key={o.value}
            label={o.label}
            checked={value.includes(o.value)}
            onChange={(on) => onChange(on ? [...value, o.value] : value.filter((x) => x !== o.value))}
          />
        ))}
        {!shown.length && <span className="k-muted">Không có lựa chọn khớp</span>}
      </div>
    </details>
  )
}
