import { useEffect, useState } from 'react'
import { AppTitle } from '@kiot/ui'

/** Trang trống (S02). Màn hình thật làm từ S06. */
export function App() {
  const [health, setHealth] = useState<string>('đang kiểm tra…')
  useEffect(() => {
    fetch('/health')
      .then((r) => r.json())
      .then((j: { status: string }) => setHealth(j.status === 'ok' ? 'máy chủ OK' : 'máy chủ lỗi CSDL'))
      .catch(() => setHealth('chưa kết nối được máy chủ'))
  }, [])
  return (
    <main style={{ padding: 24, fontFamily: 'system-ui' }}>
      <AppTitle text="Màn hình bán hàng" />
      <p>Trạng thái: {health}</p>
    </main>
  )
}
