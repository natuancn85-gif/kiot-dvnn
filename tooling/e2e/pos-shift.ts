/**
 * S16: máy bán yêu cầu mở ca (thiết lập shift_required, mặc định bật). Sau khi đăng nhập: nếu hiện hộp "Mở ca làm việc"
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
