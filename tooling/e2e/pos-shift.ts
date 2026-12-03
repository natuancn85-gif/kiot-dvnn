/**
 * S16: máy bán yêu cầu mở ca (thiết lập shift_required — mặc định tắt từ 03/12, prepare.ts bật cho CSDL e2e). Sau khi đăng nhập: nếu hiện hộp "Mở ca làm việc"
 * → nhập tiền đầu ca và mở; ca đang mở sẵn (lần chạy trước) → bỏ qua.
 */
import { type Page, expect } from '@playwright/test'

export async function ensureShiftOpen(page: Page, openingCash = '500000') {
  const dialog = page.getByRole('dialog', { name: 'Mở ca làm việc' })
  const closeBtn = page.getByRole('button', { name: /^Kết ca \(/ })
  await expect(dialog.or(closeBtn)).toBeVisible({ timeout: 30_000 })
  if (await dialog.isVisible()) {
    await dialog.getByLabel('Tiền mặt đầu ca').fill(openingCash)
    await dialog.getByRole('button', { name: 'Mở ca' }).click()
    await expect(closeBtn).toBeVisible()
  }
}

/** KV01: máy bán tự đăng ký khi vào bán hàng → đọc mã máy (M…) của phiên đang mở trên trang. */
export async function posDeviceCode(
  page: Page,
  call: (method: 'GET', path: string) => Promise<{ items: { id: string; code: string }[] }>,
): Promise<string> {
  const id = await page.evaluate(() => localStorage.getItem('kiot.pos.device'))
  const d = (await call('GET', '/api/v1/platform/devices')).items.find((x) => x.id === id)
  if (!d) throw new Error(`Không thấy máy bán ${id}`)
  return d.code
}
