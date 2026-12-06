/**
 * In qua trình duyệt (11 I5, phần GĐ1): mở hộp in bằng iframe ẩn. Chrome chạy `--kiosk-printing` → in thẳng máy in mặc định,
 * không hỏi (xem docs/huong-dan/in-an.md). Mở ngăn kéo tiền: máy in hóa đơn tự mở khi in (cài trong driver), hoặc
 * gửi lệnh ESC/POS qua cổng USB-Serial (Web Serial — Chrome / Edge) nếu máy in hỗ trợ.
 */
export function printHtml(html: string): void {
  const f = document.createElement('iframe')
  f.setAttribute('aria-hidden', 'true')
  // Rà bảo mật 04/12/2026: mẫu in do người dùng sửa → khung in KHÔNG cho chạy mã (không có allow-scripts), chỉ cho
  // trang cha ghi nội dung (allow-same-origin) và mở hộp in (allow-modals). Mã trong mẫu không đọc được phiên đăng nhập.
  f.setAttribute('sandbox', 'allow-same-origin allow-modals')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(f)
  const doc = f.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    // Khung in lấy tiêu điểm để mở hộp in; in xong phải trả lại ô đang gõ, nếu không phím tắt bấm ngay sau đó
    // (vd. F9 sau "In tạm tính") rơi vào khung in và bị mất.
    const back = document.activeElement as HTMLElement | null
    try {
      f.contentWindow?.focus()
      f.contentWindow?.print()
    } finally {
      window.focus()
      if (back && back !== document.body && back.isConnected) back.focus({ preventScroll: true })
      setTimeout(() => f.remove(), 1000)
    }
  }, 50)
}

/** Lệnh ESC/POS mở ngăn kéo: ESC p m t1 t2 (chân 2, xung 50ms / 500ms). */
export const DRAWER_KICK = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa])

interface SerialPortLike {
  open(o: { baudRate: number }): Promise<void>
  close(): Promise<void>
  writable: { getWriter(): { write(b: Uint8Array): Promise<void>; releaseLock(): void } } | null
}
interface SerialLike {
  getPorts(): Promise<SerialPortLike[]>
  requestPort(): Promise<SerialPortLike>
}
const serial = (): SerialLike | undefined => (navigator as unknown as { serial?: SerialLike }).serial

export const cashDrawerSupported = (): boolean => typeof navigator !== 'undefined' && !!serial()

/**
 * Mở ngăn kéo tiền qua máy in nối cổng USB-Serial. Lần đầu trình duyệt hỏi chọn cổng (`choose = true`);
 * các lần sau dùng lại cổng đã cấp quyền. Trả false nếu trình duyệt không hỗ trợ / chưa chọn cổng.
 */
export async function openCashDrawer(choose = false, baudRate = 9600): Promise<boolean> {
  const s = serial()
  if (!s) return false
  let port = (await s.getPorts())[0]
  if (!port && choose) port = await s.requestPort()
  if (!port) return false
  await port.open({ baudRate })
  try {
    const w = port.writable?.getWriter()
    if (!w) return false
    await w.write(DRAWER_KICK)
    w.releaseLock()
    return true
  } finally {
    await port.close()
  }
}
