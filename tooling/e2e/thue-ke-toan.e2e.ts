/**
 * CR-037 — Thuế & Kế toán: menu mới; thiết lập thuế; sổ S1a có doanh thu vừa bán; tờ khai quý lập + đánh dấu đã nộp;
 * kết nối HĐĐT thử nghiệm → phát hành hóa đơn vừa bán → trạng thái "Đã phát hành", bỏ HĐĐT thử nghiệm.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)
let ctx: APIRequestContext
let token = ''
let b1 = ''
let code = ''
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
  const body = r.status() === 204 ? null : await r.json()
  if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`)
  return body
}

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm thuế E2E ${RUN}` })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: `Gạo thuế E2E ${RUN}`,
    categoryId: cat.id,
    basePrice: '20000',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC thuế E2E ${RUN}` })
  const wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean }) => w.isDefault,
  ).id
  await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup.id,
      lines: [{ productId: p.id, qty: '10', unitPrice: '15000' }],
    },
    crypto.randomUUID(),
  )
  code = (
    await call(
      'POST',
      '/api/v1/sales/invoices',
      { lines: [{ productId: p.id, qty: '2' }], payments: [{ method: 'CASH', amount: '40000' }] },
      crypto.randomUUID(),
    )
  ).code
})

test('Thuế & Kế toán: thiết lập, sổ sách, tờ khai, hóa đơn điện tử thử nghiệm', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  // Menu dọc chỉ hiện biểu tượng; tên nhóm là nhãn của nút.
  await expect(
    page.getByRole('navigation', { name: 'Menu chính' }).getByRole('button', { name: 'Thuế & Kế toán' }),
  ).toBeVisible()

  await page.goto('/accounting/tax-settings')
  await expect(page.getByRole('heading', { name: /Thiết lập thuế/ })).toBeVisible()
  await page.getByLabel('Mã số thuế').fill('0101234567')
  await page.getByLabel('Tên người nộp thuế').fill(`Hộ kinh doanh E2E ${RUN}`)
  await page.getByRole('button', { name: 'Lưu' }).click()
  await expect(page.getByText('Đã lưu thiết lập thuế')).toBeVisible()

  await page.goto('/accounting/books')
  await page.getByRole('button', { name: /S1a-HKD/ }).click()
  await expect(page.getByRole('heading', { name: /S1a-HKD/ })).toBeVisible()
  await expect(page.getByText(`Hộ kinh doanh E2E ${RUN}`)).toBeVisible()
  await expect(page.getByText(/^Doanh thu bán hàng ngày/).first()).toBeVisible()

  await page.goto('/accounting/declarations')
  await expect(page.getByRole('heading', { name: 'Tờ khai thuế' })).toBeVisible()
  await expect(page.getByTestId('report-sums')).toContainText('Doanh thu tính thuế')
  await page.getByRole('button', { name: /Lập tờ khai/ }).click()
  await expect(page.getByText(/Đã lập tờ khai/)).toBeVisible()
  await page.locator('tr', { hasText: 'Nháp' }).first().click()
  await page.getByRole('button', { name: 'Đánh dấu đã nộp' }).click()
  await expect(page.locator('tr', { hasText: 'Đã nộp' }).first()).toBeVisible()

  await page.goto('/accounting/einvoice-accounts')
  await page.getByRole('button', { name: '+ Thêm kết nối' }).click()
  await page.getByLabel('Tên kết nối').fill(`Thử nghiệm ${RUN}`)
  await page.getByLabel('Mã số thuế người bán').fill('0101234567')
  await page.getByLabel('Ký hiệu').fill('1C26TEE')
  await page.getByRole('button', { name: 'Lưu' }).click()
  await expect(page.locator('tr', { hasText: `Thử nghiệm ${RUN}` })).toContainText('Đang dùng')

  await page.goto('/accounting/einvoices')
  const row = page.locator('tr', { hasText: code })
  await row.getByRole('checkbox').check()
  await page.getByRole('button', { name: /Phát hành HĐĐT \(1\)/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Phát hành' }).click()
  await expect(page.getByText(/Đã phát hành 1 hóa đơn điện tử/)).toBeVisible()
  await page.getByRole('tab', { name: 'Đã phát hành' }).click()
  await page.locator('tr', { hasText: code }).click()
  await expect(page.getByRole('dialog')).toContainText('1C26TEE')
  await page.getByRole('button', { name: 'Bỏ HĐĐT thử nghiệm' }).click()
  await page.getByRole('button', { name: 'Đồng ý' }).click()
  await expect(page.getByText('Đã bỏ HĐĐT thử nghiệm')).toBeVisible()
})
