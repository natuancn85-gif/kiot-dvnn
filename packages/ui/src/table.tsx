/**
 * Bảng danh sách dùng chung: chọn cột (nhớ theo bảng), phân trang con trỏ ("Xem thêm"), xuất file Excel (CSV UTF-8),
 * chọn dòng. Lọc đặt ở thanh công cụ phía trên (children).
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Button, EmptyState, Spinner } from './basic'

export interface Column<T> {
  key: string
  title: string
  render?: (row: T) => ReactNode
  /** Giá trị khi xuất file (mặc định: row[key]). */
  exportValue?: (row: T) => string
  align?: 'right'
  width?: number | string
  /** Ẩn mặc định (bật lại ở "Chọn cột"). */
  hidden?: boolean
  /** Bấm tiêu đề cột để sắp xếp (vòng 5 — KV-020); bảng gọi `onSort`. */
  sortable?: boolean
}

export interface DataTableProps<T> {
  id: string
  columns: Column<T>[]
  rows: T[]
  rowKey: (row: T) => string
  loading?: boolean
  hasMore?: boolean
  onLoadMore?: () => void
  onRowClick?: (row: T) => void
  selectable?: boolean
  selected?: string[]
  onSelect?: (keys: string[]) => void
  exportName?: string
  toolbar?: ReactNode
  empty?: ReactNode
  /** KV-021: tổng số dòng theo bộ lọc (máy chủ đếm) — chân bảng hiện "N / tổng". */
  total?: number
  /** KV-021: dòng tổng đầu bảng (giống KiotViet) — giá trị theo `key` của cột. */
  sums?: Partial<Record<string, ReactNode>>
  /** KV-020: cột đang sắp xếp. */
  sort?: { key: string; dir: 'asc' | 'desc' }
  onSort?: (s: { key: string; dir: 'asc' | 'desc' }) => void
}

const LS = (id: string) => `k.table.${id}.cols`

function loadHidden(id: string, cols: Column<unknown>[]): Set<string> {
  try {
    const s = typeof localStorage !== 'undefined' ? localStorage.getItem(LS(id)) : null
    if (s) return new Set(JSON.parse(s) as string[])
  } catch {
    /* bỏ qua */
  }
  return new Set(cols.filter((c) => c.hidden).map((c) => c.key))
}

const cellText = <T,>(c: Column<T>, r: T): string => {
  if (c.exportValue) return c.exportValue(r)
  const v = (r as Record<string, unknown>)[c.key]
  return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
}

/** CSV có BOM để Excel mở đúng tiếng Việt; dấu phân cách ",". */
export function toCsv<T>(columns: Column<T>[], rows: T[]): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const lines = [
    columns.map((c) => esc(c.title)).join(','),
    ...rows.map((r) => columns.map((c) => esc(cellText(c, r))).join(',')),
  ]
  return '﻿' + lines.join('\r\n')
}

export function downloadText(name: string, text: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DataTable<T>(p: DataTableProps<T>) {
  const [hidden, setHidden] = useState<Set<string>>(() => loadHidden(p.id, p.columns as Column<unknown>[]))
  const [chooser, setChooser] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    try {
      localStorage.setItem(LS(p.id), JSON.stringify([...hidden]))
    } catch {
      /* bỏ qua */
    }
  }, [hidden, p.id])
  useEffect(() => {
    if (!chooser) return
    const h = (e: MouseEvent) =>
      popRef.current && !popRef.current.contains(e.target as Node) && setChooser(false)
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [chooser])
  const visible = useMemo(() => p.columns.filter((c) => !hidden.has(c.key)), [p.columns, hidden])
  const sel = new Set(p.selected ?? [])
  const allKeys = p.rows.map(p.rowKey)
  const toggle = (k: string) => {
    const n = new Set(sel)
    if (n.has(k)) n.delete(k)
    else n.add(k)
    p.onSelect?.([...n])
  }
  return (
    <div>
      <div className="k-toolbar">
        {p.toolbar}
        <div style={{ flex: 1 }} />
        <div style={{ position: 'relative' }}>
          <Button size="sm" onClick={() => setChooser((x) => !x)} aria-haspopup="true">
            Chọn cột
          </Button>
          {chooser && (
            <div className="k-menu-pop" ref={popRef} style={{ right: 0 }} role="menu">
              {p.columns.map((c) => (
                <label key={c.key}>
                  <input
                    type="checkbox"
                    checked={!hidden.has(c.key)}
                    onChange={() => {
                      const n = new Set(hidden)
                      if (n.has(c.key)) n.delete(c.key)
                      else n.add(c.key)
                      setHidden(n)
                    }}
                  />
                  {c.title}
                </label>
              ))}
            </div>
          )}
        </div>
        {p.exportName && (
          <Button size="sm" onClick={() => downloadText(`${p.exportName}.csv`, toCsv(visible, p.rows))}>
            Xuất file
          </Button>
        )}
      </div>
      <div className="k-table-wrap">
        <table className="k-table">
          <thead>
            <tr>
              {p.selectable && (
                <th style={{ width: 32 }}>
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả"
                    checked={allKeys.length > 0 && allKeys.every((k) => sel.has(k))}
                    onChange={(e) => p.onSelect?.(e.target.checked ? allKeys : [])}
                  />
                </th>
              )}
              {visible.map((c) => {
                const on = p.sort?.key === c.key
                const canSort = c.sortable && p.onSort
                return (
                  <th
                    key={c.key}
                    className={
                      [c.align === 'right' ? 'k-num' : '', canSort ? 'k-th--sort' : '']
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    style={{ width: c.width }}
                    aria-sort={on ? (p.sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    onClick={
                      canSort
                        ? () => p.onSort!({ key: c.key, dir: on && p.sort!.dir === 'desc' ? 'asc' : 'desc' })
                        : undefined
                    }
                  >
                    {c.title}
                    {on && (p.sort!.dir === 'asc' ? ' ▲' : ' ▼')}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {p.sums && p.rows.length > 0 && (
              <tr className="k-row--sum" data-testid="sum-row">
                {p.selectable && <td />}
                {visible.map((c) => (
                  <td key={c.key} className={c.align === 'right' ? 'k-num' : undefined}>
                    {p.sums![c.key] ?? ''}
                  </td>
                ))}
              </tr>
            )}
            {p.rows.map((r) => {
              const k = p.rowKey(r)
              return (
                <tr
                  key={k}
                  className={p.onRowClick ? 'k-row--click' : undefined}
                  onClick={() => p.onRowClick?.(r)}
                >
                  {p.selectable && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label="Chọn dòng"
                        checked={sel.has(k)}
                        onChange={() => toggle(k)}
                      />
                    </td>
                  )}
                  {visible.map((c) => (
                    <td key={c.key} className={c.align === 'right' ? 'k-num' : undefined}>
                      {c.render ? c.render(r) : cellText(c, r)}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
        {!p.loading && p.rows.length === 0 && <EmptyState>{p.empty}</EmptyState>}
        <div className="k-table__foot">
          <span data-testid="row-count">
            {p.total !== undefined && p.total > p.rows.length
              ? `${p.rows.length} / ${p.total} dòng`
              : `${p.total ?? p.rows.length} dòng`}
          </span>
          {p.loading ? (
            <Spinner />
          ) : p.hasMore && p.onLoadMore ? (
            <Button size="sm" onClick={p.onLoadMore}>
              Xem thêm
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
