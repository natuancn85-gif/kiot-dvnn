/**
 * S15 — chuyển hàng trên web: CN1 lập + gửi phiếu (giá chuyển không nhập tay); CN2 báo lệch (chặn nhận), gỡ báo lệch, nhận đúng SL.
 */
import { type APIRequestContext, type Page, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)
test.describe.configure({ mode: 'serial' })

let ctx: APIRequestContext
let token = ''
let b1 = ''
let b2 = ''
let w1 = ''
const call = async (method: 'GET' | 'POST', path: string, data?: unknown, key?: string, branch = b1) => {
  const r = await ctx.fetch(API + path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'x-branch-id': branch,
      ...(key ? { 'idempotency-key': key } : {}),
    },
    ...(data === undefined ? {} : { data }),
  })
  const body = r.status() === 204 ? null : await r.json()
  if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`)
  return body
}
const P = { id: '', code: '', barcode: '' }
const onHand = async (branch: string) =>
  (await call('GET', `/api/v1/inventory/stock/${P.id}`, undefined, undefined, branch)).branches.find(
    (b: { branchId: string }) => b.branchId === branch,
  )?.onHand ?? '0'

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const whs = (await call('GET', '/api/v1/platform/warehouses')).items
  w1 = whs.find((w: { isDefault: boolean; branchId: string }) => w.isDefault && w.branchId === b1).id
  const other = (await call('GET', '/api/v1/inventory/transfers/targets')).items.find(
    (t: { branchId: string }) => t.branchId !== b1,
  )
  b2 = other.branchId
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm chuyển E2E ${RUN}` })
  P.barcode = `896${RUN}1`
  const p = await call('POST', '/api/v1/catalog/products', {
    name: `Nước chuyển E2E ${RUN}`,
    categoryId: cat.id,
    basePrice: '10000',
    barcode: P.barcode,
  })
  P.id = p.id
  P.code = p.code
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC chuyển E2E ${RUN}` })
  await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: w1,
      supplierId: sup.id,
      lines: [{ productId: P.id, qty: '10', unitPrice: '6000' }],
    },
    crypto.randomUUID(),
  )
})
test.afterAll(async () => ctx.dispose())

async function loginWeb(page: Page, branch: RegExp) {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, branch)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
}

test('CN1 lập phiếu chuyển 4 sang CN2 → Gửi hàng → Đang chuyển, CN1 còn 6', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/transfers/new')
  await page.getByLabel('Chi nhánh nhận').selectOption({ index: 2 })
  await page.getByRole('combobox', { name: 'Tìm hàng chuyển' }).fill(P.barcode)
  await expect(page.getByRole('option', { name: new RegExp(P.code) })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: `SL chuyển ${P.code}` }).fill('4')
  await page.getByRole('button', { name: 'Gửi hàng' }).click()
  const dlg = page.getByRole('dialog', { name: /Chuyển hàng CH/ })
  await expect(dlg.getByText('Đang chuyển')).toBeVisible()
  await expect(dlg.getByText('24.000').first()).toBeVisible() // 4 × giá vốn 6.000 — chỉ xem
  expect(await onHand(b1)).toBe('6')
})

test('CN2: báo lệch (không nhận được) → gỡ báo lệch → Nhận hàng đúng 4', async ({ page }) => {
  const t = (await call('GET', `/api/v1/inventory/transfers?direction=out&q=${P.code}`)).items[0]
  await loginWeb(page, /CN2/)
  await page.goto('/transfers')
  await page.getByRole('tab', { name: 'Chuyển đến' }).click()
  await page.getByRole('row', { name: new RegExp(t.code) }).click()
  const dlg = page.getByRole('dialog', { name: `Chuyển hàng ${t.code}` })
  await expect(dlg.getByRole('textbox')).toHaveCount(0) // không có ô sửa SL / giá
  await dlg.getByRole('button', { name: 'Báo lệch' }).click()
  const rep = page.getByRole('dialog', { name: `Báo lệch ${t.code}` })
  await expect(rep.getByRole('button', { name: 'Gửi báo lệch' })).toBeDisabled()
  await rep.getByLabel('Ghi chú (bắt buộc)').fill('Thiếu 1 chai')
  await rep.getByRole('button', { name: 'Gửi báo lệch' }).click()
  await expect(dlg.getByText('Có báo lệch')).toBeVisible()
  await expect(dlg.getByRole('button', { name: 'Nhận hàng' })).toHaveCount(0)
  await dlg.getByRole('button', { name: 'Gỡ / đóng báo lệch' }).click()
  const res = page.getByRole('dialog', { name: 'Gỡ / đóng báo lệch' })
  await res.getByLabel('Cách xử lý (bắt buộc)').fill('Đếm lại đủ 4')
  await res.getByRole('button', { name: 'Lưu' }).click()
  await dlg.getByRole('button', { name: 'Nhận hàng' }).click()
  await expect(dlg.getByText('Đã nhận', { exact: true })).toBeVisible()
  expect(await onHand(b2)).toBe('4')
})

test('S21: 2 người cùng sửa 1 phiếu tạm → người lưu sau được báo, không ghi đè', async ({ page }) => {
  const targets = (await call('GET', '/api/v1/inventory/transfers/targets')).items
  const toWh = targets.find((t: { branchId: string }) => t.branchId === b2).warehouses[0].id
  const body = (qty: string) => ({
    fromWarehouseId: w1,
    toWarehouseId: toWh,
    lines: [{ productId: P.id, qty }],
  })
  const d = await call(
    'POST',
    '/api/v1/inventory/transfers',
    { action: 'draft', ...body('1') },
    crypto.randomUUID(),
  )
  // Người A mở phiếu trên web
  await loginWeb(page, /CN1/)
  await page.goto(`/transfers/${d.docId}/edit`)
  const qty = page.getByRole('textbox', { name: `SL chuyển ${P.code}` })
  await expect(qty).toHaveValue('1')
  // Người B lưu phiếu trước (qua API)
  const r = await ctx.fetch(`${API}/api/v1/inventory/transfers/${d.docId}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'x-branch-id': b1 },
    data: body('2'),
  })
  expect(r.status()).toBe(200)
  // A lưu bản cũ → báo, phiếu giữ bản của B
  await qty.fill('3')
  await page.getByRole('button', { name: 'Lưu tạm' }).click()
  await expect(page.getByRole('alert')).toContainText('người khác')
  const now = await call('GET', `/api/v1/inventory/transfers/${d.docId}`)
  expect(now.lines[0].qty).toBe('2')
})
