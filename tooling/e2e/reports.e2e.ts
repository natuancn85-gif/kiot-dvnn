/**
 * S17 — báo cáo: bán 2 hóa đơn, hủy 1 → Tổng quan hiện số liệu; Cuối ngày có dòng hủy (ghi âm) và hàng đã bán;
 * Chứng từ đã hủy có lý do; Bán hàng theo hàng hóa có hàng vừa bán.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const RUN = Date.now().toString().slice(-6)
let ctx: APIRequestContext
let token = ''
let b1 = ''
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
const NAME = `Nước báo cáo E2E ${RUN}`
let keep = ''
let cancelled = ''

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm báo cáo E2E ${RUN}` })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: NAME,
    categoryId: cat.id,
    basePrice: '15000',
  })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC báo cáo E2E ${RUN}` })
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
      lines: [{ productId: p.id, qty: '20', unitPrice: '9000' }],
    },
    crypto.randomUUID(),
  )
  const sell = (qty: string, amount: string) =>
    call(
      'POST',
      '/api/v1/sales/invoices',
      { lines: [{ productId: p.id, qty }], payments: [{ method: 'CASH', amount }] },
      crypto.randomUUID(),
    )
  keep = (await sell('3', '45000')).code
  const c = await sell('2', '30000')
  cancelled = c.code
  await call(
    'POST',
    `/api/v1/sales/invoices/${c.docId}/cancel`,
    { reason: `Khách đổi ý ${RUN}` },
    crypto.randomUUID(),
  )
})

test('Tổng quan, cuối ngày, chứng từ đã hủy, bán hàng theo hàng', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
  await expect(page.getByTestId('kpis')).toContainText('Doanh thu thuần hôm nay')
  await expect(page.getByRole('img', { name: 'Doanh thu thuần theo giờ' })).toBeVisible()

  await page.goto('/reports/end-of-day')
  await expect(page.getByTestId('eod-summary')).toContainText('Doanh thu thuần')
  await page.getByRole('tab', { name: 'Bán hàng' }).click()
  const rows = page.locator('tr', { hasText: cancelled })
  await expect(rows).toHaveCount(2) // dòng lập + dòng hủy (ghi âm, cùng giá trị)
  const net = (r: ReturnType<typeof page.locator>) => r.locator('td').nth(7).innerText()
  const posted = await net(rows.filter({ hasNotText: 'Hủy' }))
  expect(posted).not.toBe('0')
  expect(await net(rows.filter({ hasText: 'Hủy' }))).toBe(`-${posted}`)
  // Doanh thu trước thuế: bảng tổng hợp ngày = cột "DT thuần" của chứng từ (giá có thể đã gồm VAT).
  const keepNet = await net(page.locator('tr', { hasText: keep }))
  await page.getByRole('tab', { name: 'Hàng hóa' }).click()
  await expect(page.locator('tr', { hasText: NAME })).toContainText(keepNet) // 5 bán − 2 hủy = đúng hóa đơn còn lại

  await page.goto('/reports/cancelled')
  await expect(page.locator('tr', { hasText: cancelled })).toContainText(`Khách đổi ý ${RUN}`)

  await page.goto('/reports/sales')
  await page.getByLabel('Xem theo').selectOption('product')
  await expect(page.locator('tr', { hasText: NAME })).toContainText(keepNet)

  // Gói 6: theo nhân viên bán (admin lập), xuất nhập tồn của hàng (bán 5, hủy 2 → xuất 3).
  await page.getByLabel('Xem theo').selectOption('staff')
  await expect(page.getByRole('columnheader', { name: 'Nhân viên bán' })).toBeVisible()
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await page.goto('/reports/inventory')
  await expect(page.getByRole('heading', { name: 'Xuất nhập tồn' })).toBeVisible()
  await page.getByLabel('Tìm hàng').fill(NAME)
  await expect(page.locator('tr', { hasText: NAME })).toBeVisible()
})
