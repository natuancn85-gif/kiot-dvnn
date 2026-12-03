/** S09: lập phiếu nhập trên web → hoàn thành → thẻ kho thấy dòng mới; công nợ NCC tăng phần chưa trả. */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('nhập 12 hộp bánh giá 28.000, trả 100.000 → thẻ kho +12, phiếu ở danh sách', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  await page.goto('/purchase-receipts')
  await page.getByRole('button', { name: '+ Nhập hàng' }).click()
  await expect(page.getByRole('heading', { name: 'Nhập hàng' })).toBeVisible()

  await page.getByRole('combobox', { name: 'Tìm nhà cung cấp' }).fill('Bánh kẹo')
  await page.getByRole('option', { name: /Đại lý Bánh kẹo Hòa Bình/ }).click()
  await page.getByRole('combobox', { name: 'Tìm hàng nhập' }).fill('8930000000066')
  await page.getByRole('option', { name: /Bánh quy bơ/ }).click()

  await page.getByRole('textbox', { name: /^SL / }).fill('12')
  await page.getByRole('textbox', { name: /^Đơn giá / }).fill('28000')
  await expect(page.getByTestId('total-payable')).toHaveText('336.000')
  await page.getByLabel('Tiền trả NCC').fill('100000')
  await expect(page.getByTestId('total-debt')).toHaveText('236.000')
  await page.getByRole('button', { name: 'Hoàn thành' }).click()

  await expect(page.getByRole('heading', { name: 'Phiếu nhập hàng' })).toBeVisible()
  const row = page.getByRole('row', { name: /Đại lý Bánh kẹo Hòa Bình/ }).first()
  await expect(row).toContainText('336.000')
  await expect(row).toContainText('Đã nhập hàng')
  const code = (await row.getByRole('cell').first().textContent())!.trim()
  expect(code).toMatch(/^PN/)

  await page.goto('/inventory/stock-card')
  await page.getByRole('combobox', { name: 'Chọn hàng xem thẻ kho' }).fill('8930000000066')
  await page.getByRole('option', { name: /Bánh quy bơ/ }).click()
  const card = page.getByRole('table', { name: 'Thẻ kho' })
  const line = card.getByRole('row', { name: new RegExp(code) })
  await expect(line).toContainText('Nhập hàng')
  await expect(line).toContainText('12')
})
