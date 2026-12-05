/**
 * CR-040: Người dùng → Phân quyền theo chi nhánh như KiotViet — chọn chi nhánh bên trái, chọn vai trò, tích thêm 1 quyền
 * → báo "đã chỉnh riêng" → Lưu thành vai trò mới; tab Thiết bị đăng nhập; Lịch sử thao tác lọc chi nhánh + tìm.
 */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('phân quyền riêng theo chi nhánh, lưu thành vai trò mới, thiết bị đăng nhập', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)

  await page.goto('/settings/users')
  await page.getByRole('button', { name: '+ Thêm người dùng' }).click()
  const dlg = page.getByRole('dialog', { name: 'Thêm người dùng' })
  await dlg.getByLabel('Tên hiển thị *').fill('Phân quyền E2E')
  await dlg.getByLabel('Tên đăng nhập *').fill('pq_e2e')
  await dlg.getByLabel('Mật khẩu *').fill('mat-khau-8')
  await dlg.getByLabel(/^Vai trò ở/).selectOption({ label: 'Thu ngân' })
  // Tích thêm "Xem lịch sử thao tác" (mục Hệ thống) → báo đã chỉnh riêng 1 quyền.
  await dlg.getByLabel('Tìm quyền').fill('lich su thao tac')
  await dlg.getByLabel('Xem lịch sử thao tác').check()
  await expect(dlg.getByTestId('perm-override-note')).toContainText('1')
  await dlg.getByRole('button', { name: 'Lưu thành vai trò mới' }).click()
  const saveAs = page.getByRole('dialog', { name: 'Lưu thành vai trò mới' })
  await saveAs.getByLabel('Tên vai trò (chức danh)').fill('Thu ngân E2E xem lịch sử')
  await saveAs.getByRole('button', { name: 'Tạo vai trò' }).click()
  await expect(dlg.getByLabel(/^Vai trò ở/)).toHaveValue(/.+/)
  await expect(dlg.getByTestId('perm-override-note')).toHaveCount(0)
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dlg).toBeHidden()
  const row = page.getByRole('row', { name: /pq_e2e/ })
  await expect(row).toContainText('Thu ngân E2E xem lịch sử')

  // Thiết bị đăng nhập của admin: có "Thiết bị này".
  await page.getByRole('cell', { name: 'admin', exact: true }).click()
  await page.getByRole('tab', { name: 'Thiết bị đăng nhập' }).click()
  await expect(page.getByText('Thiết bị này')).toBeVisible()
  await page.keyboard.press('Escape')

  // Lịch sử thao tác: tìm "pq_e2e" thấy câu phân quyền / thêm người dùng, có cột Chi nhánh.
  await page.goto('/settings/audit-logs')
  await page.getByLabel('Tìm lịch sử thao tác').fill('pq_e2e')
  await expect(page.getByTestId('audit-detail').first()).toContainText('người dùng')
  await expect(page.getByRole('columnheader', { name: 'Chi nhánh' })).toBeVisible()
})
