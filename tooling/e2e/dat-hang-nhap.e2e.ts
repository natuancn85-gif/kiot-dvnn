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

/** CR-066: giảm giá dòng + giảm giá phiếu + chi phí nhập + trả trước NCC → cần trả NCC, phiếu chi trả trước, in phiếu đặt. */
test('đặt 10 hộp: giảm dòng 10.000, giảm phiếu 5.000, phí xe 15.000, trả trước 100.000 → cần trả 280.000, in phiếu đặt', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[] }
    w.__printed = []
    new MutationObserver((ms) =>
      ms.forEach((m) =>
        m.addedNodes.forEach((n) => {
          if (n instanceof HTMLIFrameElement) w.__printed.push(n.contentDocument?.body?.textContent ?? '')
        }),
      ),
    ).observe(document, { childList: true, subtree: true })
  })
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
  await page.getByRole('textbox', { name: /^Giảm giá (?!phiếu)/ }).fill('10000')
  await page.getByRole('textbox', { name: 'Giảm giá phiếu' }).fill('5000')
  await page.getByRole('button', { name: '+ Thêm chi phí' }).click()
  await page.getByRole('textbox', { name: 'Tên chi phí' }).fill('Phí xe')
  await page.getByRole('textbox', { name: 'Số tiền chi phí' }).fill('15000')
  await expect(page.getByTestId('dhn-payable')).toHaveText('280.000')
  await page.getByRole('textbox', { name: 'Tiền trả trước NCC' }).fill('100000')
  await page.getByRole('button', { name: 'Đã xác nhận NCC' }).click()

  const detail = page.getByRole('dialog', { name: /Phiếu đặt hàng nhập DHN/ })
  await expect(detail).toContainText('Phí xe')
  await expect(detail.getByRole('table', { name: 'Tổng phiếu đặt' })).toContainText('280.000')
  await expect(detail.getByRole('table', { name: 'Tổng phiếu đặt' })).toContainText('100.000')
  await expect(detail).toContainText(/PC\S+ · 100\.000/)
  const code = (await detail.textContent())!.match(/DHN\d+/)![0]

  await detail.getByRole('button', { name: 'In' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed.join('\n')))
    .toContain('PHIẾU ĐẶT HÀNG NHẬP')
  const printed = (await page.evaluate(() => (window as unknown as { __printed: string[] }).__printed)).join(
    '\n',
  )
  expect(printed).toContain(code)
  expect(printed).toContain('280.000')
  expect(printed).toContain('Đại lý Bánh kẹo Hòa Bình')

  // Trả thêm 50.000 → đã trả 150.000.
  await detail.getByRole('button', { name: 'Trả tiền NCC' }).click()
  const pay = page.getByRole('dialog', { name: /Trả tiền NCC/ })
  await pay.getByRole('textbox', { name: 'Số tiền trả NCC' }).fill('50000')
  await pay.getByRole('button', { name: 'Trả tiền' }).click()
  await expect(detail.getByRole('table', { name: 'Tổng phiếu đặt' })).toContainText('150.000')

  // Tạo phiếu nhập từ phiếu đặt: giảm giá dòng + giảm giá phiếu mang sang → 280.000 − 10.000 − 5.000 = 265.000.
  await detail.getByRole('button', { name: 'Tạo phiếu nhập' }).click()
  await expect(page.getByTestId('from-order')).toContainText(code)
  await expect(page.getByTestId('total-payable')).toHaveText('265.000')
})
