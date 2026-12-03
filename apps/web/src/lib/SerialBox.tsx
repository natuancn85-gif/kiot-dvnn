import { useState } from 'react'

/**
 * CR-035: ô nhập Serial/IMEI dưới dòng hàng (như KiotViet) — bản cho trang quản lý (máy bán: apps/pos/src/SerialBox.tsx): gõ / quét rồi Enter để thêm, ✕ để bỏ.
 * Không phân biệt hoa thường khi kiểm trùng (máy chủ cũng so như vậy).
 */
export function SerialBox({
  serials,
  onChange,
  label,
  onDone,
}: {
  serials: string[]
  onChange: (next: string[]) => void
  label: string
  /** Enter trên ô trống (đã nhập xong) → quay về ô tìm hàng. */
  onDone?: () => void
}) {
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  const add = () => {
    const parts = text
      .split(/[,;\s]+/)
      .map((x) => x.trim())
      .filter(Boolean)
    if (!parts.length) return onDone?.()
    const seen = new Set(serials.map((x) => x.toUpperCase()))
    const next = [...serials]
    for (const x of parts) {
      if (seen.has(x.toUpperCase())) {
        setErr(`Serial ${x} đã có trong dòng`)
        continue
      }
      seen.add(x.toUpperCase())
      next.push(x)
    }
    onChange(next)
    setText('')
  }
  return (
    <div className="k-serials" data-serials>
      {serials.map((x) => (
        <span key={x} className="k-chip">
          {x}
          <button
            type="button"
            aria-label={`Bỏ serial ${x}`}
            tabIndex={-1}
            onClick={() => onChange(serials.filter((y) => y !== x))}
          >
            ✕
          </button>
        </span>
      ))}
      <input
        className="k-input"
        aria-label={label}
        placeholder="Nhập / quét Serial/IMEI rồi Enter"
        value={text}
        maxLength={200}
        onChange={(e) => {
          setText(e.target.value)
          setErr('')
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={() => text.trim() && add()}
      />
      {err && <div className="k-error-text">{err}</div>}
    </div>
  )
}
