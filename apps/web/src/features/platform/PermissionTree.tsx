/**
 * Cây quyền (CR-040, như KiotViet): mục lớn (Hệ thống, Hàng hóa, Giao dịch…) → nhóm có ô chọn 3 trạng thái, bấm ▸ để mở
 * từng quyền (Xem DS, Thêm mới, Cập nhật…). Có ô tìm quyền (gõ không dấu), Mở hết / Thu gọn, Chọn tất cả / Bỏ hết.
 * `base` (quyền của vai trò) → quyền tích khác vai trò được tô màu "riêng".
 */
import { useEffect, useMemo, useState } from 'react'
import type { PermissionGroup } from '@kiot/api-client'
import { boDau } from '@kiot/domain-core'
import { Button, Checkbox, Spinner } from '@kiot/ui'
import { api } from '../../lib/api'
import './permissions.css'

let cache: Promise<PermissionGroup[]> | null = null
export const loadPermissionTree = () => (cache ??= api.get<PermissionGroup[]>('/api/v1/platform/permissions'))

interface Section {
  key: string
  label: string
  groups: PermissionGroup[]
}

function sections(tree: PermissionGroup[]): Section[] {
  const out: Section[] = []
  for (const g of tree) {
    const key = g.section ?? 'system'
    let s = out.find((x) => x.key === key)
    if (!s) out.push((s = { key, label: g.sectionLabel ?? key, groups: [] }))
    s.groups.push(g)
  }
  return out
}

const assignable = (g: PermissionGroup) => g.permissions.filter((p) => !p.ownerOnly).map((p) => p.key)

export function PermissionTree({
  value,
  onChange,
  disabled,
  base,
}: {
  value: Set<string>
  onChange: (v: Set<string>) => void
  disabled?: boolean
  /** Quyền của vai trò gốc: quyền khác vai trò được đánh dấu. */
  base?: Set<string>
}) {
  const [tree, setTree] = useState<PermissionGroup[] | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  useEffect(() => {
    void loadPermissionTree().then(setTree)
  }, [])
  const secs = useMemo(() => (tree ? sections(tree) : []), [tree])
  const needle = boDau(q.trim())
  const match = (g: PermissionGroup, label: string) =>
    !needle ||
    boDau(`${g.sectionLabel} ${g.label} ${label}`).includes(needle) ||
    boDau(`${g.label} ${label}`).includes(needle)
  if (!tree) return <Spinner />
  const set = (keys: string[], on: boolean) => {
    const n = new Set(value)
    for (const k of keys) {
      if (on) n.add(k)
      else n.delete(k)
    }
    onChange(n)
  }
  const allKeys = tree.flatMap(assignable)
  const toggleOpen = (g: string) => {
    const n = new Set(open)
    if (n.has(g)) n.delete(g)
    else n.add(g)
    setOpen(n)
  }
  const diff = (k: string) => base !== undefined && base.has(k) !== value.has(k)
  return (
    <div className="w-perm">
      <div className="w-perm__bar">
        <input
          className="k-input"
          placeholder="Tìm quyền (vd. hủy hóa đơn, giá vốn)"
          aria-label="Tìm quyền"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: 260 }}
        />
        <span className="k-muted">
          Đã chọn {allKeys.filter((k) => value.has(k)).length}/{allKeys.length} quyền
        </span>
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(tree.map((g) => g.group)))}>
          Mở hết
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(new Set())}>
          Thu gọn
        </Button>
        {!disabled && (
          <>
            <Button size="sm" onClick={() => set(allKeys, true)}>
              Chọn tất cả
            </Button>
            <Button size="sm" onClick={() => set(allKeys, false)}>
              Bỏ chọn hết
            </Button>
          </>
        )}
      </div>
      <div className="w-perm__sections">
        {secs.map((s) => {
          const groups = s.groups.filter((g) => g.permissions.some((p) => match(g, p.label)))
          if (!groups.length) return null
          const keys = s.groups.flatMap(assignable)
          const n = keys.filter((k) => value.has(k)).length
          return (
            <section key={s.key} className="w-perm__section" data-testid={`perm-section-${s.key}`}>
              <div className="w-perm__section-head">
                <Checkbox
                  label={s.label}
                  checked={keys.length > 0 && n === keys.length}
                  indeterminate={n > 0}
                  disabled={disabled || keys.length === 0}
                  onChange={(on) => set(keys, on)}
                />
              </div>
              <div className="w-perm__groups">
                {groups.map((g) => {
                  const gk = assignable(g)
                  const gn = gk.filter((k) => value.has(k)).length
                  const expanded = open.has(g.group) || !!needle
                  const changed = g.permissions.some((p) => diff(p.key))
                  return (
                    <div key={g.group} className="w-perm__group">
                      <div className="w-perm__group-head">
                        <button
                          type="button"
                          className="w-perm__caret"
                          aria-label={expanded ? `Thu gọn ${g.label}` : `Mở ${g.label}`}
                          aria-expanded={expanded}
                          onClick={() => toggleOpen(g.group)}
                        >
                          {expanded ? '▾' : '▸'}
                        </button>
                        <Checkbox
                          label={g.label}
                          checked={gk.length > 0 && gn === gk.length}
                          indeterminate={gn > 0}
                          disabled={disabled || gk.length === 0}
                          onChange={(on) => set(gk, on)}
                        />
                        <span className="w-perm__count">
                          {gn}/{gk.length}
                        </span>
                        {changed && <span className="w-perm__tag">riêng</span>}
                      </div>
                      {expanded && (
                        <div className="w-perm__items">
                          {g.permissions
                            .filter((p) => match(g, p.label))
                            .map((p) => (
                              <span
                                key={p.key}
                                className={diff(p.key) ? 'w-perm__item is-diff' : 'w-perm__item'}
                              >
                                <Checkbox
                                  label={p.ownerOnly ? `${p.label} (chỉ Chủ cửa hàng)` : p.label}
                                  checked={value.has(p.key)}
                                  disabled={disabled || p.ownerOnly}
                                  title={diff(p.key) ? 'Khác với vai trò' : undefined}
                                  onChange={(on) => set([p.key], on)}
                                />
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
