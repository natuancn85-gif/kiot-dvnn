/**
 * H10 (đối chiếu vòng 8 → 13):
 * - Danh sách NCC có cột Tổng mua + dòng tổng; chi tiết NCC có "Lịch sử nhập / trả hàng", bấm mã phiếu mở đúng phiếu.
 * - Chi tiết khách có "Lịch sử bán / trả hàng", "Lịch sử đặt hàng", nút "Xuất file công nợ".
 * - Danh sách trả hàng có lọc trạng thái / loại trả.
 */
import { randomUUID } from 'node:crypto'
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)

let ctx: APIRequestContext
let token = ''
let b1 = ''
const supName = `NCC H10 E2E ${RUN}`
const cusName = `Khách H10 E2E ${RUN}`
let receiptCode = ''
let invoiceCode = ''
const call = async (method: 'GET' | 'POST', path: string, data?: unknown, key?: string) => {
  const r = await ctx.fetch(API + path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'x-branch-id': b1,
      ...(key ? { 'idempotency-key': key } : {}),
    },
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
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm H10 ${RUN}` })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: `Hàng H10 ${RUN}`,
    categoryId: cat.id,
    basePrice: '20000',
    unitName: 'Cái',
  })
  const wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean }) => w.isDefault,
  )
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: supName })
  const rec = await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh.id,
      supplierId: sup.id,
      lines: [{ productId: p.id, qty: '5', unitPrice: '12000' }],
    },
    randomUUID(),
  )
  receiptCode = rec.code
  const cus = await call('POST', '/api/v1/partners/customers', { name: cusName })
  const inv = await call(
    'POST',
    '/api/v1/sales/invoices',
    {
      customerId: cus.id,
      lines: [{ productId: p.id, qty: '1' }],
      payments: [{ method: 'CASH', amount: '20000' }],
    },
    randomUUID(),
  )
  invoiceCode = inv.code
})
test.afterAll(async () => ctx?.dispose())

const login = async (page: import('@playwright/test').Page) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
}

test('NCC: cột tổng mua, dòng tổng, lịch sử nhập / trả hàng mở được phiếu', async ({ page }) => {
  await login(page)
  await page.goto('/suppliers')
  await page.getByLabel('Tìm nhà cung cấp').fill(supName)
  await expect(page.getByRole('cell', { name: supName })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Tổng mua', exact: true })).toBeVisible()
  await expect(page.getByTestId('sum-row')).toContainText('60.000')
  await page.getByRole('cell', { name: supName }).click()
  const detail = page.getByRole('dialog', { name: new RegExp(supName) })
  await detail.getByRole('tab', { name: 'Lịch sử nhập / trả hàng' }).click()
  await detail.getByRole('link', { name: receiptCode }).click()
  await expect(page).toHaveURL(new RegExp(`/purchase-receipts\\?q=${receiptCode}`))
  await expect(page.getByRole('cell', { name: receiptCode })).toBeVisible()
})

test('Khách: lịch sử bán / trả hàng, lịch sử đặt hàng, xuất file công nợ', async ({ page }) => {
  await login(page)
  await page.goto('/customers')
  await page.getByLabel('Tìm khách hàng').fill(cusName)
  await page.getByRole('cell', { name: cusName }).click()
  const detail = page.getByRole('dialog', { name: new RegExp(cusName) })
  await detail.getByRole('tab', { name: 'Lịch sử bán / trả hàng' }).click()
  await expect(detail.getByRole('link', { name: invoiceCode })).toBeVisible()
  await detail.getByRole('tab', { name: 'Lịch sử đặt hàng' }).click()
  await expect(detail.getByText('Chưa có phiếu đặt hàng')).toBeVisible()
  await detail.getByRole('tab', { name: 'Lịch sử công nợ' }).click()
  const dl = page.waitForEvent('download')
  await detail.getByRole('button', { name: 'Xuất file công nợ' }).click()
  expect((await dl).suggestedFilename()).toMatch(/^cong-no-KH/)
})

test('Trả hàng: lọc trạng thái và loại trả', async ({ page }) => {
  await login(page)
  await page.goto('/returns')
  await expect(page.getByLabel('Trạng thái')).toBeVisible()
  await page.getByLabel('Loại trả hàng').click()
  await page.getByRole('checkbox', { name: 'Trả nhanh' }).check()
  await expect(page.getByLabel('Loại trả hàng')).toHaveText('Loại trả hàng: Trả nhanh')
  await expect(page.getByLabel('Người tạo')).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Cần trả khách' })).toBeVisible()
})
