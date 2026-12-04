/** Bộ giao diện dùng chung web + POS (S06). Mọi ô tiền / SL / giá dùng MoneyInput / QtyInput / PriceInput. */
// Font đóng gói sẵn (không tải từ Google) — máy bán vẫn hiển thị đúng khi mất mạng.
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/lora/500-italic.css'
import '@fontsource/lora/600.css'
import './styles.css'

export * from './basic'
export * from './inputs'
export * from './format'
export * from './errors'
export * from './toast'
export * from './table'
export * from './date-range'
export * from './date-picker'
export * from './search'
export * from './document'
export * from './hotkeys'
export * from './print'
export * from './multi-select'

/** @deprecated S02 — giữ cho trang cũ. */
export function AppTitle({ text }: { text: string }) {
  return <h1 style={{ margin: 0 }}>{text}</h1>
}
