/** Tải danh sách phân trang con trỏ: reload khi bộ lọc đổi, "Xem thêm" nối trang. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Page } from '@kiot/api-client'

export function usePage<T>(load: (cursor?: string) => Promise<Page<T>>, deps: unknown[]) {
  const [rows, setRows] = useState<T[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const seq = useRef(0)
  const run = useCallback(
    async (more: boolean) => {
      const my = ++seq.current
      setLoading(true)
      setError(null)
      try {
        const p = await load(more ? (cursor ?? undefined) : undefined)
        if (my !== seq.current) return
        setRows((r) => (more ? [...r, ...p.items] : p.items))
        setCursor(p.nextCursor)
      } catch (e) {
        if (my === seq.current) setError(e)
      } finally {
        if (my === seq.current) setLoading(false)
      }
    },
    [load, cursor],
  )
  useEffect(() => {
    void run(false)
  }, deps)
  return {
    rows,
    setRows,
    loading,
    error,
    hasMore: !!cursor,
    loadMore: () => run(true),
    reload: () => run(false),
  }
}
