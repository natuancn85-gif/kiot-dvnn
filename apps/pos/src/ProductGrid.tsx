/**
 * KV-004 (đối chiếu KiotViet): lưới hàng hóa của chế độ Bán thường — lọc nhóm, phân trang (không giới hạn 120 hàng),
 * đổi kiểu xem ô / danh sách. Hàng ghim lên đầu. Có ảnh (products.image_url) → hiện ảnh, chưa có → chữ cái đầu.
 */
import { useEffect, useMemo, useState } from 'react'
import { formatMoney, formatQty } from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import type { Catalog, PosProduct } from './catalog'

const PAGE = { tile: 30, list: 20 }
const ls = (k: string, d: string) => {
  try {
    return localStorage.getItem(`kiot.pos.${k}`) ?? d
  } catch {
    return d
  }
}

export function ProductGrid({
  catalog,
  pinned,
  priceOf,
  stockOf,
  onPick,
}: {
  catalog: Catalog
  pinned: string[]
  priceOf: (p: PosProduct) => string
  stockOf: (p: PosProduct) => string | null
  onPick: (p: PosProduct) => void
}) {
  const [category, setCategory] = useState('')
  const [view, setView] = useState<'tile' | 'list'>(ls('gridView', 'tile') === 'list' ? 'list' : 'tile')
  const [page, setPage] = useState(0)
  const all = useMemo(
    () =>
      [...catalog.products.values()]
        .filter((p) => p.sellable && (!category || p.categoryId === category))
        .sort(
          (a, b) =>
            (pinned.includes(b.id) ? 1 : 0) - (pinned.includes(a.id) ? 1 : 0) ||
            a.name.localeCompare(b.name, 'vi'),
        ),
    [catalog, category, pinned],
  )
  const size = PAGE[view]
  const pages = Math.max(1, ((all.length + size - 1) / size) | 0)
  useEffect(() => setPage(0), [category, view])
  const cur = Math.min(page, pages - 1)
  const items = all.slice(cur * size, cur * size + size)
  return (
    <div className="p-grid" aria-label="Lưới hàng hóa">
      <div className="p-grid__bar">
        <select
          className="k-input"
          aria-label="Nhóm hàng"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Tất cả nhóm hàng</option>
          {catalog.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          className="k-btn k-btn--sm"
          aria-label={view === 'tile' ? 'Xem dạng danh sách' : 'Xem dạng ô'}
          title={view === 'tile' ? 'Xem dạng danh sách' : 'Xem dạng ô'}
          onClick={() => {
            const v = view === 'tile' ? 'list' : 'tile'
            setView(v)
            try {
              localStorage.setItem('kiot.pos.gridView', v)
            } catch {
              /* bỏ qua */
            }
          }}
        >
          {view === 'tile' ? '☰' : '▦'}
        </button>
      </div>
      <div className={view === 'tile' ? 'p-tiles' : 'p-tilelist'}>
        {items.map((p) => {
          const st = stockOf(p)
          return (
            <button
              key={p.id}
              className="p-tile"
              onClick={() => onPick(p)}
              title={`${p.code} · ${p.fullName}`}
            >
              {p.imageUrl ? (
                <img
                  className={view === 'tile' ? 'p-tile__img' : 'p-tile__thumb'}
                  src={p.imageUrl}
                  alt=""
                  loading="lazy"
                />
              ) : (
                view === 'tile' && (
                  <span className="p-tile__img" aria-hidden>
                    {p.name.trim().charAt(0).toUpperCase()}
                  </span>
                )
              )}
              <span className="p-tile__name">
                {pinned.includes(p.id) ? '★ ' : ''}
                {p.fullName}
              </span>
              <span className="p-tile__foot">
                <b>{formatMoney(priceOf(p))}</b>
                {st !== null && (
                  <small className={toD(st).gt(0) ? 'k-muted' : 'p-hit__stock--out'}>
                    Tồn {formatQty(st)}
                  </small>
                )}
              </span>
            </button>
          )
        })}
        {!items.length && <div className="k-muted">Không có hàng</div>}
      </div>
      <div className="p-grid__pager">
        <button
          className="k-btn k-btn--sm"
          aria-label="Trang trước"
          disabled={cur === 0}
          onClick={() => setPage(cur - 1)}
        >
          ‹
        </button>
        <span>
          {cur + 1}/{pages}
        </span>
        <button
          className="k-btn k-btn--sm"
          aria-label="Trang sau"
          disabled={cur >= pages - 1}
          onClick={() => setPage(cur + 1)}
        >
          ›
        </button>
      </div>
    </div>
  )
}
