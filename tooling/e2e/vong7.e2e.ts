/**
 * Vòng 7 (điểm không khớp còn lại):
 * - Danh sách hàng có dòng tổng tồn; form thêm hàng có Trọng lượng, Vị trí, Chi nhánh kinh doanh.
 * - Dòng phiếu nhập đổi được đơn vị tính (đơn giá quy đổi theo tỉ lệ).
 * - Danh sách hóa đơn chọn nhiều chi nhánh, hiện cột Chi nhánh.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)

let ctx: APIRequestContext
let token = ''
let b1 = ''
let catName = ''
const productName = `Bia V7 E2E ${RUN}`
const call = async (method: 'GET' | 'POST', path: string, data?: unknown) => {
  const r = await ctx.fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${token}`, 'x-branch-id': b1 },
    ...(data === undefined ? {} : { data }),
  })
  const body = await r.json()
  if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`)
  return body
}

test.describe.configure({ mode: 'serial' })
test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  catName = `Nhóm V7 E2E ${RUN}`
  const cat = await call('POST', '/api/v1/catalog/categories', { name: catName })
  await call('POST', '/api/v1/catalog/products', {
    name: productName,
    categoryId: cat.id,
    basePrice: '10000',
    unitName: 'Lon',
    units: [{ unitName: 'Lốc', conversionValue: '6', basePrice: '58000' }],
  })
})
test.afterAll(async () => ctx?.dispose())

const login = async (page: import('@playwright/test').Page) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
}

test('hàng hóa: dòng tổng tồn; form có trọng lượng, vị trí, chi nhánh kinh doanh', async ({ page }) => {
  await login(page)
  await page.goto('/products')
  await expect(page.getByTestId('sum-row')).toBeVisible()
  await page
    .getByRole('button', { name: /Thêm hàng|Thêm mới/ })
    .first()
    .click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Trọng lượng')).toBeVisible()
  await expect(dlg.getByLabel('Thêm vị trí')).toBeVisible()
  await expect(dlg.getByTestId('product-branches')).toBeVisible()
})

test('phiếu nhập: đổi ĐVT trên dòng, đơn giá quy đổi', async ({ page }) => {
  await login(page)
  await page.goto('/purchase-receipts/new')
  await page.getByLabel('Tìm hàng nhập').fill(productName)
  await page.getByRole('option').filter({ hasText: productName }).filter({ hasText: '(Lon)' }).first().click()
  const price = page.getByLabel(/^Đơn giá /)
  await price.fill('9000')
  const unit = page.getByLabel(/^ĐVT /)
  await expect(unit).toHaveValue(/.+/)
  await unit.selectOption({ label: 'Lốc' })
  await expect(page.getByLabel(/^Đơn giá /)).toHaveValue('54.000')
})

test('hóa đơn: chọn nhiều chi nhánh, hiện cột Chi nhánh', async ({ page }) => {
  await login(page)
  await page.goto('/invoices')
  const pick = page.getByTestId('invoice-branches')
  await pick.locator('summary').click()
  await pick.getByRole('button', { name: 'Tất cả' }).click()
  await expect(pick.locator('summary')).toHaveText('Tất cả chi nhánh')
  await expect(page.getByRole('columnheader', { name: 'Chi nhánh' })).toBeVisible()
})
