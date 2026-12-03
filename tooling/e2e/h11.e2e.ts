/**
 * H11 (đối chiếu vòng 8 → 13, đợt 2): đặt hàng chọn nhiều trạng thái + cột số ngày chờ; bảng giá có tồn kho, lọc nhóm hàng;
 * chuyển hàng có lọc tình trạng nhận + cột SL nhận.
 */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

const login = async (page: import('@playwright/test').Page) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
}

test('đặt hàng: trạng thái chọn nhiều, cột số ngày chờ', async ({ page }) => {
  await login(page)
  await page.goto('/orders')
  const st = page.getByTestId('order-statuses')
  await expect(st.getByLabel('Trạng thái')).toHaveText('Phiếu tạm, Đang giao')
  await st.getByLabel('Trạng thái').click()
  await st.getByLabel('Hoàn thành').check()
  await expect(st.getByLabel('Trạng thái')).toHaveText('Phiếu tạm, Đang giao, Hoàn thành')
  await expect(page.getByRole('columnheader', { name: 'Số ngày chờ' })).toBeVisible()
})

test('bảng giá: cột tồn kho, lọc nhóm hàng; chuyển hàng: lọc tình trạng nhận', async ({ page }) => {
  await login(page)
  await page.goto('/price-books')
  await expect(page.getByRole('columnheader', { name: 'Tồn kho' })).toBeVisible()
  await expect(page.getByLabel('Nhóm hàng')).toBeVisible()
  await page.goto('/transfers')
  await page.getByLabel('Tình trạng nhận hàng').selectOption('true')
  await expect(page.getByRole('columnheader', { name: 'SL nhận' })).toBeVisible()
})
