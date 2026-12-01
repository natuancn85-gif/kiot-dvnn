import { useEffect, useRef } from 'react'

/**
 * Phím tắt: { F2: fn, 'Ctrl+S': fn, F9: fn }. Phím F và tổ hợp Ctrl/Alt chạy cả khi đang gõ trong ô;
 * phím thường chỉ chạy khi không gõ chữ.
 */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true): void {
  const ref = useRef(map)
  ref.current = map
  useEffect(() => {
    if (!enabled) return
    const h = (e: KeyboardEvent) => {
      const combo = [
        e.ctrlKey || e.metaKey ? 'Ctrl' : '',
        e.altKey ? 'Alt' : '',
        e.shiftKey ? 'Shift' : '',
        e.key.length === 1 ? e.key.toUpperCase() : e.key,
      ]
        .filter(Boolean)
        .join('+')
      const fn = ref.current[combo]
      if (!fn) return
      const t = e.target as HTMLElement | null
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
      if (typing && !/^F\d+$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) return
      e.preventDefault()
      fn(e)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [enabled])
}
