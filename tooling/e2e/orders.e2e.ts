/**
 * Gói 5 (CR-023, KV-018, QĐ-06): trang quản lý lập phiếu đặt có tiền cọc → máy bán mở phiếu đặt, thấy dòng "Trừ tiền cọc",
 * thanh toán phần còn lại → hóa đơn trừ cọc, phiếu đặt hoàn thành.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT, POS_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const POS = `http://localhost:${POS_PORT}`
const RUN = Date.now().toString().slice(-6)

let ctx: APIRequestContext
let token = ''
let b1 = ''
let productName = ''
let customerName = ''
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
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm đặt hàng E2E ${RUN}` })
  productName = `Bánh đặt E2E ${RUN}`
  const p = await call('POST', '/api/v1/catalog/products', {
    name: productName,
    categoryId: cat.id,
    basePrice: '30000',
    barcode: `893777${RUN}1`,
    unitName: 'Hộp',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC đặt E2E ${RUN}` })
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
      lines: [{ productId: p.id, qty: '20', unitPrice: '20000' }],
    },
    crypto.randomUUID(),
  )
  customerName = `Chị Đặt E2E ${RUN}`
  await call('POST', '/api/v1/partners/customers', { name: customerName, phone: `0966${RUN}` })
})
test.afterAll(async () => ctx.dispose())

test('đặt hàng có cọc ở trang quản lý → máy bán lập hóa đơn từ phiếu đặt, tự trừ cọc', async ({
  page,
  browser,
}) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await page.goto('/orders')
  await page.getByRole('button', { name: '+ Đặt hàng' }).click()
  const dlg = page.getByRole('dialog', { name: 'Đặt hàng' })
  await dlg.getByRole('combobox', { name: 'Tìm khách' }).fill(customerName)
  await dlg.getByText(customerName).first().click()
  await dlg.getByRole('combobox', { name: 'Tìm hàng đặt' }).fill(productName)
  await dlg.getByText(productName).first().click()
  await dlg.getByRole('textbox', { name: /^SL / }).fill('3')
  await dlg.getByLabel('Tiền cọc').fill('50000')
  await dlg.getByRole('button', { name: 'Lưu phiếu đặt' }).click()
  const detail = page.getByRole('dialog', { name: /^Phiếu đặt DH/ })
  await expect(detail).toBeVisible()
  await expect(detail).toContainText('90.000')
  await expect(detail).toContainText('50.000')
  const code = ((await detail.getAttribute('aria-label')) ?? '').replace('Phiếu đặt ', '')

  // Máy bán (thu ngân): Menu → Phiếu đặt hàng → Lập hóa đơn → trừ cọc 50.000 → khách trả 40.000.
  const pos = await (await browser.newContext()).newPage()
  await pos.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await pos.goto(POS)
  await pos.getByLabel('Tên đăng nhập').fill('thungan')
  await pos.keyboard.press('Tab')
  await pos.keyboard.type('123456')
  await pos.keyboard.press('Enter')
  await expect(pos.getByRole('combobox', { name: 'Tìm hàng' })).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(pos)
  await pos.getByRole('button', { name: 'Menu' }).click()
  await pos.getByRole('menuitem', { name: 'Phiếu đặt hàng (lập hóa đơn)' }).click()
  const pick = pos.getByRole('dialog', { name: 'Phiếu đặt hàng đang xử lý' })
  await pick.getByLabel('Tìm phiếu đặt').fill(code)
  await pick
    .getByRole('row', { name: new RegExp(code) })
    .getByRole('button', { name: 'Lập hóa đơn' })
    .click()
  await expect(pos.getByTestId('payable')).toHaveText('90.000')
  await expect(pos.getByTestId('order-deposit')).toContainText('50.000')
  await pos.keyboard.press('F9')
  await expect(pos.getByText(/Đã lập hóa đơn HD/)).toBeVisible()
  const orders = await call('GET', `/api/v1/sales/orders?q=${code}&status=COMPLETED`)
  expect(orders).toHaveLength(1)
  expect(orders[0].depositUsed).toBe('50000')
  const o = await call('GET', `/api/v1/sales/orders/${orders[0].id}`)
  const inv = await call('GET', `/api/v1/sales/invoices/${o.invoices[0].id}`)
  expect(inv.totals).toMatchObject({ total: '90000', paid: '90000', debt: '0' })
})
