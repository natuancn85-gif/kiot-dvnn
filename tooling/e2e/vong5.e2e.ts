/**
 * Vòng 5 (đối chiếu KiotViet — G5, G6, G7):
 * - Hóa đơn: mặc định Tháng này, dòng tổng; chi tiết sửa ghi chú rồi Lưu; "Sửa hóa đơn" mở máy bán với giỏ của hóa đơn,
 *   tiền khách đã trả chuyển sang → Thanh toán lưu thành mã `.01`, quỹ không thu thêm.
 * - Hàng hóa: thêm hàng có Tồn kho ban đầu bằng "Lưu & tạo thêm", hàng mới tạo nằm đầu danh sách.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)

let ctx: APIRequestContext
let token = ''
let b1 = ''
let invoiceId = ''
let invoiceCode = ''
let catName = ''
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
  catName = `Nhóm V5 E2E ${RUN}`
  const cat = await call('POST', '/api/v1/catalog/categories', { name: catName })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: `Kẹo V5 E2E ${RUN}`,
    categoryId: cat.id,
    basePrice: '20000',
    unitName: 'Gói',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC V5 E2E ${RUN}` })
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
      lines: [{ productId: p.id, qty: '20', unitPrice: '12000' }],
    },
    crypto.randomUUID(),
  )
  const inv = await call(
    'POST',
    '/api/v1/sales/invoices',
    { lines: [{ productId: p.id, qty: '3' }], payments: [{ method: 'CASH', amount: '60000' }] },
    crypto.randomUUID(),
  )
  invoiceId = inv.docId
  invoiceCode = inv.code
})
test.afterAll(async () => ctx.dispose())

test('hóa đơn: dòng tổng, sửa ghi chú, Sửa hóa đơn ở máy bán → mã .01, tiền đã trả chuyển sang', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await page.goto('/invoices')
  await expect(page.getByTestId('sum-row')).toBeVisible()
  await page.getByLabel('Tìm hóa đơn').fill(invoiceCode)
  await page.getByRole('cell', { name: invoiceCode, exact: true }).click()
  const dlg = page.getByRole('dialog', { name: `Hóa đơn ${invoiceCode}` })
  await dlg.getByLabel('Ghi chú hóa đơn').fill('Giao buổi chiều')
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(page.getByText('Đã lưu thông tin hóa đơn')).toBeVisible()
  expect((await call('GET', `/api/v1/sales/invoices/${invoiceId}`)).note).toBe('Giao buổi chiều')

  const [pos] = await Promise.all([
    context.waitForEvent('page'),
    dlg.getByRole('button', { name: 'Sửa hóa đơn' }).click(),
  ])
  await expect(pos.getByRole('combobox', { name: 'Tìm hàng' })).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(pos)
  await expect(pos.getByText(`Sửa ${invoiceCode}`).first()).toBeVisible({ timeout: 15_000 })
  await expect(pos.getByTestId('payable')).toHaveText('60.000')
  await expect(pos.getByTestId('edit-paid')).toContainText('60.000')
  await pos.keyboard.press('F9')
  await expect(pos.getByText(new RegExp(`Đã sửa ${invoiceCode} → ${invoiceCode}\\.01`))).toBeVisible()

  const old = await call('GET', `/api/v1/sales/invoices/${invoiceId}`)
  expect(old.status).toBe('CANCELLED')
  const neu = await call('GET', `/api/v1/sales/invoices/${old.replacedBy.id}`)
  expect(neu.code).toBe(`${invoiceCode}.01`)
  expect(neu.totals).toMatchObject({ total: '60000', paid: '60000', debt: '0' })
  expect(neu.note).toBe('Giao buổi chiều')
})

test('hàng hóa: Lưu & tạo thêm có tồn ban đầu, hàng mới tạo nằm đầu danh sách', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await page.goto('/products')
  await page.getByRole('button', { name: '+ Thêm hàng' }).click()
  const form = page.getByRole('dialog', { name: 'Thêm hàng hóa' })
  const name = `Bột V5 E2E ${RUN}`
  await form.getByLabel('Tên hàng *').fill(name)
  await form.getByLabel('Nhóm hàng *').selectOption({ label: catName })
  await form.getByLabel('Giá bán').fill('15000')
  await form.getByLabel('Giá vốn ban đầu').fill('9000')
  await form.getByLabel('Tồn kho ban đầu').fill('7')
  await form.getByRole('button', { name: 'Lưu & tạo thêm' }).click()
  await expect(page.getByText(/Đã tạo /)).toBeVisible()
  // Form vẫn mở, đã làm trống tên, giữ nhóm.
  await expect(form.getByLabel('Tên hàng *')).toHaveValue('')
  await expect(form.getByLabel('Nhóm hàng *').locator('option:checked')).toHaveText(catName)
  await form.getByRole('button', { name: 'Bỏ qua' }).click()

  const first = page.locator('table.k-table tbody tr:not([data-testid="sum-row"])').first()
  await expect(first).toContainText(name)
  await expect(first).toContainText('7')
})
