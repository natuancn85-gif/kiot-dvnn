/** Vòng 5 (KV-027): trang quản lý mở máy bán kèm `sua=<hóa đơn>` / `chep=<hóa đơn>` → giữ lại cho màn bán mở thành giỏ. */
export const OPEN_KEY = 'kiot.pos.openInvoice'
export function keepOpenRequest(p: URLSearchParams) {
  const sua = p.get('sua')
  const chep = p.get('chep')
  const id = sua ?? chep
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return
  try {
    sessionStorage.setItem(OPEN_KEY, JSON.stringify({ kind: sua ? 'edit' : 'copy', id }))
  } catch {
    /* bỏ qua */
  }
}

/** Lấy (1 lần) yêu cầu mở hóa đơn đang chờ. */
export function takeOpenRequest(): { kind: 'edit' | 'copy'; id: string } | null {
  try {
    const v = sessionStorage.getItem(OPEN_KEY)
    if (!v) return null
    sessionStorage.removeItem(OPEN_KEY)
    return JSON.parse(v) as { kind: 'edit' | 'copy'; id: string }
  } catch {
    return null
  }
}
