/**
 * H12 (đối chiếu vòng 8 → 13, đợt 3): menu theo việc (KV-038), trang đăng nhập có nút Bán hàng (KV-074), bảng chọn số dòng /
 * trang (KV-040), thao tác hàng loạt cho hàng (KV-041), lịch sử thao tác viết thành câu (KV-073), báo cáo kết quả kinh doanh (KV-068).
 */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

const login = async (page: import('@playwright/test').Page) => {
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Bán hàng' })).toBeVisible()
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
}

test('menu theo việc + báo cáo kết quả kinh doanh', async ({ page }) => {
  await login(page)
  const nav = page.getByRole('navigation', { name: 'Menu chính' })
  for (const g of ['Đơn hàng', 'Mua hàng', 'Khách hàng'])
    await expect(nav.getByRole('button', { name: g })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Giao dịch' })).toHaveCount(0)
  await page.goto('/reports/business-result')
  await expect(page.getByRole('heading', { name: 'Kết quả kinh doanh' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Lợi nhuận thuần' })).toBeVisible()
  await page.getByLabel('Xem theo').selectOption('quarter')
  await expect(page.getByRole('columnheader', { name: 'Doanh thu thuần' })).toBeVisible()
})

test('hàng hóa: số dòng / trang, thao tác hàng loạt; lịch sử thao tác thành câu', async ({ page }) => {
  await login(page)
  await page.goto('/products')
  await page.getByLabel('Số dòng mỗi trang').selectOption('15')
  await expect(page.getByTestId('page-info')).toContainText('1 – 15 trong')
  await page.getByRole('button', { name: 'Trang sau' }).click()
  await expect(page.getByTestId('page-info')).toHaveText(/^16 – \d+ trong \d+/)
  await page.getByRole('button', { name: 'Trang đầu' }).click()
  // Tick 1 hàng → Thao tác khác → Đổi nhóm hàng.
  await page.getByRole('checkbox', { name: 'Chọn dòng' }).first().check()
  await page.getByLabel('Thao tác khác').selectOption('category')
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Nhóm hàng mới').selectOption({ index: 1 })
  await dlg.getByRole('button', { name: 'Đổi nhóm hàng' }).click()
  await expect(page.getByText('Đã đổi nhóm 1 hàng')).toBeVisible()
  await page.getByLabel('Số dòng mỗi trang').selectOption('50')

  await page.goto('/settings/audit-logs')
  await page.getByLabel('Tính năng').click()
  await page.getByRole('checkbox', { name: 'Hàng hóa', exact: true }).check()
  await expect(page.getByTestId('audit-detail').first()).toContainText('Sửa hàng hóa')
  await expect(page.getByRole('columnheader', { name: 'Nhân viên' })).toBeVisible()
})
