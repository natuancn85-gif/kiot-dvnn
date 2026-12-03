/**
 * NV1 (CR-038): Nhân viên — thêm nhân viên + thiết lập lương theo ca trên trang quản lý → thêm ca, xếp lịch hôm nay →
 * bảng chấm công "Đủ ca" → tạo bảng lương: phiếu lương 1 ca = 200.000 → chốt lương → thanh toán bằng phiếu chi.
 */
import { expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

const RUN = Date.now().toString().slice(-6)
const NAME = `Chị Hoa E2E ${RUN}`

test('nhân viên: hồ sơ + lương theo ca → lịch → chấm công → bảng lương → trả lương', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()

  // 1. Thêm nhân viên + thiết lập lương.
  await page.goto('/employees')
  await expect(page.getByRole('heading', { name: 'Nhân viên' })).toBeVisible()
  await page.getByRole('button', { name: '+ Nhân viên' }).click()
  const form = page.getByRole('dialog', { name: 'Thêm nhân viên' })
  await form.getByLabel('Tên nhân viên *').fill(NAME)
  await form.getByLabel('Chức danh').fill('Bán hàng')
  await form.getByRole('tab', { name: 'Thiết lập lương' }).click()
  await form.getByLabel('Loại lương').selectOption('SHIFT')
  await form.getByLabel('Mức lương').fill('200000')
  await page.screenshot({ path: 'test-results/nhan-vien-1-thiet-lap-luong.png', fullPage: true })
  await form.getByRole('button', { name: 'Lưu' }).click()
  await expect(form).toBeHidden()
  await expect(page.getByRole('cell', { name: NAME })).toBeVisible()
  await page.screenshot({ path: 'test-results/nhan-vien-2-danh-sach.png', fullPage: true })

  // 2. Thêm ca + xếp lịch hôm nay.
  await page.goto('/employees/schedule')
  await page.getByRole('button', { name: 'Ca làm việc' }).click()
  const shifts = page.getByRole('dialog', { name: 'Ca làm việc' })
  await shifts.getByRole('button', { name: '+ Thêm ca' }).click()
  await shifts.getByLabel('Tên ca').fill(`Ca sáng ${RUN}`)
  await shifts.getByRole('button', { name: 'Lưu ca' }).click()
  await expect(shifts.getByRole('cell', { name: `Ca sáng ${RUN}` })).toBeVisible()
  await shifts.getByLabel('Đóng').click()
  const row = page.getByRole('row', { name: new RegExp(NAME) })
  const todayIdx = await page
    .locator('table.hr-week thead th')
    .evaluateAll((ths) => ths.findIndex((t) => t.classList.contains('is-today')))
  expect(todayIdx).toBeGreaterThan(0)
  const cell = row.locator('td').nth(todayIdx)
  await cell.hover()
  await cell.getByRole('button', { name: /Thêm ca/ }).click()
  await cell.getByRole('combobox').selectOption({ label: `Ca sáng ${RUN} (08:00–17:00)` })
  await expect(cell.getByText(`Ca sáng ${RUN}`)).toBeVisible()
  await page.screenshot({ path: 'test-results/nhan-vien-3-lich.png', fullPage: true })

  // 3. Chấm công đủ ca hôm nay.
  await page.goto('/employees/timesheet')
  await page.locator('table.hr-week thead th.is-today').getByRole('button', { name: '✓ Đủ ca' }).click()
  await expect(page.getByText(/Đã chấm "Đi làm" \d+ ca/)).toBeVisible()
  await expect(
    page.getByRole('row', { name: new RegExp(NAME) }).getByRole('button', { name: /08:00–17:00/ }),
  ).toBeVisible()
  await page.screenshot({ path: 'test-results/nhan-vien-4-cham-cong.png', fullPage: true })

  // 4. Bảng lương tháng này → 1 ca × 200.000.
  await page.goto('/employees/paysheets')
  await page.getByRole('button', { name: '+ Bảng lương' }).click()
  await page
    .getByRole('dialog', { name: 'Thêm bảng lương' })
    .getByRole('button', { name: 'Tạo bảng lương' })
    .click()
  const sheet = page.getByRole('dialog', { name: /BL\d{6}/ })
  const slipRow = sheet.getByRole('row', { name: new RegExp(NAME) })
  await expect(slipRow).toContainText('200.000')
  await page.screenshot({ path: 'test-results/nhan-vien-5-bang-luong.png', fullPage: true })
  await sheet.getByRole('button', { name: 'Chốt lương' }).click()
  await page.getByRole('dialog', { name: 'Chốt lương' }).getByRole('button', { name: 'Đồng ý' }).click()
  await expect(sheet.getByText('Đã chốt lương')).toBeVisible()
  await sheet.getByRole('button', { name: 'Thanh toán' }).click()
  const pay = page.getByRole('dialog', { name: /Thanh toán lương/ })
  await pay.getByRole('button', { name: 'Tạo phiếu chi' }).click()
  await expect(pay).toBeHidden()
  await expect(slipRow.getByRole('cell').last()).toHaveText('0')
  await page.screenshot({ path: 'test-results/nhan-vien-6-da-tra.png', fullPage: true })
})
