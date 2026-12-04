/**
 * CR-041 — Sổ quỹ: CN1 chuyển tiền mặt sang CN2 (đang chuyển) → CN2 mở "Phiếu chuyển tiền", bấm Nhận → tiền mặt CN2 tăng;
 * lọc nhiều chi nhánh hiện cột "Chi nhánh"; thêm tài khoản ngân hàng "Toàn hệ thống" từ nút "+ Thêm" cạnh ô Tài khoản.
 */
import { type Page, expect, test } from '@playwright/test'
import { pickBranch } from './web-branch'

const RUN = Date.now().toString().slice(-6)
test.describe.configure({ mode: 'serial' })

async function loginWeb(page: Page, branch: RegExp) {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, branch)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
}

test('CN1 chuyển 250.000 tiền mặt sang CN2 → CN2 bấm Nhận', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/cashbook')
  await expect(page.getByRole('heading', { name: 'Sổ quỹ' })).toBeVisible()
  await page.getByRole('button', { name: 'Chuyển tiền chi nhánh' }).click()
  const send = page.getByRole('dialog', { name: 'Chuyển tiền sang chi nhánh khác' })
  await send.getByLabel('Số tiền chuyển chi nhánh').fill('250000')
  await send.getByLabel('Ghi chú').fill(`E2E ${RUN}`)
  await send.getByRole('button', { name: 'Chuyển' }).click()
  await expect(send).toBeHidden()
  const row = page.getByRole('row', { name: /Chuyển tiền sang chi nhánh khác/ }).first()
  await expect(row).toContainText('-250.000')

  await pickBranch(page, /CN2/)
  await page.goto('/cashbook')
  const before = (await page.getByTestId('cash-closing').textContent()) ?? ''
  await page.getByTestId('branch-transfers-open').click()
  const list = page.getByRole('dialog', { name: 'Chuyển tiền chi nhánh' })
  const pending = list.getByRole('row', { name: new RegExp(`E2E ${RUN}`) })
  await expect(pending).toContainText('Đang chuyển')
  await pending.getByRole('button', { name: 'Nhận' }).click()
  await expect(list.getByRole('row', { name: new RegExp(`E2E ${RUN}`) })).toHaveCount(0)
  await list.getByRole('button', { name: 'Đóng' }).click()
  await expect(page.getByTestId('cash-closing')).not.toHaveText(before)
  await expect(page.getByRole('row', { name: /Nhận tiền từ chi nhánh khác/ }).first()).toContainText(
    '250.000',
  )
})

test('lọc nhiều chi nhánh → cột Chi nhánh; thêm tài khoản ngân hàng Toàn hệ thống', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/cashbook')
  await page.getByTestId('cash-branch-picker').locator('summary').click()
  await page.getByTestId('cash-branch-picker').getByRole('button', { name: 'Tất cả' }).click()
  await expect(page.getByRole('columnheader', { name: 'Chi nhánh' })).toBeVisible()
  await page.getByLabel('Quỹ tiền').selectOption({ label: 'Ngân hàng' })
  await page.getByRole('button', { name: '+ Thêm' }).click()
  const dlg = page.getByRole('dialog', { name: 'Quỹ & loại thu chi' })
  await dlg.getByLabel('Tên hiển thị').fill(`TK công ty ${RUN}`)
  await dlg.getByLabel('Số tài khoản').fill(`88${RUN}`)
  await expect(dlg.getByLabel(/Toàn hệ thống/)).toBeChecked()
  await dlg.getByRole('button', { name: 'Thêm', exact: true }).click()
  await expect(dlg).toBeHidden()
  await expect(page.getByLabel('Tài khoản').locator('option', { hasText: `TK công ty ${RUN}` })).toHaveCount(
    1,
  )
})
