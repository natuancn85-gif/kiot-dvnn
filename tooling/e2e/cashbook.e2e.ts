/** S08: thêm NCC → nhập nợ đầu kỳ → thanh toán 1 phần → nợ giảm, sổ quỹ có phiếu chi. */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('NCC: nợ đầu kỳ 1tr, trả 400k → còn 600k; sổ quỹ hiện phiếu chi', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  await page.goto('/suppliers')
  await page.getByRole('button', { name: '+ Nhà cung cấp' }).click()
  const form = page.getByRole('dialog', { name: 'Thêm nhà cung cấp' })
  await form.getByLabel('Tên NCC *').fill('NCC Gạo E2E')
  await form.getByLabel('Điện thoại').fill('0909123456')
  await form.getByRole('button', { name: 'Lưu' }).click()
  await expect(form).toBeHidden()
  await page.getByRole('cell', { name: 'NCC Gạo E2E' }).click()

  const detail = page.getByRole('dialog', { name: /NCC Gạo E2E/ })
  await detail.getByRole('tab', { name: 'Nợ cần trả' }).click()
  await detail.getByRole('button', { name: 'Điều chỉnh' }).click()
  const adj = page.getByRole('dialog', { name: /Điều chỉnh công nợ/ })
  await adj.getByLabel('Nợ sau điều chỉnh').fill('1000000')
  await adj.getByRole('button', { name: 'Lưu' }).click()
  await expect(adj).toBeHidden()
  await expect(detail.getByText('Nợ cần trả: 1.000.000')).toBeVisible()

  await detail.getByRole('button', { name: 'Thanh toán' }).click()
  const pay = page.getByRole('dialog', { name: /Thanh toán cho/ })
  await pay.getByLabel('Số tiền trả').fill('400000')
  await expect(pay.getByRole('cell', { name: '400.000' })).toBeVisible()
  await pay.getByRole('button', { name: 'Lập phiếu chi' }).click()
  await expect(pay).toBeHidden()
  await expect(detail.getByText('Nợ cần trả: 600.000')).toBeVisible()
  await detail.getByRole('button', { name: 'Đóng' }).click()

  await page.goto('/cashbook')
  await expect(page.getByRole('heading', { name: 'Sổ quỹ' })).toBeVisible()
  const row = page.getByRole('row', { name: /NCC Gạo E2E/ })
  await expect(row).toContainText('Chi trả NCC')
  await expect(row).toContainText('-400.000')
})
