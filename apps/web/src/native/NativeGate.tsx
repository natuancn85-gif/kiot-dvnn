import { type ReactNode, useState } from 'react'
import { isNativeApp, serverBase } from '@kiot/api-client'
import { ServerSetupPage } from './ServerSetup'

/** App điện thoại chưa có địa chỉ cửa hàng (hoặc người dùng bấm "Đổi địa chỉ cửa hàng") → hỏi địa chỉ trước (CR-052). */
export function NativeGate({ children }: { children: ReactNode }) {
  const [ask] = useState(
    () => isNativeApp() && (!serverBase() || new URLSearchParams(window.location.search).has('doi-dia-chi')),
  )
  if (!ask) return <>{children}</>
  // Client API đọc địa chỉ lúc tải trang → tải lại để dùng địa chỉ mới.
  return <ServerSetupPage onDone={() => window.location.replace('/')} />
}
