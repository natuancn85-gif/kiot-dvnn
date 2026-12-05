/**
 * Bảng danh sách dùng chung: chọn cột (nhớ theo bảng), phân trang con trỏ ("Xem thêm"), xuất file Excel (CSV UTF-8),
 * chọn dòng. Lọc đặt ở thanh công cụ phía trên (children).
 */
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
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

/**
 * Bảng danh sách vừa khung màn hình (chủ dự án 05/12 — như KiotViet): tiêu đề trang, ô lọc, dòng tiêu đề cột và chân bảng
 * đứng yên, chỉ các dòng cuộn. Đo khoảng cách từ đầu trang tới bảng rồi gán `--k-fit-top`; CSS `.k-table-wrap--fit` giới hạn
 * chiều cao = phần màn hình còn lại (tối thiểu 20rem — màn nhỏ / nhiều thẻ phía trên thì trang cuộn như cũ). Bảng trong hộp
 * thoại giữ nguyên.
 */
export function useFitTable(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current
    if (!el || typeof window === 'undefined' || el.closest('.k-modal')) return
    el.classList.add('k-table-wrap--fit')
    let raf = 0
    const measure = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const top = el.getBoundingClientRect().top + window.scrollY
        el.style.setProperty('--k-fit-top', `${Math.max(0, top)}px`)
        // Dòng tổng (sums) đứng yên ngay dưới dòng tiêu đề cột.
        const head = el.querySelector('thead')
        if (head) el.style.setProperty('--k-fit-head', `${head.getBoundingClientRect().height}px`)
      })
    }
    measure()
    window.addEventListener('resize', measure)
    // Ô lọc xuống dòng, thẻ tổng tải xong… làm bảng dời xuống → đo lại.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    const page = el.closest('.k-page') ?? el.parentElement
    if (ro && page) ro.observe(page)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', measure)
      ro?.disconnect()
      el.classList.remove('k-table-wrap--fit')
    }
  }, [ref])
}

const LS = (id: string) => `k.table.${id}.cols`
const LS_SIZE = 'k.table.pageSize'
/** KV-040: số dòng mỗi trang như KiotViet. */
export const PAGE_SIZES = [15, 20, 30, 50, 100] as const

function loadSize(): number {
  try {
    const n = Number(typeof localStorage !== 'undefined' ? localStorage.getItem(LS_SIZE) : null)
    if ((PAGE_SIZES as readonly number[]).includes(n)) return n
  } catch {
    /* bỏ qua */
  }
  return 50
}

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

/** Ngày / ngày giờ dạng "22:24 04/12/2026" hoặc "04/12/2026": không bẻ thành 2 dòng. */
const DATE_TEXT = /^(\d{1,2}:\d{2}(:\d{2})? )?\d{2}\/\d{2}\/\d{4}( \d{1,2}:\d{2}(:\d{2})?)?$/
function Cell<T>({ c, r }: { c: Column<T>; r: T }) {
  const v = c.render ? c.render(r) : cellText(c, r)
  const cls =
    c.align === 'right' ? 'k-num' : typeof v === 'string' && DATE_TEXT.test(v) ? 'k-nowrap' : undefined
  return <td className={cls}>{v}</td>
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
  const wrapRef = useRef<HTMLDivElement>(null)
  useFitTable(wrapRef)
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
  // KV-040: chia trang trên các dòng đã tải; tới trang chưa tải thì tự tải thêm (con trỏ), không mất bộ lọc.
  const [size, setSize] = useState(loadSize)
  const [pg, setPg] = useState(0)
  const [toLast, setToLast] = useState(false)
  const first = p.rows[0] ? p.rowKey(p.rows[0]) : ''
  const prev = useRef({ len: 0, first: '' })
  useEffect(() => {
    // Danh sách tải lại (đổi bộ lọc / sắp xếp) → về trang đầu.
    if (p.rows.length < prev.current.len || first !== prev.current.first) setPg(0)
    prev.current = { len: p.rows.length, first }
  }, [p.rows.length, first])
  const known = p.hasMore ? Math.max(p.total ?? 0, p.rows.length + 1) : p.rows.length
  const pages = Math.max(1, Math.ceil(known / size))
  useEffect(() => {
    if (p.loading || !p.hasMore || !p.onLoadMore) return
    if (toLast || (pg + 1) * size > p.rows.length) p.onLoadMore()
  }, [pg, size, toLast, p.rows.length, p.hasMore, p.loading])
  useEffect(() => {
    if (toLast && !p.hasMore && !p.loading) {
      setToLast(false)
      setPg(Math.max(0, Math.ceil(p.rows.length / size) - 1))
    }
  }, [toLast, p.hasMore, p.loading, p.rows.length, size])
  const shown = p.rows.slice(pg * size, (pg + 1) * size)
  const sel = new Set(p.selected ?? [])
  const allKeys = shown.map(p.rowKey)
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
      <div className="k-table-wrap" ref={wrapRef}>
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
                    style={{ width: typeof c.width === 'number' ? `${c.width / 14}rem` : c.width }}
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
            {/* CR-044 (thử 100 lần — màn hình 7): lần tải đầu hiện khung bảng mờ thay vì nền trống + vòng xoay. */}
            {p.loading &&
              p.rows.length === 0 &&
              Array.from({ length: 6 }, (_, i) => (
                <tr key={`skel-${i}`} className="k-row--skel" aria-hidden="true">
                  {p.selectable && <td />}
                  {visible.map((c) => (
                    <td key={c.key}>
                      <span className="k-skel" />
                    </td>
                  ))}
                </tr>
              ))}
            {shown.map((r) => {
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
                    <Cell key={c.key} c={c} r={r} />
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
          {(pages > 1 || pg > 0) && (
            <span className="k-pager" data-testid="pager">
              <Button size="sm" aria-label="Trang đầu" disabled={pg === 0} onClick={() => setPg(0)}>
                «
              </Button>
              <Button size="sm" aria-label="Trang trước" disabled={pg === 0} onClick={() => setPg(pg - 1)}>
                ‹
              </Button>
              <span data-testid="page-info">
                {shown.length ? `${pg * size + 1} – ${pg * size + shown.length}` : '0'} trong{' '}
                {p.hasMore ? (p.total ?? `${p.rows.length}+`) : p.rows.length}
              </span>
              <Button
                size="sm"
                aria-label="Trang sau"
                disabled={pg + 1 >= pages}
                onClick={() => setPg(pg + 1)}
              >
                ›
              </Button>
              <Button
                size="sm"
                aria-label="Trang cuối"
                disabled={pg + 1 >= pages}
                onClick={() => (p.hasMore ? setToLast(true) : setPg(pages - 1))}
              >
                »
              </Button>
            </span>
          )}
          <select
            className="k-select"
            aria-label="Số dòng mỗi trang"
            value={size}
            onChange={(e) => {
              const n = Number(e.target.value)
              setSize(n)
              setPg(0)
              try {
                localStorage.setItem(LS_SIZE, String(n))
              } catch {
                /* bỏ qua */
              }
            }}
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n} dòng / trang
              </option>
            ))}
          </select>
          {p.loading && <Spinner />}
        </div>
      </div>
    </div>
  )
}
