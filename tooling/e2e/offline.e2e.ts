/**
 * S19 — bán offline: rút mạng giữa lúc bán, bán 5 hóa đơn (mã HDO-<mã máy>-<số>, trừ tồn đệm, vượt tồn vẫn bán),
 * cắm lại mạng → máy tự gửi → máy chủ có đủ 5 hóa đơn. (Cảnh báo bán âm kho kiểm ở test tích hợp — cần worker sự kiện.)
 */
import { type APIRequestContext, type Page, expect, request, test } from '@playwright/test'
import { API_PORT, POS_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'

const API = `http://localhost:${API_PORT}`
const POS = `http://localhost:${POS_PORT}`

let ctx: APIRequestContext
let token = ''
let b1 = ''
const H = () => ({ authorization: `Bearer ${token}`, 'x-branch-id': b1 })
const call = async (method: 'GET' | 'POST', path: string, data?: unknown, key?: string) => {
  const r = await ctx.fetch(API + path, {
    method,
    headers: { ...H(), ...(key ? { 'idempotency-key': key } : {}) },
    ...(data === undefined ? {} : { data }),
  })
  const body = r.status() === 204 ? null : await r.json()
  if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`)
  return body
}

const RUN = Date.now().toString().slice(-6)
let device = ''
let barcode = ''
let productId = ''

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm offline E2E ${RUN}` })
  barcode = `893888${RUN}1`
  productId = (
    await call('POST', '/api/v1/catalog/products', {
      name: `Bánh offline ${RUN}`,
      categoryId: cat.id,
      basePrice: '12000',
      barcode,
      unitName: 'Gói',
    })
  ).id
  const wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean; branchId: string }) => w.isDefault && w.branchId === b1,
  ).id
  // Tồn 3 — máy offline bán 5 → vượt tồn vẫn bán, máy chủ nhận và tạo cảnh báo bán âm kho.
  await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    { action: 'complete', warehouseId: wh, lines: [{ productId, qty: '3', unitPrice: '8000' }] },
    crypto.randomUUID(),
  )
  device = (await call('POST', '/api/v1/platform/devices', { name: `Quầy offline E2E ${RUN}` })).code
})
test.afterAll(async () => ctx.dispose())

const search = (page: Page) => page.getByRole('combobox', { name: 'Tìm hàng' })

test('rút mạng giữa lúc bán, bán 5 hóa đơn, cắm lại mạng → máy chủ có đủ 5 hóa đơn', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto(POS)
  await page.getByLabel('Tên đăng nhập').fill('thungan')
  await page.keyboard.press('Tab')
  await page.keyboard.type('123456')
  await page.keyboard.press('Tab')
  await page.keyboard.type(device)
  await page.keyboard.press('Enter')
  await expect(search(page)).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(page)
  const net = page.getByRole('status', { name: 'Trạng thái mạng' })
  await expect(net).toHaveText('Online')
  // Đang bán dở thì rút mạng.
  await page.keyboard.press('F3')
  await page.keyboard.type(barcode)
  await page.keyboard.press('Enter')
  await expect(page.locator('tr[data-line]')).toHaveCount(1)
  await context.setOffline(true)
  await expect(net).toHaveText('Offline', { timeout: 20_000 })
  await expect(page.getByText('Đang bán offline')).toBeVisible()

  for (let i = 1; i <= 5; i++) {
    if (i > 1) {
      await page.keyboard.press('F3')
      await page.keyboard.type(barcode)
      await page.keyboard.press('Enter')
      await expect(page.locator('tr[data-line]')).toHaveCount(1)
    }
    await page.keyboard.press('F9')
    await expect(page.getByText(new RegExp(`Đã lưu hóa đơn offline HDO-${device}-0+${i}\\b`))).toBeVisible()
    await expect(page.locator('tr[data-line]')).toHaveCount(0)
  }
  // Hàng thứ 4, 5 vượt tồn trên máy → cảnh báo nhưng vẫn bán.
  await expect(page.getByText(/Vượt tồn trên máy/).first()).toBeVisible()
  await expect(page.getByTestId('offline-queue')).toHaveText('5 chờ gửi')
  // Hóa đơn chưa gửi: chỉ xem / in lại.
  await page.getByTestId('offline-queue').click()
  const dlg = page.getByRole('dialog', { name: 'Hóa đơn offline trên máy' })
  await expect(dlg.getByRole('row')).toHaveCount(6)
  await expect(dlg).toContainText('Chờ gửi')
  await page.keyboard.press('Escape')

  // Cắm lại mạng → máy tự gửi theo thứ tự.
  await context.setOffline(false)
  await expect
    .poll(
      async () => {
        const items: { code: string }[] = (await call('GET', '/api/v1/sales/invoices?limit=50')).items
        return items.filter((x) => x.code.startsWith(`HDO-${device}-`)).length
      },
      { timeout: 45_000 },
    )
    .toBe(5)
  const items: { code: string; total: string }[] = (await call('GET', '/api/v1/sales/invoices?limit=50'))
    .items
  const mine = items.filter((x) => x.code.startsWith(`HDO-${device}-`))
  expect(mine.every((x) => x.total === '12000')).toBe(true)
  expect(mine.map((x) => x.code).sort()).toEqual(
    [1, 2, 3, 4, 5].map((n) => `HDO-${device}-${String(n).padStart(6, '0')}`),
  )
  await expect(page.getByTestId('offline-queue')).toHaveCount(0, { timeout: 20_000 })
  // Tồn máy chủ 3 − 5 = −2 (hóa đơn offline luôn được nhận — QĐ-03).
  const st = await call('GET', `/api/v1/inventory/stock?productIds=${productId}`).catch(() => null)
  if (st?.items?.[0]?.onHand !== undefined) expect(st.items[0].onHand).toMatch(/^-2/)
})
