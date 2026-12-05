/** S06: đăng nhập → chọn chi nhánh → tạo người dùng → gán vai trò → đăng nhập bằng người đó thấy đúng menu. */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('quản trị tạo thu ngân; thu ngân chỉ thấy menu của mình', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()

  // Chủ cửa hàng có 2 chi nhánh → vào thẳng (KV01), đổi chi nhánh ở thanh trên.
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  // Thiết lập → Người dùng → Thêm người dùng.
  await page.goto('/settings/users')
  await page.getByRole('button', { name: '+ Thêm người dùng' }).click()
  const dlg = page.getByRole('dialog', { name: 'Thêm người dùng' })
  await dlg.getByLabel('Tên hiển thị *').fill('Thu ngân E2E')
  await dlg.getByLabel('Tên đăng nhập *').fill('thungan_e2e')
  await dlg.getByLabel('Mật khẩu *').fill('mat-khau-8')
  await dlg.getByLabel('Vai trò').selectOption({ label: 'Thu ngân' })
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dlg).toBeHidden()
  await expect(page.getByRole('cell', { name: 'thungan_e2e' })).toBeVisible()

  // Đăng xuất → đăng nhập bằng người mới.
  await page.getByRole('button', { name: 'Tài khoản' }).hover()
  await page.getByRole('link', { name: 'Đăng xuất' }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel('Tên đăng nhập').fill('thungan_e2e')
  await page.getByLabel('Mật khẩu').fill('mat-khau-8')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()

  // 1 chi nhánh → vào thẳng; menu: có Đơn hàng (Hóa đơn), không có Thiết lập, không có Sổ quỹ chi.
  const nav = page.getByRole('navigation', { name: 'Menu chính' })
  await expect(nav.getByRole('button', { name: /Đơn hàng/ })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Hóa đơn', includeHidden: true })).toHaveCount(1)
  await expect(nav.getByRole('link', { name: 'Nhập hàng', includeHidden: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Thiết lập' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Bán hàng' })).toBeVisible()

  // Gõ thẳng đường dẫn không có quyền → báo không có quyền.
  await page.goto('/settings/users')
  await expect(page.getByRole('heading', { name: 'Không có quyền' })).toBeVisible()
})
