/**
 * Chọn phạm vi chi nhánh cho báo cáo / danh sách: chi nhánh đang làm, tất cả, hoặc từng chi nhánh (đánh dấu nhiều).
 * Chỉ liệt kê chi nhánh người dùng thuộc (`me.branches`); máy chủ vẫn xét quyền từng chi nhánh (CR-027).
 * Giá trị: [] = chi nhánh đang làm. Gửi lên API bằng `branchParam(...)`.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Checkbox } from '@kiot/ui'
import { useSession } from './session'

/** [] → không gửi (chi nhánh đang làm) · đủ mọi chi nhánh → 'all' · còn lại → id cách dấu phẩy. */
export function branchParam(ids: string[], total: number): string | undefined {
  if (!ids.length) return undefined
  if (total > 1 && ids.length >= total) return 'all'
  return ids.join(',')
}

/** Trạng thái phạm vi chi nhánh + tham số gửi API (dùng chung cho các trang báo cáo). */
export function useBranchScope() {
  const s = useSession()
  const branches = s.me?.branches ?? []
  const [ids, setIds] = useState<string[]>([])
  return {
    ids,
    setIds,
    multi: branches.length > 1,
    param: branchParam(ids, branches.length),
    /** Khóa để gọi lại khi đổi phạm vi hoặc đổi chi nhánh đang làm. */
    key: `${s.branchId}|${ids.join(',')}`,
  }
}

const norm = (x: string) =>
  x
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()

export function BranchPicker({
  value,
  onChange,
  testId,
}: {
  value: string[]
  onChange: (ids: string[]) => void
  testId?: string
}) {
  const s = useSession()
  const branches = s.me?.branches ?? []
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
    return k ? branches.filter((b) => norm(`${b.code} ${b.name}`).includes(k)) : branches
  }, [q, branches])
  if (branches.length <= 1) return null
  const current = branches.find((b) => b.id === s.branchId)
  const label =
    value.length === 0
      ? `Chi nhánh đang làm${current ? ` (${current.name})` : ''}`
      : value.length >= branches.length
        ? 'Tất cả chi nhánh'
        : value.length === 1
          ? (branches.find((b) => b.id === value[0])?.name ?? '1 chi nhánh')
          : `${value.length} chi nhánh`
  return (
    <details ref={ref} className="k-branch-multi" data-testid={testId ?? 'branch-picker'}>
      <summary className="k-select" aria-label="Chi nhánh" title={label}>
        <span className="k-branch-multi__label">{label}</span>
      </summary>
      <div className="k-branch-multi__list">
        <div className="k-branch-multi__quick">
          <button
            type="button"
            className={`k-branch-multi__opt${value.length === 0 ? ' is-on' : ''}`}
            onClick={() => onChange([])}
          >
            Đang làm
          </button>
          <button
            type="button"
            className={`k-branch-multi__opt${value.length >= branches.length ? ' is-on' : ''}`}
            onClick={() => onChange(branches.map((b) => b.id))}
          >
            Tất cả
          </button>
        </div>
        {branches.length > 6 && (
          <input
            className="k-input"
            placeholder="Tìm chi nhánh"
            aria-label="Tìm chi nhánh"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        )}
        {shown.map((b) => (
          <Checkbox
            key={b.id}
            label={b.name}
            checked={value.includes(b.id)}
            onChange={(v) => onChange(v ? [...value, b.id] : value.filter((id) => id !== b.id))}
          />
        ))}
        {!shown.length && <span className="k-muted">Không có chi nhánh khớp</span>}
      </div>
    </details>
  )
}
