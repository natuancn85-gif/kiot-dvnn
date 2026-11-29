/** Ô tìm kiếm có gợi ý (tìm hàng, khách, NCC…): gõ → chờ 250ms → gọi load(q); ↑↓ chọn, Enter lấy, Esc đóng. */
import { type ReactNode, useEffect, useRef, useState } from 'react'

export function SearchSuggest<T>({
  load,
  onPick,
  renderItem,
  itemKey,
  placeholder,
  minChars = 1,
  autoFocus,
  ariaLabel,
  clearOnPick = true,
}: {
  load: (q: string) => Promise<T[]>
  onPick: (item: T) => void
  renderItem: (item: T) => ReactNode
  itemKey: (item: T) => string
  placeholder?: string
  minChars?: number
  autoFocus?: boolean
  ariaLabel?: string
  clearOnPick?: boolean
}) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<T[]>([])
  const [open, setOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const seq = useRef(0)
  useEffect(() => {
    if (q.trim().length < minChars) {
      setItems([])
      return
    }
    const my = ++seq.current
    const t = setTimeout(async () => {
      try {
        const r = await load(q.trim())
        if (my === seq.current) {
          setItems(r)
          setIdx(0)
          setOpen(true)
        }
      } catch {
        if (my === seq.current) setItems([])
      }
    }, 250)
    return () => clearTimeout(t)
  }, [q, load, minChars])
  const pick = (it: T) => {
    onPick(it)
    setOpen(false)
    if (clearOnPick) setQ('')
  }
  return (
    <div className="k-suggest">
      <input
        className="k-input"
        style={{ width: '100%' }}
        role="combobox"
        aria-expanded={open}
        aria-label={ariaLabel ?? placeholder}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIdx((i) => Math.min(i + 1, items.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIdx((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter' && open && items[idx]) {
            e.preventDefault()
            pick(items[idx]!)
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {open && items.length > 0 && (
        <ul className="k-suggest__list" role="listbox">
          {items.map((it, i) => (
            <li
              key={itemKey(it)}
              role="option"
              aria-selected={i === idx}
              className="k-suggest__item"
              onMouseDown={(e) => {
                e.preventDefault()
                pick(it)
              }}
              onMouseEnter={() => setIdx(i)}
            >
              {renderItem(it)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
