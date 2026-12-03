/**
 * Ô tìm hàng (F3) trên danh mục đệm — không chờ mạng, không trễ: máy quét mã vạch gõ nhanh + Enter → thêm ngay.
 * Enter: khớp đúng mã / mã vạch → thêm; không thì lấy dòng đang chọn trong gợi ý. Biến thể (cùng hàng cha) gom 1 ô.
 */
import { useMemo, useRef, useState } from 'react'
import { formatMoney, formatQty } from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import type { Catalog, PosProduct } from './catalog'

interface Hit {
  key: string
  product: PosProduct
  /** > 1 → ô gom các biến thể, chọn tiếp. */
  variants: PosProduct[]
}

export function ProductBox({
  catalog,
  priceOf,
  onPick,
  onNotFound,
  pinned,
  onTogglePin,
  stockOf,
  onCreate,
  id = 'p-search',
}: {
  catalog: Catalog | null
  priceOf: (p: PosProduct) => string
  /** Tồn đệm theo đơn vị của hàng (KV-005); null = không quản lý tồn (dịch vụ, combo). */
  stockOf?: (p: PosProduct) => string | null
  onPick: (p: PosProduct) => void
  onNotFound: (q: string) => void
  pinned: string[]
  onTogglePin: (id: string) => void
  /** KV-006: dòng "+ Thêm mới hàng hóa" trong gợi ý (có quyền tạo hàng + có mạng); nhận chữ đang gõ. */
  onCreate?: (q: string) => void
  id?: string
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const [variantsOf, setVariantsOf] = useState<PosProduct[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const hits: Hit[] = useMemo(() => {
    if (!catalog || !q.trim()) return []
    const out: Hit[] = []
    const groups = new Map<string, Hit>()
    for (const p of catalog.search(q, 40)) {
      if (p.masterProductId && !catalog.lookup(q)) {
        const g = groups.get(p.masterProductId)
        if (g) {
          g.variants.push(p)
          continue
        }
        const h: Hit = { key: `g:${p.masterProductId}`, product: p, variants: [p] }
        groups.set(p.masterProductId, h)
        out.push(h)
      } else out.push({ key: p.id, product: p, variants: [p] })
    }
    return out.slice(0, 20)
  }, [catalog, q])

  const take = (h: Hit) => {
    if (h.variants.length > 1) {
      setVariantsOf(h.variants)
      return
    }
    onPick(h.product)
    setQ('')
    setOpen(false)
  }
  return (
    <div className="k-suggest p-search-box" id={id}>
      <input
        ref={input}
        className="k-input"
        style={{ width: '100%' }}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-label="Tìm hàng"
        placeholder={catalog ? 'Tìm hàng (F3) — mã, tên, mã vạch' : 'Đang tải danh mục…'}
        disabled={!catalog}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setIdx(0)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIdx((i) => Math.min(i + 1, hits.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIdx((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const term = q.trim()
            if (!term || !catalog) return
            const exact = catalog.lookup(term)
            if (exact) {
              onPick(exact)
              setQ('')
              setOpen(false)
            } else if (hits[idx]) take(hits[idx]!)
            else onNotFound(term)
          } else if (e.key === 'Escape') {
            setOpen(false)
            setQ('')
          }
        }}
      />
      {open && q.trim() !== '' && (hits.length > 0 || onCreate) && (
        <div className="k-suggest__list" role="listbox">
          {onCreate && (
            <div
              role="option"
              aria-selected={false}
              className="k-suggest__item p-hit--new"
              onMouseDown={(e) => {
                e.preventDefault()
                onCreate(q.trim())
                setQ('')
                setOpen(false)
              }}
            >
              + Thêm mới hàng hóa
            </div>
          )}
          {hits.map((h, i) => (
            <div
              key={h.key}
              role="option"
              aria-selected={i === idx}
              className={'k-suggest__item' + (i === idx ? ' k-suggest__item--active' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                take(h)
              }}
            >
              <div className="p-hit">
                {h.product.imageUrl ? (
                  <img className="p-hit__img" src={h.product.imageUrl} alt="" loading="lazy" />
                ) : (
                  <span className="p-hit__img" aria-hidden />
                )}
                <span className="p-hit__code">{h.product.code}</span>
                <span className="p-hit__name">
                  {h.variants.length > 1
                    ? `${h.product.name} — ${h.variants.length} biến thể`
                    : h.product.fullName}
                  {h.product.unitName ? <span className="k-muted"> · {h.product.unitName}</span> : null}
                </span>
                <span className="p-hit__price">
                  {h.variants.length > 1 ? '' : formatMoney(priceOf(h.product))}
                </span>
                <HitStock
                  qty={
                    !stockOf
                      ? null
                      : h.variants.length > 1
                        ? sumStock(h.variants.map(stockOf))
                        : stockOf(h.product)
                  }
                />
                <button
                  type="button"
                  className="p-pin"
                  aria-label={pinned.includes(h.product.id) ? 'Bỏ ghim' : 'Ghim hàng'}
                  title={pinned.includes(h.product.id) ? 'Bỏ ghim' : 'Ghim hàng hay bán'}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    onTogglePin(h.product.id)
                  }}
                >
                  {pinned.includes(h.product.id) ? '★' : '☆'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {variantsOf && (
        <div
          className="k-modal-back"
          onMouseDown={(e) => e.target === e.currentTarget && setVariantsOf(null)}
        >
          <div className="k-modal" role="dialog" aria-label="Chọn biến thể">
            <div className="k-modal__head">
              <span>Chọn biến thể</span>
              <button
                className="k-btn k-btn--ghost k-btn--sm"
                onClick={() => setVariantsOf(null)}
                aria-label="Đóng"
              >
                ✕
              </button>
            </div>
            <div className="k-modal__body p-variants">
              {variantsOf.map((v) => (
                <button
                  key={v.id}
                  className="k-btn"
                  autoFocus={v === variantsOf[0]}
                  onClick={() => {
                    onPick(v)
                    setVariantsOf(null)
                    setQ('')
                    input.current?.focus()
                  }}
                >
                  {v.fullName} — {formatMoney(priceOf(v))}
                  {stockOf && stockOf(v) !== null ? ` · Tồn: ${formatQty(stockOf(v)!)}` : ''}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function sumStock(xs: (string | null)[]): string | null {
  const v = xs.filter((x): x is string => x !== null)
  return v.length ? v.reduce((t, x) => t.plus(x), toD(0)).toString() : null
}

/** "Tồn: x" trên gợi ý (KV-005) — hết hàng tô đỏ để thu ngân biết trước khi thêm. */
function HitStock({ qty }: { qty: string | null }) {
  if (qty === null) return <span className="p-hit__stock" />
  const out = !toD(qty).gt(0)
  return (
    <span className={'p-hit__stock' + (out ? ' p-hit__stock--out' : '')} data-testid="hit-stock">
      Tồn: {formatQty(qty)}
    </span>
  )
}
