/**
 * KV01: đăng nhập trang quản lý vào thẳng chi nhánh (không còn trang "Chọn chi nhánh") → đổi chi nhánh bằng ô chọn
 * trên thanh trên.
 */
import { type Page, expect } from '@playwright/test'

export async function pickBranch(page: Page, name: RegExp) {
  const sel = page.getByLabel('Chi nhánh đang làm việc')
  await expect(sel).toBeVisible({ timeout: 30_000 })
  const labels = await sel.locator('option').allTextContents()
  const label = labels.find((l) => name.test(l))
  if (!label) throw new Error(`Không có chi nhánh ${name}`)
  const cur = await sel.evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex]?.textContent ?? '')
  if (cur !== label) await sel.selectOption({ label })
  await expect(sel.locator('option:checked')).toHaveText(label)
}
