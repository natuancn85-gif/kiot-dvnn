/** Bộ giao diện dùng chung web + POS (S06). Mọi ô tiền / SL / giá dùng MoneyInput / QtyInput / PriceInput. */
import './styles.css'

export * from './basic'
export * from './inputs'
export * from './format'
export * from './errors'
export * from './toast'
export * from './table'
export * from './date-range'
export * from './search'
export * from './document'
export * from './hotkeys'
export * from './print'

/** @deprecated S02 — giữ cho trang cũ. */
export function AppTitle({ text }: { text: string }) {
  return <h1 style={{ margin: 0 }}>{text}</h1>
}
