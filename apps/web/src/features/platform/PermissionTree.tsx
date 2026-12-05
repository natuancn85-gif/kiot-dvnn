/**
 * Ma trận quyền (CR-050, như màn hình "Sửa phân quyền" của KiotViet): mục lớn (Tổng quan, Hàng hóa, Mua hàng…) bấm để mở /
 * thu gọn, ô chọn cả mục 3 trạng thái; trong mục là các thẻ (Hàng hóa, Kho hàng…), mỗi thẻ là bảng: dòng = nhóm (Danh mục,
 * Chuyển hàng…) có ô chọn cả dòng, cột = Xem / Tạo / Chỉnh sửa / Xóa (Hủy) / Khác, mỗi ô là các quyền nhỏ.
 * Ô tìm quyền (gõ không dấu) tự mở mục có kết quả. `base` (quyền của vai trò) → quyền tích khác vai trò tô màu "riêng".
 * `tab = 'other'` = tab "Phân quyền khác".
 */
import { useEffect, useMemo, useState } from 'react'
import type { PermissionGroup, PermissionNode } from '@kiot/api-client'
import { boDau } from '@kiot/domain-core'
import { Button, Checkbox, Spinner } from '@kiot/ui'
import { api } from '../../lib/api'
import './permissions.css'

let cache: Promise<PermissionGroup[]> | null = null
export const loadPermissionTree = () => (cache ??= api.get<PermissionGroup[]>('/api/v1/platform/permissions'))

export const OTHER_TAB = 'other_tab'
const COLS = ['view', 'create', 'update', 'delete', 'other'] as const
const COL_LABEL: Record<(typeof COLS)[number], string> = {
  view: 'Xem',
  create: 'Tạo',
  update: 'Chỉnh sửa',
  delete: 'Xóa',
  other: 'Khác',
}

interface Card {
  label: string
  groups: PermissionGroup[]
}
interface Section {
  key: string
  label: string
  cards: Card[]
  groups: PermissionGroup[]
}

function sections(tree: PermissionGroup[]): Section[] {
  const out: Section[] = []
  for (const g of tree) {
    let s = out.find((x) => x.key === g.section)
    if (!s) out.push((s = { key: g.section, label: g.sectionLabel, cards: [], groups: [] }))
    let c = s.cards.find((x) => x.label === g.card)
    if (!c) s.cards.push((c = { label: g.card, groups: [] }))
    c.groups.push(g)
    s.groups.push(g)
  }
  return out
}

const assignable = (gs: PermissionGroup[]) =>
  gs.flatMap((g) => g.permissions.filter((p) => !p.ownerOnly).map((p) => p.key))

export function PermissionTree({
  value,
  onChange,
  disabled,
  base,
  tab = 'main',
}: {
  value: Set<string>
  onChange: (v: Set<string>) => void
  disabled?: boolean
  /** Quyền của vai trò gốc: quyền khác vai trò được đánh dấu. */
  base?: Set<string>
  tab?: 'main' | 'other'
}) {
  const [tree, setTree] = useState<PermissionGroup[] | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  useEffect(() => {
    void loadPermissionTree().then(setTree)
  }, [])
  const mine = useMemo(
    () => (tree ?? []).filter((g) => (tab === 'other' ? g.section === OTHER_TAB : g.section !== OTHER_TAB)),
    [tree, tab],
  )
  const secs = useMemo(() => sections(mine), [mine])
  if (!tree) return <Spinner />

  const needle = boDau(q.trim())
  const hit = (g: PermissionGroup, p: PermissionNode) =>
    !needle || boDau(`${g.sectionLabel} ${g.card} ${g.label} ${p.short} ${p.label}`).includes(needle)
  const set = (keys: string[], on: boolean) => {
    const n = new Set(value)
    for (const k of keys) {
      if (on) n.add(k)
      else n.delete(k)
    }
    onChange(n)
  }
  const allKeys = assignable(mine)
  const diff = (k: string) => base !== undefined && base.has(k) !== value.has(k)
  const toggle = (k: string) => {
    const n = new Set(open)
    if (n.has(k)) n.delete(k)
    else n.add(k)
    setOpen(n)
  }
  const box = (keys: string[], label: string, extra?: { title?: string }) => {
    const n = keys.filter((k) => value.has(k)).length
    return (
      <Checkbox
        label={label}
        checked={keys.length > 0 && n === keys.length}
        indeterminate={n > 0 && n < keys.length}
        disabled={disabled || keys.length === 0}
        title={extra?.title}
        onChange={(on) => set(keys, on)}
      />
    )
  }
  const item = (p: PermissionNode) => (
    <span key={p.key} className={diff(p.key) ? 'w-perm__item is-diff' : 'w-perm__item'}>
      <Checkbox
        label={p.ownerOnly ? `${p.short} (chỉ Chủ cửa hàng)` : p.short}
        checked={value.has(p.key)}
        disabled={disabled || p.ownerOnly}
        title={diff(p.key) ? `${p.label} — khác với vai trò` : p.label}
        onChange={(on) => set([p.key], on)}
      />
    </span>
  )

  if (tab === 'other')
    return (
      <div className="w-perm w-perm--other">
        {mine
          .flatMap((g) => g.permissions)
          .map((p) => (
            <div key={p.key} className="w-perm__other-row">
              {item({ ...p, short: p.label })}
            </div>
          ))}
      </div>
    )

  return (
    <div className="w-perm">
      <div className="w-perm__bar">
        <input
          className="k-input"
          placeholder="Tìm quyền (vd. hủy hóa đơn, giá vốn)"
          aria-label="Tìm quyền"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="k-muted">
          Đã chọn {allKeys.filter((k) => value.has(k)).length}/{allKeys.length} quyền
        </span>
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(secs.map((s) => s.key)))}>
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
          if (needle && !s.groups.some((g) => g.permissions.some((p) => hit(g, p)))) return null
          const keys = assignable(s.groups)
          const n = keys.filter((k) => value.has(k)).length
          const expanded = open.has(s.key) || !!needle
          const changed = s.groups.some((g) => g.permissions.some((p) => diff(p.key)))
          return (
            <section key={s.key} className="w-perm__section" data-testid={`perm-section-${s.key}`}>
              <div className="w-perm__section-head">
                <button
                  type="button"
                  className="w-perm__caret"
                  aria-label={expanded ? `Thu gọn ${s.label}` : `Mở ${s.label}`}
                  aria-expanded={expanded}
                  onClick={() => toggle(s.key)}
                >
                  {expanded ? '▾' : '▸'}
                </button>
                {box(keys, s.label)}
                <span className="w-perm__count">
                  {n}/{keys.length}
                </span>
                {changed && <span className="w-perm__tag">riêng</span>}
              </div>
              {expanded &&
                s.cards.map((c) => {
                  const groups = c.groups.filter((g) => g.permissions.some((p) => hit(g, p)))
                  if (!groups.length) return null
                  const cols = COLS.filter((col) =>
                    groups.some((g) => !g.flat && g.permissions.some((p) => p.column === col)),
                  )
                  return (
                    <div key={c.label} className="w-perm__card">
                      {s.cards.length > 1 && <div className="w-perm__card-title">{c.label}</div>}
                      <table className="w-perm__table">
                        {cols.length > 0 && (
                          <thead>
                            <tr>
                              <th className="w-perm__gcol">{box(assignable(groups), 'Chức năng')}</th>
                              {cols.map((col) => {
                                const ck = groups.flatMap((g) =>
                                  g.flat
                                    ? []
                                    : g.permissions
                                        .filter((p) => p.column === col && !p.ownerOnly)
                                        .map((p) => p.key),
                                )
                                const label =
                                  col === 'delete' && groups.every((g) => g.deleteLabel === 'Hủy')
                                    ? 'Hủy'
                                    : col === 'delete' && groups.some((g) => g.deleteLabel === 'Hủy')
                                      ? 'Xóa / Hủy'
                                      : COL_LABEL[col]
                                return <th key={col}>{box(ck, label)}</th>
                              })}
                            </tr>
                          </thead>
                        )}
                        <tbody>
                          {groups.map((g) => {
                            const gk = assignable([g])
                            const ps = g.permissions.filter((p) => hit(g, p))
                            const changedG = g.permissions.some((p) => diff(p.key))
                            const head = (
                              <td className="w-perm__gcol">
                                {box(gk, g.label, { title: g.hint })}
                                {changedG && <span className="w-perm__tag">riêng</span>}
                                {g.hint && <div className="w-perm__hint">{g.hint}</div>}
                              </td>
                            )
                            if (g.flat || cols.length === 0)
                              return (
                                <tr key={g.group} data-testid={`perm-group-${g.group}`}>
                                  {head}
                                  <td colSpan={Math.max(cols.length, 1)} className="w-perm__flat">
                                    {ps.map(item)}
                                  </td>
                                </tr>
                              )
                            return (
                              <tr key={g.group} data-testid={`perm-group-${g.group}`}>
                                {head}
                                {cols.map((col) => (
                                  <td key={col}>
                                    <div className="w-perm__cell">
                                      {ps.filter((p) => p.column === col).map(item)}
                                    </div>
                                  </td>
                                ))}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                })}
            </section>
          )
        })}
      </div>
    </div>
  )
}
