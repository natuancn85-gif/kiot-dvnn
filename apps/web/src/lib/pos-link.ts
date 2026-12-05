/** Mở màn hình bán hàng từ trang quản lý (KV01) — tách khỏi Shell để màn hóa đơn dùng chung (vòng 5). */
import { useEffect, useState } from 'react'
import { isNativeApp } from '@kiot/api-client'
import { api } from './api'

/**
 * Địa chỉ màn hình bán hàng cho nút "Bán hàng": /cau-hinh.json (máy chủ ghi khi chạy thật — S21) → VITE_POS_URL (dev / Codespaces)
 * → chạy thật trong mạng nội bộ: cùng máy, cổng bán hàng = cổng quản lý + 1 (8080 → 8081) → Codespaces "…-5173." → "…-5174."
 * → dev: cùng máy, cổng 5174.
 */
export function guessPosUrl(
  loc: Pick<Location, 'protocol' | 'hostname' | 'port'> = window.location,
  env: string | undefined = import.meta.env.VITE_POS_URL,
): string {
  // App điện thoại (CR-052): màn hình bán hàng nằm sẵn trong app — app-shell chuyển `/pos/#…` sang trang bán hàng.
  if (isNativeApp()) return '/pos'
  if (env) return env
  const { protocol, hostname, port } = loc
  if (port === '8080' || port === '8090') return `${protocol}//${hostname}:${Number.parseInt(port, 10) + 1}`
  if (/-5173\./.test(hostname)) return `${protocol}//${hostname.replace(/-5173\./, '-5174.')}`
  return `${protocol}//${hostname}:5174`
}

export function usePosUrl(): string {
  const [url, setUrl] = useState(() => guessPosUrl())
  useEffect(() => {
    let stop = false
    if (isNativeApp()) return
    fetch('/cau-hinh.json', { cache: 'no-cache' })
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null))
      .then((c: { posUrl?: string } | null) => {
        if (!stop && c?.posUrl) setUrl(c.posUrl)
      })
      .catch(() => {})
    return () => {
      stop = true
    }
  }, [])
  return url
}

/**
 * Mở màn hình bán hàng ở thẻ mới, giữ nguyên tài khoản đang đăng nhập (KV01): xin vé 60 giây rồi gửi kèm địa chỉ
 * (phần sau dấu #, không đi qua máy chủ). Máy bán đổi vé lấy phiên riêng — không gõ lại mật khẩu, không cần mã máy.
 */
export async function openPos(base: string, branchId: string, extra: Record<string, string> = {}) {
  // App điện thoại: không có thẻ mới — mở màn hình bán hàng ngay trong app.
  const w = isNativeApp() ? null : window.open('', '_blank')
  let url = base.replace(/\/+$/, '')
  // Vòng 5 (KV-027): `sua=<hóa đơn>` / `chep=<hóa đơn>` — máy bán mở hóa đơn đó thành giỏ để sửa / sao chép.
  const more = Object.entries(extra)
    .map(([k, v]) => `&${k}=${encodeURIComponent(v)}`)
    .join('')
  try {
    const { token } = await api.handoff()
    url += `/#vao=${encodeURIComponent(token)}&cn=${encodeURIComponent(branchId)}${more}`
  } catch {
    /* lỗi mạng → mở trang bán hàng thường (đăng nhập tay) */
    if (more) url += `/#${more.slice(1)}`
  }
  if (w) w.location.href = url
  else window.location.href = url
}

/** Vào thẳng màn hình bán hàng ở thẻ đang mở (nút "Bán hàng" trên trang đăng nhập — KV-074). */
export async function goPos(base: string, branchId: string) {
  let url = base.replace(/\/+$/, '')
  try {
    const { token } = await api.handoff()
    url += `/#vao=${encodeURIComponent(token)}&cn=${encodeURIComponent(branchId)}`
  } catch {
    /* lỗi mạng → trang bán hàng thường (đăng nhập tay) */
  }
  window.location.href = url
}
