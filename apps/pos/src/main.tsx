import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { askPersistentStorage, backupQueue, restoreQueue, watchQueue } from './native-store'

// Giữ chắc hóa đơn offline (CR-052): xin lưu lâu dài, khôi phục bản sao trong app (nếu IndexedDB bị mất), theo dõi hàng đợi.
void askPersistentStorage()
watchQueue()
void restoreQueue()
  .catch(() => 0)
  .then(() => backupQueue())
try {
  localStorage.setItem('kiot.app.last', 'pos')
} catch {
  /* bỏ qua */
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
