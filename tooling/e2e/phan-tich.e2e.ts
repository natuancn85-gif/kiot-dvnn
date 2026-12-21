/** KV-039: trang Phân tích kinh doanh mở được, có thẻ tổng và dòng so với kỳ trước. */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('phân tích kinh doanh: thẻ tổng, kỳ so sánh', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  await page.goto('/reports/analysis')
  await expect(page.getByRole('heading', { name: 'Phân tích kinh doanh' })).toBeVisible()
  await expect(page.getByText(/So với kỳ trước: \d{2}\/\d{2}\/\d{4}/)).toBeVisible()
  const sums = page.getByTestId('analysis-sums')
  await expect(sums).toContainText('Doanh thu thuần')
  await expect(sums).toContainText('Trung bình mỗi hóa đơn')
  await expect(sums).toContainText('Lợi nhuận gộp')
  if (process.env.SHOT) await page.waitForTimeout(1500)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true })
})
