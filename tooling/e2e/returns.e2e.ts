/**
 * S13 — trả hàng trên web (theo hóa đơn, tiền hoàn do máy chủ tính) và đổi hàng trên máy bán (F7 thêm hàng đổi, F9 hoàn tất).
 */
import { type APIRequestContext, type Page, expect, request, test } from '@playwright/test'
import { API_PORT, POS_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
const POS = `http://localhost:${POS_PORT}`
const RUN = Date.now().toString().slice(-6)
test.describe.configure({ mode: 'serial' })

let ctx: APIRequestContext
let token = ''
let b1 = ''
const call = async (method: 'GET' | 'POST' | 'PUT', path: string, data?: unknown, key?: string) => {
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
const P: Record<string, { id: string; barcode: string }> = {}
let supName = ''
const sellOne = async (productId: string, qty: string, payable: string) =>
  call(
    'POST',
    '/api/v1/sales/invoices',
    { lines: [{ productId, qty }], payments: [{ method: 'CASH', amount: payable }] },
    crypto.randomUUID(),
  )

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm trả E2E ${RUN}` })
  for (const [k, name, price] of [
    ['shirt', 'Áo trả E2E', '300000'],
    ['coat', 'Áo khoác E2E', '500000'],
  ] as const) {
    const barcode = `894${RUN}${k === 'shirt' ? '1' : '2'}`
    const p = await call('POST', '/api/v1/catalog/products', {
      name: `${name} ${RUN}`,
      categoryId: cat.id,
      basePrice: price,
      barcode,
    })
    P[k] = { id: p.id, barcode }
  }
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC trả E2E ${RUN}` })
  supName = sup.name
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
      lines: [
        { productId: P.shirt!.id, qty: '10', unitPrice: '200000' },
        { productId: P.coat!.id, qty: '10', unitPrice: '350000' },
      ],
    },
    crypto.randomUUID(),
  )
})
test.afterAll(async () => ctx.dispose())

async function loginWeb(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible()
}

test('web: hóa đơn → Trả hàng → nhập SL → tiền hoàn do máy chủ tính → phiếu TH ở danh sách', async ({
  page,
}) => {
  const inv = await sellOne(P.shirt!.id, '2', '600000')
  await loginWeb(page)
  await page.goto('/invoices')
  await page.getByRole('textbox', { name: 'Tìm hóa đơn' }).fill(inv.code)
  await page.getByRole('row', { name: new RegExp(inv.code) }).click()
  const dlg = page.getByRole('dialog', { name: `Hóa đơn ${inv.code}` })
  await dlg.getByRole('button', { name: 'Trả hàng' }).click()
  await expect(page.getByText(`Hóa đơn ${inv.code}`)).toBeVisible()
  await page.getByRole('textbox', { name: /^SL trả / }).fill('1')
  await expect(page.getByTestId('refund-payable')).toHaveText('300.000')
  await page.getByRole('button', { name: 'Trả hàng', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Trả hàng' })).toBeVisible()
  const row = page.getByRole('row', { name: new RegExp(inv.code) }).first()
  await expect(row).toContainText('300.000')
  await expect(row).toContainText('Đã trả')
})

test('máy bán: trả hàng + F7 đổi hàng → khách trả thêm 200.000 → 1 phiếu trả + 1 hóa đơn mới', async ({
  page,
}) => {
  const inv = await sellOne(P.shirt!.id, '1', '300000')
  await page.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto(POS)
  await page.getByLabel('Tên đăng nhập').fill('thungan')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox', { name: 'Tìm hàng' })).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(page)
  await page.getByRole('button', { name: 'Trả hàng' }).click()
  await page.getByRole('textbox', { name: 'Tìm hóa đơn cần trả' }).fill(inv.code)
  await expect(page.getByRole('button', { name: `Chọn ${inv.code}` })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'SL trả dòng 1' })).toBeFocused()
  await page.keyboard.type('1')
  await page.keyboard.press('F7')
  await page.locator('#p-ex-search input').focus()
  await page.keyboard.type(P.coat!.barcode)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('return-diff')).toHaveText('200.000')
  await page.keyboard.press('F9')
  await expect(page.getByText(/Đã lập TH\S+ \+ HD/)).toBeVisible()
  const ret = (await call('GET', `/api/v1/sales/returns?q=${inv.code}`)).items[0]
  expect(ret.type).toBe('EXCHANGE')
  expect(ret.exchangeInvoice.code).toMatch(/^HD/)
})

test('web: trả hàng nhập NHANH (không theo phiếu nhập) — kho mặc định tự chọn, nút bật khi đủ thông tin (CR-044, T4)', async ({
  page,
}) => {
  await loginWeb(page)
  await page.goto('/purchase-returns/new')
  await expect(page.getByTestId('pr-hint')).toHaveText('Chọn nhà cung cấp')
  await page.getByRole('combobox', { name: 'Tìm nhà cung cấp' }).fill(supName)
  await page
    .getByRole('option', { name: new RegExp(supName) })
    .first()
    .click()
  await expect(page.getByTestId('pr-hint')).toHaveText('Thêm hàng cần trả')
  await page.getByRole('combobox', { name: 'Tìm hàng trả' }).fill(P.coat!.barcode)
  await page
    .getByRole('option', { name: new RegExp(`Áo khoác E2E ${RUN}`) })
    .first()
    .click()
  const btn = page.getByRole('button', { name: 'Trả hàng nhập', exact: true })
  await expect(btn).toBeEnabled()
  await btn.click()
  // Form và danh sách cùng tiêu đề "Trả hàng nhập" → chờ quay về danh sách (lưu xong mới chuyển trang).
  await expect(page).toHaveURL(/\/purchase-returns$/)
  const r = (await call('GET', '/api/v1/purchasing/purchase-returns?limit=5')).items[0]
  expect(r.code).toMatch(/^THN/)
  expect(r.supplierName ?? r.supplier?.name).toBe(supName)
})

test('máy bán: gõ SL trả rồi bấm F9 NGAY (tiền hoàn chưa tính xong) → vẫn lập phiếu, không bị nuốt phím (CR-044, T8)', async ({
  page,
}) => {
  const inv = await sellOne(P.shirt!.id, '1', '300000')
  await page.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto(POS)
  await page.getByLabel('Tên đăng nhập').fill('thungan')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('combobox', { name: 'Tìm hàng' })).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(page)
  await page.getByRole('button', { name: 'Trả hàng' }).click()
  await page.getByRole('textbox', { name: 'Tìm hóa đơn cần trả' }).fill(inv.code)
  await expect(page.getByRole('button', { name: `Chọn ${inv.code}` })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'SL trả dòng 1' })).toBeFocused()
  await page.keyboard.type('1')
  await page.keyboard.press('F9') // ngay lập tức — báo giá còn đang chờ 200 ms
  await expect(page.getByText(/Đã lập TH\S+/)).toBeVisible()
  const ret = (await call('GET', `/api/v1/sales/returns?q=${inv.code}`)).items[0]
  expect(ret.code).toMatch(/^TH/)
})
