/** Mảnh dùng chung cho các trang báo cáo (12/2026): thẻ tổng nổi bật, chọn nhóm hàng, lọc chữ không dấu. */
import { useEffect, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { formatMoney } from '@kiot/ui'
import { CountUp } from '../../lib/CountUp'
import { api } from '../../lib/api'
import { flattenCategories, loadCategories } from '../catalog/shared'

export interface SumCard {
  label: string
  value: string
  /** Màu theo nghĩa: chính (mặc định), tốt (lợi nhuận), xấu (trả hàng / chi), trung tính. */
  tone?: 'primary' | 'good' | 'bad' | 'neutral'
  /** Đã định dạng sẵn (số lượng, đếm) → không qua formatMoney. */
  raw?: boolean
  sub?: string
}

/** Dải thẻ tổng đầu báo cáo — số lớn, màu theo nghĩa. */
export function SumCards({ items, testId }: { items: SumCard[]; testId?: string }) {
  return (
    <div className="k-report-sums" data-testid={testId ?? 'report-sums'}>
      {items.map((x) => {
        const neg = !x.raw && toD(x.value || '0').isNegative()
        return (
          <div
            key={x.label}
            className={`k-report-sum k-report-sum--${neg && x.tone === 'good' ? 'bad' : (x.tone ?? 'primary')}`}
          >
            <span className="k-report-sum__label">{x.label}</span>
            <b className="k-report-sum__value">
              <CountUp text={x.raw ? x.value : formatMoney(x.value)} />
            </b>
            {x.sub && <span className="k-report-sum__sub">{x.sub}</span>}
          </div>
        )
      })}
    </div>
  )
}

/** Cộng 1 cột chuỗi tiền / SL của các dòng. */
export function sumOf<T>(rows: T[], get: (r: T) => string | null | undefined): string {
  return rows.reduce((t, r) => t.plus(toD(get(r) ?? '0')), toD(0)).toString()
}

export const norm = (x: string) =>
  x.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase()

/** Lọc dòng theo chữ gõ: không dấu, nhiều từ (mọi từ đều phải có). */
export function matchText(text: string, q: string): boolean {
  const words = norm(q).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const t = norm(text)
  return words.every((w) => t.includes(w))
}

export function CategorySelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  useEffect(() => {
    void loadCategories()
      .then((c) => setCats(flattenCategories(c)))
      .catch(() => setCats([]))
  }, [])
  return (
    <select
      className="k-select"
      aria-label="Nhóm hàng"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Mọi nhóm hàng</option>
      {cats.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </select>
  )
}

/** Giá trị gõ chậm lại (tránh gọi máy chủ mỗi phím). */
export function useDebounced<T>(v: T, ms = 300): T {
  const [x, setX] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setX(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return x
}

/** KV-067: chọn nhóm khách / nhóm NCC cho báo cáo (không có quyền xem danh mục → ô trống, không báo lỗi). */
export function PartnerGroupSelect({
  kind,
  value,
  onChange,
}: {
  kind: 'customer' | 'supplier'
  value: string
  onChange: (v: string) => void
}) {
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    void api
      .get<{ items: { id: string; name: string }[] }>(`/api/v1/partners/${kind}-groups`)
      .then((r) => setGroups(r.items))
      .catch(() => setGroups([]))
  }, [kind])
  const label = kind === 'customer' ? 'Nhóm khách hàng' : 'Nhóm nhà cung cấp'
  return (
    <select className="k-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{kind === 'customer' ? 'Mọi nhóm khách' : 'Mọi nhóm NCC'}</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </select>
  )
}
