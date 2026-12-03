/**
 * Vòng 6 (đối chiếu KiotViet — G9, G10, G11):
 * - Chi tiết hàng: thẻ kho có Loại giao dịch / Giá GD / Đối tác; tab Tồn kho có dòng tổng + ô tìm chi nhánh.
 * - Lập phiếu nhập: gợi ý hiện tồn + giá nhập gần nhất, chọn hàng → đơn giá điền sẵn; có ô Số hóa đơn đầu vào.
 * - Danh sách phiếu nhập lọc theo số hóa đơn đầu vào; danh sách khách có tổng số + dòng tổng.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)

let ctx: APIRequestContext
let token = ''
let b1 = ''
let productName = ''
const supName = `NCC V6 E2E ${RUN}`
const invNo = `V6-${RUN}`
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
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm V6 E2E ${RUN}` })
  productName = `Sữa V6 E2E ${RUN}`
  const p = await call('POST', '/api/v1/catalog/products', {
    name: productName,
    categoryId: cat.id,
    basePrice: '15000',
    unitName: 'Hộp',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: supName })
  const wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean; branchId: string }) => w.isDefault && w.branchId === b1,
  ).id
  await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup.id,
      supplierInvoiceNo: invNo,
      lines: [{ productId: p.id, qty: '12', unitPrice: '11000' }],
    },
    crypto.randomUUID(),
  )
})
test.afterAll(async () => ctx?.dispose())

const login = async (page: import('@playwright/test').Page) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
}

test('chi tiết hàng: thẻ kho đủ cột, tồn kho có dòng tổng', async ({ page }) => {
  await login(page)
  await page.goto('/products')
  await page.getByPlaceholder(/Tìm mã, tên/).fill(productName)
  await page.getByRole('cell', { name: productName }).first().click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('tab', { name: 'Thẻ kho' }).click()
  const card = dlg.getByRole('table', { name: 'Thẻ kho' })
  for (const h of ['Loại giao dịch', 'Giá GD', 'Đối tác'])
    await expect(card.getByRole('columnheader', { name: h })).toBeVisible()
  const row = card.locator('tbody tr').first()
  await expect(row).toContainText('Nhập hàng')
  await expect(row).toContainText('11.000')
  await expect(row).toContainText(supName)
  await dlg.getByRole('tab', { name: 'Tồn kho' }).click()
  await expect(dlg.getByTestId('stock-sum')).toContainText('12')
  await dlg.getByLabel('Tìm chi nhánh').fill('không có chi nhánh này')
  await expect(dlg.getByRole('table', { name: 'Tồn theo chi nhánh' }).locator('tbody tr')).toHaveCount(0)
})

test('lập phiếu nhập: gợi ý tồn + giá nhập gần nhất, đơn giá điền sẵn; lọc theo số hóa đơn đầu vào', async ({
  page,
}) => {
  await login(page)
  await page.goto('/purchase-receipts/new')
  await page.getByLabel('Tìm hàng nhập').fill(productName)
  const hit = page.getByRole('option').filter({ hasText: productName }).first()
  await expect(hit).toContainText('Tồn: 12')
  await expect(hit).toContainText('Giá nhập gần nhất: 11.000')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel(/^Đơn giá /)).toHaveValue('11.000')
  await expect(page.getByLabel('Số hóa đơn đầu vào')).toBeVisible()
  await expect(page.getByLabel(/^Ghi chú Sữa|^Ghi chú /).first()).toBeVisible()

  await page.goto('/purchase-receipts')
  await page.getByLabel('Số hóa đơn đầu vào').fill(invNo)
  await expect(page.getByTestId('row-count')).toContainText('1')
  await expect(page.getByRole('cell', { name: invNo })).toBeVisible()
})

test('khách hàng: tổng số khách + dòng tổng, sắp mới tạo lên đầu', async ({ page }) => {
  const name = `Khách V6 E2E ${RUN}`
  await call('POST', '/api/v1/partners/customers', { name })
  await login(page)
  await page.goto('/customers')
  await expect(page.getByTestId('sum-row')).toBeVisible()
  await expect(page.getByTestId('row-count')).toHaveText(/\d+ (\/ \d+ )?dòng/)
  await expect(page.locator('tbody tr:not([data-testid="sum-row"])').first()).toContainText(name)
})
