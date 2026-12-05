import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ensurePersistentStorage } from './storage'

// TM1: giữ hàng đợi hóa đơn chờ gửi bền ngay khi mở máy bán.
void ensurePersistentStorage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
