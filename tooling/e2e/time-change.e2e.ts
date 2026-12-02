/**
 * S18 — Chủ cửa hàng đổi thời gian hóa đơn: mở hóa đơn → Đổi thời gian → Xem trước (số dòng sổ kho, tính ngay) → Đổi.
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
/** Giờ Việt Nam dạng ô datetime-local. */
const vnLocal = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 19)

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm đổi giờ E2E ${RUN}` })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: `Bánh đổi giờ E2E ${RUN}`,
    categoryId: cat.id,
    basePrice: '15000',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC đổi giờ E2E ${RUN}` })
  const wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean }) => w.isDefault,
  ).id
  const pn = await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup.id,
      lines: [{ productId: p.id, qty: '20', unitPrice: '9000' }],
    },
    crypto.randomUUID(),
  )
  // Hàng đã nhập từ 3 giờ trước (đổi bằng API) → hóa đơn dời về 1 giờ trước vẫn có hàng.
  await call(
    'POST',
    '/api/v1/platform/txn-time/change',
    { docType: 'PN', docId: pn.docId, newTime: new Date(Date.now() - 3 * 3600_000).toISOString() },
    crypto.randomUUID(),
  )
  code = (
    await call(
      'POST',
      '/api/v1/sales/invoices',
      { lines: [{ productId: p.id, qty: '2' }], payments: [{ method: 'CASH', amount: '30000' }] },
      crypto.randomUUID(),
    )
  ).code
})

test('Chủ cửa hàng đổi thời gian hóa đơn: xem trước rồi đổi', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await page.goto('/invoices')
  await page.getByRole('textbox', { name: 'Tìm hóa đơn' }).fill(code)
  await page.getByRole('row', { name: new RegExp(code) }).click()
  await page.getByRole('button', { name: 'Đổi thời gian' }).click()
  const dlg = page.getByRole('dialog', { name: `Đổi thời gian ${code}` })
  await dlg.getByLabel('Thời gian mới (giờ Việt Nam)').fill(vnLocal(new Date(Date.now() - 3600_000)))
  await dlg.getByRole('button', { name: 'Xem trước' }).click()
  await expect(dlg.getByTestId('time-change-preview')).toContainText('tính ngay')
  await dlg.getByRole('button', { name: 'Đổi thời gian' }).click()
  await expect(page.getByText('Đã đổi thời gian và tính lại giá vốn')).toBeVisible()
})
