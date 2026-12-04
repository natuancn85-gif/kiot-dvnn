/**
 * S14 — kho trên web: kiểm kho (quét hàng, sửa số thực tế, bán xen ngang → hộp hoàn thành báo chứng từ xen ngang,
 * cân bằng theo tồn lúc đếm), xuất hủy (phiếu hoàn thành, giá trị theo giá vốn), thẻ kho mở chứng từ gốc.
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
let wh = ''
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
const P: Record<string, { id: string; code: string; barcode: string }> = {}
const onHand = async (productId: string) =>
  (await call('GET', `/api/v1/inventory/stock/${productId}`)).branches[0]?.onHand ?? '0'

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  wh = (await call('GET', '/api/v1/platform/warehouses')).items.find(
    (w: { isDefault: boolean; branchId: string }) => w.isDefault && w.branchId === b1,
  ).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm kho E2E ${RUN}` })
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC kho E2E ${RUN}` })
  for (const [k, name, n] of [
    ['milk', 'Sữa kiểm E2E', '1'],
    ['cake', 'Bánh hủy E2E', '2'],
  ] as const) {
    const barcode = `895${RUN}${n}`
    const p = await call('POST', '/api/v1/catalog/products', {
      name: `${name} ${RUN}`,
      categoryId: cat.id,
      basePrice: '20000',
      barcode,
    })
    P[k] = { id: p.id, code: p.code, barcode }
  }
  await call(
    'POST',
    '/api/v1/purchasing/purchase-receipts',
    {
      action: 'complete',
      warehouseId: wh,
      supplierId: sup.id,
      lines: [
        { productId: P.milk!.id, qty: '10', unitPrice: '10000' },
        { productId: P.cake!.id, qty: '10', unitPrice: '5000' },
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

test('kiểm kho: tồn 10, đếm 8, bán xen ngang 2 → hoàn thành báo chứng từ xen ngang → tồn 6; thẻ kho mở phiếu KK', async ({
  page,
}) => {
  await loginWeb(page)
  await page.goto('/stocktakes')
  await page.getByRole('button', { name: '+ Kiểm kho' }).click()
  await page
    .getByRole('dialog', { name: 'Tạo phiếu kiểm kho' })
    .getByRole('button', { name: 'Tạo phiếu' })
    .click()
  await expect(page.getByRole('heading', { name: /Kiểm kho KK/ })).toBeVisible()
  const code = ((await page.getByRole('heading', { name: /Kiểm kho KK/ }).textContent()) ?? '').match(
    /KK\d+/,
  )![0]
  // Quét mã vạch → cộng thêm 1 → sửa thành 8.
  await page.getByRole('combobox', { name: 'Quét / tìm hàng để đếm' }).fill(P.milk!.barcode)
  await expect(page.getByRole('option', { name: new RegExp(P.milk!.code) })).toBeVisible()
  await page.keyboard.press('Enter')
  const actual = page.getByRole('textbox', { name: `Thực tế ${P.milk!.code}` })
  await expect(actual).toHaveValue('1')
  await actual.fill('8')
  await actual.press('Enter')
  const row = page.getByRole('row', { name: new RegExp(P.milk!.code) })
  await expect(row).toContainText('-2')
  // Bán 2 trong lúc đang kiểm.
  const inv = await call(
    'POST',
    '/api/v1/sales/invoices',
    { lines: [{ productId: P.milk!.id, qty: '2' }], payments: [{ method: 'CASH', amount: '40000' }] },
    crypto.randomUUID(),
  )
  await page.getByRole('button', { name: 'Hoàn thành' }).click()
  const dlg = page.getByRole('dialog', { name: /Hoàn thành KK/ })
  await expect(dlg.getByText('Có chứng từ xen ngang')).toBeVisible()
  await expect(dlg.getByRole('link', { name: inv.code })).toBeVisible()
  await dlg.getByRole('button', { name: 'Hoàn thành' }).click()
  await expect(page.getByText('Đã cân bằng kho').first()).toBeVisible()
  expect(await onHand(P.milk!.id)).toBe('6')

  await page.goto(`/inventory/stock-card?productId=${P.milk!.id}`)
  await page.getByRole('link', { name: code }).click()
  await expect(page.getByRole('heading', { name: new RegExp(`Kiểm kho ${code}`) })).toBeVisible()
})

test('xuất hủy: chọn lý do, quét hàng, SL 3 → hoàn thành → tồn 7, giá trị 15.000', async ({ page }) => {
  await loginWeb(page)
  await page.goto('/disposals')
  await page.getByRole('button', { name: '+ Xuất hủy' }).click()
  // Chờ form mở: trang danh sách cũng có ô lọc "Lý do hủy" (chọn nhiều — CR-039), nên tìm đúng ô chọn của form.
  await page.getByRole('combobox', { name: 'Lý do hủy', exact: true }).selectOption({ label: 'Hết hạn' })
  await page.getByRole('combobox', { name: 'Tìm hàng xuất' }).fill(P.cake!.barcode)
  await expect(page.getByRole('option', { name: new RegExp(P.cake!.code) })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: `SL ${P.cake!.code}` }).fill('3')
  // H11 (KV-059): giá vốn / giá trị từng dòng hiện ngay lúc lập phiếu.
  await expect(page.getByTestId(`gia-tri-${P.cake!.code}`)).toHaveText('15.000')
  await page.getByRole('button', { name: 'Hoàn thành' }).click()
  const dlg = page.getByRole('dialog', { name: /Xuất hủy XH/ })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByText('15.000').first()).toBeVisible()
  expect(await onHand(P.cake!.id)).toBe('7')
})
