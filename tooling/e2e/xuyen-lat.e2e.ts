/**
 * S20 — test giao diện xuyên lát 1–3: "một ngày của cửa hàng" trên 1 mặt hàng mới, đi qua đủ các màn hình thật:
 *   nhập hàng (web) → bán (máy bán) → trả hàng (web) → chuyển hàng CN1 → CN2 + nhận (web, 2 chi nhánh) → kiểm kho (web)
 *   → bán offline rồi có mạng lại (máy bán) → báo cáo cuối ngày theo hàng (web).
 * Sau mỗi bước kiểm tồn qua API; cuối cùng kiểm số trên báo cáo = số tính tay.
 */
import { type APIRequestContext, type Page, expect, request, test } from '@playwright/test'
import { API_PORT, POS_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'

const API = `http://localhost:${API_PORT}`
const POS = `http://localhost:${POS_PORT}`

let ctx: APIRequestContext
let token = ''
let b1 = ''
let b2 = ''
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

const RUN = Date.now().toString().slice(-6)
const NAME = `Cà phê xuyên lát ${RUN}`
const SUP = `NCC xuyên lát ${RUN}`
const P = { id: '', code: '', barcode: `897${RUN}1` }
let device = ''
let saleCode = ''
const onHand = async (branch: string) =>
  (await call('GET', `/api/v1/inventory/stock/${P.id}`, undefined, undefined, branch)).branches.find(
    (b: { branchId: string }) => b.branchId === branch,
  )?.onHand ?? '0'

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { code: string }) => b.code === 'CN1').id
  b2 = l.branches.find((b: { code: string }) => b.code === 'CN2').id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm xuyên lát ${RUN}` })
  const p = await call('POST', '/api/v1/catalog/products', {
    name: NAME,
    categoryId: cat.id,
    basePrice: '20000',
    barcode: P.barcode,
  })
  P.id = p.id
  P.code = p.code
  await call('POST', '/api/v1/partners/suppliers', { name: SUP })
  device = (await call('POST', '/api/v1/platform/devices', { name: `Quầy xuyên lát ${RUN}` })).code
})
test.afterAll(async () => ctx.dispose())

async function loginWeb(page: Page, branch: RegExp) {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await page.getByRole('button', { name: branch }).click()
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
}
const search = (page: Page) => page.getByRole('combobox', { name: 'Tìm hàng' })
async function loginPos(page: Page) {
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
}
async function scan(page: Page, times = 1) {
  await page.keyboard.press('F3')
  for (let i = 0; i < times; i++) {
    await page.keyboard.type(P.barcode)
    await page.keyboard.press('Enter')
  }
  await expect(page.locator('tr[data-line]')).toHaveCount(1)
}

test('1. web: nhập 30 × 12.000 → tồn CN1 30', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/purchase-receipts')
  await page.getByRole('button', { name: '+ Nhập hàng' }).click()
  await page.getByRole('combobox', { name: 'Tìm nhà cung cấp' }).fill(SUP)
  await page.getByRole('option', { name: new RegExp(SUP) }).click()
  await page.getByRole('combobox', { name: 'Tìm hàng nhập' }).fill(P.barcode)
  await page.getByRole('option', { name: new RegExp(NAME) }).click()
  await page.getByRole('textbox', { name: /^SL / }).fill('30')
  await page.getByRole('textbox', { name: /^Đơn giá / }).fill('12000')
  await expect(page.getByTestId('total-payable')).toHaveText('360.000')
  await page.getByRole('button', { name: 'Hoàn thành' }).click()
  await expect(page.getByRole('heading', { name: 'Phiếu nhập hàng' })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(SUP) }).first()).toContainText('Đã nhập hàng')
  expect(await onHand(b1)).toBe('30')
})

test('2. máy bán: quét 3 lần → F9 → hóa đơn 60.000, tồn 27', async ({ page }) => {
  await loginPos(page)
  await scan(page, 3)
  await expect(page.getByRole('textbox', { name: 'Số lượng dòng 1' })).toHaveValue('3')
  await expect(page.getByTestId('payable')).toHaveText('60.000')
  await page.keyboard.press('F9')
  const done = page.getByText(/Đã lập hóa đơn HD\S+/)
  await expect(done).toBeVisible()
  saleCode = ((await done.textContent()) ?? '').match(/HD\S+/)![0]
  expect(await onHand(b1)).toBe('27')
})

test('3. web: trả 1 trên hóa đơn vừa bán → hoàn 20.000, tồn 28', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/invoices')
  await page.getByRole('textbox', { name: 'Tìm hóa đơn' }).fill(saleCode)
  await page.getByRole('row', { name: new RegExp(saleCode) }).click()
  await page
    .getByRole('dialog', { name: `Hóa đơn ${saleCode}` })
    .getByRole('button', { name: 'Trả hàng' })
    .click()
  await page.getByRole('textbox', { name: /^SL trả / }).fill('1')
  await expect(page.getByTestId('refund-payable')).toHaveText('20.000')
  await page.getByRole('button', { name: 'Trả hàng', exact: true }).click()
  await expect(page.getByRole('row', { name: new RegExp(saleCode) }).first()).toContainText('Đã trả')
  expect(await onHand(b1)).toBe('28')
})

test('4. web: chuyển 5 sang CN2 → CN2 nhận đủ → CN1 23, CN2 5', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/transfers/new')
  await page.getByLabel('Chi nhánh nhận').selectOption(b2)
  await page.getByRole('combobox', { name: 'Tìm hàng chuyển' }).fill(P.barcode)
  await expect(page.getByRole('option', { name: new RegExp(P.code) })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: `SL chuyển ${P.code}` }).fill('5')
  await page.getByRole('button', { name: 'Gửi hàng' }).click()
  const sent = page.getByRole('dialog', { name: /Chuyển hàng CH/ })
  await expect(sent.getByText('Đang chuyển')).toBeVisible()
  expect(await onHand(b1)).toBe('23')

  await loginWeb(page, /CN2/)
  await page.goto('/transfers')
  await page.getByRole('tab', { name: 'Chuyển đến' }).click()
  const t = (await call('GET', `/api/v1/inventory/transfers?direction=out&q=${P.code}`)).items[0].code
  await page.getByRole('row', { name: new RegExp(t) }).click()
  const dlg = page.getByRole('dialog', { name: `Chuyển hàng ${t}` })
  await dlg.getByRole('button', { name: 'Nhận hàng' }).click()
  await expect(dlg.getByText('Đã nhận', { exact: true })).toBeVisible()
  expect(await onHand(b2)).toBe('5')
})

test('5. web: kiểm kho CN1 đếm 22 (tồn 23) → cân bằng, tồn 22', async ({ page }) => {
  await loginWeb(page, /CN1/)
  await page.goto('/stocktakes')
  await page.getByRole('button', { name: '+ Kiểm kho' }).click()
  await page
    .getByRole('dialog', { name: 'Tạo phiếu kiểm kho' })
    .getByRole('button', { name: 'Tạo phiếu' })
    .click()
  await expect(page.getByRole('heading', { name: /Kiểm kho KK/ })).toBeVisible()
  await page.getByRole('combobox', { name: 'Quét / tìm hàng để đếm' }).fill(P.barcode)
  await expect(page.getByRole('option', { name: new RegExp(P.code) })).toBeVisible()
  await page.keyboard.press('Enter')
  const actual = page.getByRole('textbox', { name: `Thực tế ${P.code}` })
  await actual.fill('22')
  await actual.press('Enter')
  await expect(page.getByRole('row', { name: new RegExp(P.code) })).toContainText('-1')
  await page.getByRole('button', { name: 'Hoàn thành' }).click()
  const confirm = page.getByRole('dialog', { name: /Hoàn thành KK/ })
  await confirm.getByRole('button', { name: 'Hoàn thành' }).click()
  await expect(page.getByText('Đã cân bằng kho').first()).toBeVisible()
  expect(await onHand(b1)).toBe('22')
})

test('6. máy bán: mất mạng, bán 2 → có mạng lại → máy chủ nhận HDO, tồn 20', async ({ page, context }) => {
  await loginPos(page)
  const net = page.getByRole('status', { name: 'Trạng thái mạng' })
  await expect(net).toHaveText('Online')
  await scan(page)
  await context.setOffline(true)
  await expect(net).toHaveText('Offline', { timeout: 20_000 })
  await page.getByRole('textbox', { name: 'Số lượng dòng 1' }).fill('2')
  await expect(page.getByTestId('payable')).toHaveText('40.000')
  await page.keyboard.press('F9')
  await expect(page.getByText(new RegExp(`Đã lưu hóa đơn offline HDO-${device}-0+1\\b`))).toBeVisible()
  await context.setOffline(false)
  await expect.poll(async () => onHand(b1), { timeout: 45_000 }).toBe('20')
  const inv = (await call('GET', `/api/v1/sales/invoices?q=HDO-${device}`)).items[0]
  expect(inv.total).toBe('40000')
})

test('7. web: cuối ngày theo hàng = tính tay (bán 5, trả 1, DT thuần 80.000, giá vốn 48.000)', async ({
  page,
}) => {
  await loginWeb(page, /CN1/)
  await page.goto('/reports/end-of-day')
  await page.getByRole('tab', { name: 'Hàng hóa' }).click()
  const row = page.locator('tr', { hasText: NAME })
  await expect(row).toBeVisible()
  const cells = row.locator('td')
  await expect(cells.nth(3)).toHaveText('5') // SL bán: 3 online + 2 offline
  await expect(cells.nth(4)).toHaveText('1') // SL trả
  await expect(cells.nth(5)).toHaveText('80.000') // 100.000 − 20.000
  await expect(cells.nth(6)).toHaveText('48.000') // (5 − 1) × 12.000 — chuyển hàng / kiểm kho không phải giá vốn bán
})
