/** CR-065: đặt hàng nhập trên web → tạo phiếu nhập từ phiếu đặt (nhập một phần) → phiếu đặt hiện "Nhập một phần". */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('đặt 10 hộp bánh → tạo phiếu nhập 4 hộp từ phiếu đặt → phiếu đặt nhập một phần, còn lại 6', async ({
  page,
}) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  await page.goto('/purchase-orders')
  await page.getByRole('button', { name: '+ Đặt hàng nhập' }).click()
  await page.getByRole('combobox', { name: 'Tìm nhà cung cấp' }).fill('Bánh kẹo')
  await page.getByRole('option', { name: /Đại lý Bánh kẹo Hòa Bình/ }).click()
  await page.getByRole('combobox', { name: 'Tìm hàng đặt' }).fill('8930000000066')
  await page.getByRole('option', { name: /Bánh quy bơ/ }).click()
  await page.getByRole('textbox', { name: /^SL đặt / }).fill('10')
  await page.getByRole('textbox', { name: /^Giá nhập / }).fill('28000')
  await page.getByRole('button', { name: 'Đã xác nhận NCC' }).click()

  // Lưu xong mở chi tiết phiếu.
  const detail = page.getByRole('dialog', { name: /Phiếu đặt hàng nhập DHN/ })
  await expect(detail).toContainText('Đã xác nhận NCC')
  await expect(detail).toContainText('Chưa nhập')
  await expect(detail).toContainText('280.000')
  const code = (await detail.textContent())!.match(/DHN\d+/)![0]

  await detail.getByRole('button', { name: 'Tạo phiếu nhập' }).click()
  await expect(page.getByTestId('from-order')).toContainText(code)
  await expect(page.getByRole('textbox', { name: /^SL / })).toHaveValue('10')
  await page.getByRole('textbox', { name: /^SL / }).fill('4')
  await expect(page.getByTestId('total-payable')).toHaveText('112.000')
  await page.getByRole('button', { name: 'Hoàn thành' }).click()
  await expect(page.getByRole('heading', { name: 'Phiếu nhập hàng' })).toBeVisible()

  await page.goto(`/purchase-orders?q=${code}`)
  const row = page.getByRole('row', { name: new RegExp(code) })
  await expect(row).toContainText('Nhập một phần')
  await row.click()
  const again = page.getByRole('dialog', { name: new RegExp(code) })
  await expect(again.getByRole('row', { name: /Bánh quy bơ/ })).toContainText('6')
  await expect(again).toContainText(/PN\S+/)
})
