/** S10: thêm khách → nợ đầu kỳ 300.000 → thu nợ 100.000 → còn 200.000; SĐT trùng cùng chi nhánh bị chặn. */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

test('khách hàng: thêm, nợ đầu kỳ, thu nợ; SĐT trùng bị chặn', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  await page.goto('/customers')
  await page.getByRole('button', { name: '+ Khách hàng' }).click()
  let form = page.getByRole('dialog', { name: 'Thêm khách hàng' })
  await form.getByLabel('Tên khách hàng *').fill('Cô Ba E2E')
  await form.getByLabel('Điện thoại').first().fill('0977000111')
  await form.getByRole('button', { name: 'Lưu' }).click()
  await expect(form).toBeHidden()

  // SĐT trùng trong CN1 → báo lỗi
  await page.getByRole('button', { name: '+ Khách hàng' }).click()
  form = page.getByRole('dialog', { name: 'Thêm khách hàng' })
  await form.getByLabel('Tên khách hàng *').fill('Trùng số')
  await form.getByLabel('Điện thoại').first().fill('0977000111')
  await form.getByRole('button', { name: 'Lưu' }).click()
  await expect(form.getByText(/đã có ở khách/)).toBeVisible()
  await form.getByRole('button', { name: 'Bỏ qua' }).click()

  await page.getByRole('cell', { name: 'Cô Ba E2E' }).click()
  const detail = page.getByRole('dialog', { name: /Cô Ba E2E/ })
  await detail.getByRole('tab', { name: 'Nợ cần thu' }).click()
  await detail.getByRole('button', { name: 'Điều chỉnh' }).click()
  const adj = page.getByRole('dialog', { name: /Điều chỉnh công nợ/ })
  await adj.getByLabel('Nợ sau điều chỉnh').fill('300000')
  await adj.getByRole('button', { name: 'Lưu' }).click()
  await expect(detail.getByText('Nợ cần thu: 300.000')).toBeVisible()

  await detail.getByRole('button', { name: 'Thu nợ' }).click()
  const pay = page.getByRole('dialog', { name: /Thu nợ Cô Ba/ })
  await pay.getByLabel('Số tiền trả').fill('100000')
  await pay.getByRole('button', { name: 'Lập phiếu thu' }).click()
  await expect(pay).toBeHidden()
  await expect(detail.getByText('Nợ cần thu: 200.000')).toBeVisible()
})
