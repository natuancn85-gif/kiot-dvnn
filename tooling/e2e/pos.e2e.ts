/**
 * S12 — màn hình bán hàng POS, chạy bằng bàn phím: quét 3 lần → SL 3; F6 → nhập SL hàng cân; giảm %; thuế;
 * số trên máy = số máy chủ (không PRICE_CHANGED); tab giữ khi tải lại; F8 khách đưa → tiền thừa; F9 thanh toán;
 * giá đổi trên máy chủ → hộp "Giá đã thay đổi"; khách lẻ trả thiếu bị chặn → F4 thêm khách → ghi nợ; chia 2 phương thức.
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
const call = async (method: 'GET' | 'POST' | 'PUT', path: string, data?: unknown, key?: string) => {
  const r = await ctx.fetch(API + path, {
    method,
    headers: { ...H(), ...(key ? { 'idempotency-key': key } : {}) },
    ...(data === undefined ? {} : { data }),
  })
  const body = r.status() === 204 ? null : await r.json()
  if (!r.ok()) throw new Error(`${method} ${path} → ${r.status()} ${JSON.stringify(body)}`)
  return body
}

const P: Record<string, { id: string; barcode: string }> = {}
// Chạy lại beforeAll (thử lại sau lỗi) không đụng tên / mã vạch đã có.
const RUN = Date.now().toString().slice(-6)
test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  ctx = await request.newContext()
  const l = await (
    await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  ).json()
  token = l.accessToken
  b1 = l.branches.find((b: { name: string }) => /CN1|1/.test(b.name)).id
  const cat = await call('POST', '/api/v1/catalog/categories', { name: `Nhóm POS E2E ${RUN}` })
  const mk = async (k: string, name: string, price: string, barcode: string, unitName = 'Cái') => {
    const p = await call('POST', '/api/v1/catalog/products', {
      name,
      categoryId: cat.id,
      basePrice: price,
      barcode,
      unitName,
    })
    P[k] = { id: p.id, barcode }
  }
  await mk('soda', `Nước ngọt POS ${RUN}`, '10000', `893999${RUN}1`)
  await mk('pork', `Thịt heo POS ${RUN}`, '10005', `893999${RUN}2`, 'kg')
  await mk('rice', `Gạo POS ${RUN}`, '150000', `893999${RUN}3`)
  const sup = await call('POST', '/api/v1/partners/suppliers', { name: `NCC POS E2E ${RUN}` })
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
        { productId: P.soda!.id, qty: '100', unitPrice: '7000' },
        { productId: P.pork!.id, qty: '20', unitPrice: '8000' },
        { productId: P.rice!.id, qty: '20', unitPrice: '120000' },
      ],
    },
    crypto.randomUUID(),
  )
  await call('POST', '/api/v1/cashbook/funds', {
    type: 'BANK',
    name: `VCB quầy ${RUN}`,
    bankName: 'VCB',
    accountNumber: '0071000123',
    branchIds: [b1],
  })
  // Thuế: bật VAT, giá đã gồm thuế, 8% — số trên máy bán phải khớp máy chủ.
  await call('PUT', '/api/v1/platform/settings', [
    { scope: 'SYSTEM', key: 'vat_enabled', value: true },
    { scope: 'SYSTEM', key: 'vat_default_rate', value: 8 },
    // CR-057: thu ngân không có quyền "Giảm giá hóa đơn" → cho giảm tay tới 100% để thử ô giảm giá trên máy bán.
    { scope: 'SYSTEM', key: 'max_discount_ratio', value: 100 },
  ])
})
test.afterAll(async () => {
  await call('PUT', '/api/v1/platform/settings', [
    { scope: 'SYSTEM', key: 'vat_enabled', value: false },
    { scope: 'SYSTEM', key: 'max_discount_ratio', value: 0 },
  ])
  await ctx.dispose()
})

const payable = (page: Page) => page.getByTestId('payable')
const search = (page: Page) => page.getByRole('combobox', { name: 'Tìm hàng' })

async function loginPos(page: Page) {
  await page.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto(POS)
  await page.getByLabel('Tên đăng nhập').fill('thungan')
  await page.keyboard.press('Tab')
  await page.keyboard.type('123456')
  await page.keyboard.press('Enter')
  await expect(search(page)).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(page)
  await search(page).focus()
}

test('bán bằng bàn phím: quét 3 lần, hàng cân, giảm %, thuế, tab giữ khi tải lại, tiền thừa, F9', async ({
  page,
}) => {
  await loginPos(page)
  // Quét 3 lần cùng mã ("quét là thêm 1") → 1 dòng SL 3.
  await page.keyboard.press('F3')
  for (let i = 0; i < 3; i++) {
    await page.keyboard.type(P.soda!.barcode)
    await page.keyboard.press('Enter')
  }
  await expect(page.locator('tr[data-line]')).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'Số lượng dòng 1' })).toHaveValue('3')
  // F6 → con trỏ nhảy vào ô SL; từ giờ quét xong nhảy vào ô SL: hàng cân 0,335 kg.
  await page.keyboard.press('F6')
  await expect(page.getByRole('textbox', { name: 'Số lượng dòng 1' })).toBeFocused()
  await page.keyboard.press('F3')
  await page.keyboard.type(P.pork!.barcode)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Số lượng dòng 2' })).toBeFocused()
  await page.keyboard.type('0,335')
  await page.keyboard.press('Enter')
  await expect(search(page)).toBeFocused()
  // Giảm 10% dòng hàng cân: bấm đơn giá mở bảng nhỏ (KV-008), đổi kiểu đ → % bằng phím Space.
  await page.getByRole('button', { name: 'Sửa giá dòng 2' }).click()
  await page.getByRole('button', { name: 'Đổi kiểu giảm giá dòng 2' }).focus()
  await page.keyboard.press('Space')
  await page.getByRole('textbox', { name: 'Giảm giá % dòng 2' }).focus()
  await page.keyboard.type('10')
  await page.keyboard.press('Escape')
  // 30.000 + làm tròn(0,335 × 10.005 = 3.352) − 335 = 33.017 (thuế 8% đã gồm trong giá).
  await expect(payable(page)).toHaveText('33.017')
  const q = await call('POST', '/api/v1/sales/invoices/quote', {
    lines: [
      { productId: P.soda!.id, qty: '3' },
      { productId: P.pork!.id, qty: '0.335', lineDiscountRatio: '10' },
    ],
    payments: [{ method: 'CASH', amount: '50000' }],
  })
  expect(q.payable).toBe('33017')
  expect(q.taxMode).toBe('INCLUSIVE')
  await expect(page.getByText('Trong đó thuế GTGT')).toBeVisible()

  // Tab hóa đơn 2 (F1) có hàng → tải lại trang → cả 2 tab còn nguyên.
  await page.keyboard.press('F1')
  await page.keyboard.press('F3')
  await page.keyboard.type(P.rice!.barcode)
  await page.keyboard.press('Enter')
  await page.reload()
  await expect(search(page)).toBeEnabled({ timeout: 30_000 })
  await expect(page.getByRole('tab')).toHaveCount(2)
  await page.getByRole('tab', { name: /Hóa đơn 1/ }).click()
  await expect(payable(page)).toHaveText('33.017')

  // F8 → khách đưa 50.000 → tiền thừa 16.983; F9 thanh toán.
  await page.keyboard.press('F8')
  await page.keyboard.type('50000')
  await expect(page.getByTestId('change')).toHaveText('16.983')
  await page.keyboard.press('F9')
  await expect(page.getByText(/Đã lập hóa đơn HD/)).toBeVisible()
  const inv = (await call('GET', '/api/v1/sales/invoices?limit=1')).items[0]
  expect(inv.total).toBe('33017')
  const d = await call('GET', `/api/v1/sales/invoices/${inv.id}`)
  expect(d.totals).toMatchObject({ customerGiven: '50000', change: '16983', paid: '33017' })
  // Tab đã bán đóng lại, còn tab 2.
  await expect(page.getByRole('tab')).toHaveCount(1)
})

test('giá đổi trên máy chủ → hộp "Giá đã thay đổi" → xác nhận → lập theo số mới', async ({ page }) => {
  await loginPos(page)
  await page.keyboard.press('F1')
  await page.keyboard.press('F3')
  await page.keyboard.type(P.rice!.barcode)
  await page.keyboard.press('Enter')
  await expect(payable(page)).toHaveText(/150\.000|300\.000/)
  const shown = (await payable(page).textContent())!
  // Quản lý đổi giá chung trên máy chủ (máy bán chưa đồng bộ).
  await call('PUT', '/api/v1/catalog/price-books/GENERAL/items', [{ productId: P.rice!.id, price: '160000' }])
  await page.keyboard.press('F9')
  const dlg = page.getByRole('dialog', { name: 'Giá đã thay đổi' })
  await expect(dlg).toBeVisible()
  await expect(dlg).toContainText(shown)
  await expect(dlg).toContainText('160.000')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/Đã lập hóa đơn HD/)).toBeVisible()
  const inv = (await call('GET', '/api/v1/sales/invoices?limit=1')).items[0]
  expect(['160000', '320000']).toContain(inv.total)
})

test('khách lẻ trả thiếu bị chặn → F4 thêm khách → ghi nợ; chia tiền mặt + chuyển khoản → 2 phiếu thu', async ({
  page,
}) => {
  await loginPos(page)
  await page.keyboard.press('F1')
  await page.keyboard.press('F3')
  await page.keyboard.type(P.rice!.barcode)
  await page.keyboard.press('Enter')
  await expect(payable(page)).toHaveText('160.000')
  await page.keyboard.press('F8')
  await page.keyboard.type('100000')
  await expect(page.getByTestId('change')).toHaveText('60.000')
  await page.keyboard.press('F9')
  await expect(page.getByText(/Khách lẻ không được ghi nợ/)).toBeVisible()
  // F4 → + Thêm → tên + SĐT → lưu và chọn.
  await page.keyboard.press('F4')
  const dlg = page.getByRole('dialog', { name: /khách hàng/i })
  await dlg.getByRole('button', { name: 'Thêm khách hàng' }).click()
  await page.keyboard.type('Chị Hoa E2E')
  await page.keyboard.press('Tab')
  await page.keyboard.type(`0909${RUN}`)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('customer')).toHaveText('Chị Hoa E2E')
  await page.keyboard.press('F9')
  await expect(page.getByText(/Đã lập hóa đơn HD/)).toBeVisible()
  const inv = (await call('GET', '/api/v1/sales/invoices?limit=1')).items[0]
  expect(inv).toMatchObject({ total: '160000', paid: '100000', debt: '60000' })

  // Chia 2 phương thức: 100.000 tiền mặt + 60.000 chuyển khoản.
  await page.keyboard.press('F3')
  await page.keyboard.type(P.rice!.barcode)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Nhiều phương thức' }).click()
  const pd = page.getByRole('dialog', { name: 'Thanh toán nhiều phương thức' })
  await pd.getByRole('textbox', { name: 'Số tiền 1' }).fill('100000')
  await pd.getByRole('button', { name: '+ Thêm phương thức' }).click()
  await expect(pd.getByRole('textbox', { name: 'Số tiền 2' })).toHaveValue('60.000')
  await expect(pd).toContainText('Đủ tiền')
  await pd.getByRole('button', { name: 'Xong' }).click()
  await page.keyboard.press('F9')
  // Thông báo của hóa đơn trước có thể còn trên màn hình → chờ máy chủ có hóa đơn MỚI 160.000 (bỏ qua hóa đơn
  // của file e2e khác chạy song song).
  const fresh = async () => {
    const items: { id: string; total: string }[] = (await call('GET', '/api/v1/sales/invoices?limit=10'))
      .items
    const newer = items.slice(
      0,
      Math.max(
        0,
        items.findIndex((x) => x.id === inv.id),
      ),
    )
    return newer.find((x) => x.total === '160000')
  }
  await expect.poll(async () => !!(await fresh()), { timeout: 15_000 }).toBe(true)
  const inv2 = await fresh()
  const d2 = await call('GET', `/api/v1/sales/invoices/${inv2.id}`)
  expect(
    d2.vouchers.map((v: { method: string; amount: string }) => `${v.method}:${v.amount}`).sort(),
  ).toEqual(['BANK_TRANSFER:60000', 'CASH:100000'])
})

test('G1 giống KiotViet: tồn trên gợi ý, − / + và ↑ ↓, giá bán, ghi chú dòng, dòng mới cùng hàng, in tạm tính, chuyển khoản 1 chạm', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[] }
    w.__printed = []
    new MutationObserver((ms) =>
      ms.forEach((m) =>
        m.addedNodes.forEach((n) => {
          if (n instanceof HTMLIFrameElement) w.__printed.push(n.contentDocument?.body?.textContent ?? '')
        }),
      ),
    ).observe(document, { childList: true, subtree: true })
  })
  await loginPos(page)
  await page.keyboard.press('F1')
  // KV-005: gợi ý có "Tồn".
  await page.keyboard.press('F3')
  await page.keyboard.type(`Nước ngọt POS ${RUN}`)
  await expect(page.getByRole('option').first().getByTestId('hit-stock')).toContainText('Tồn:')
  await page.keyboard.press('Enter')
  // KV-007: nút + / − và phím ↑ ↓ trên ô SL.
  const qty1 = page.getByRole('textbox', { name: 'Số lượng dòng 1' })
  await page.getByRole('button', { name: 'Thêm 1 dòng 1' }).click()
  await page.getByRole('button', { name: 'Thêm 1 dòng 1' }).click()
  await expect(qty1).toHaveValue('3')
  await qty1.focus()
  await page.keyboard.press('ArrowDown')
  await expect(qty1).toHaveValue('2')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(qty1).toHaveValue('4')
  await page.getByRole('button', { name: 'Bớt 1 dòng 1' }).click()
  await expect(qty1).toHaveValue('3')
  // KV-008: gõ "Giá bán" 9.000 → giảm 1.000 × 3 = 3.000 → 27.000.
  await page.getByRole('button', { name: 'Sửa giá dòng 1' }).click()
  await page.getByRole('textbox', { name: 'Giá bán dòng 1' }).fill('9000')
  await page.keyboard.press('Enter')
  await expect(payable(page)).toHaveText('27.000')
  // KV-010: + thêm dòng riêng cùng hàng (giá gốc) → 37.000.
  await page.getByRole('button', { name: 'Thêm dòng cùng hàng dòng 1' }).click()
  await expect(page.locator('tr[data-line]')).toHaveCount(2)
  await expect(page.getByRole('textbox', { name: 'Số lượng dòng 2' })).toBeFocused()
  await expect(payable(page)).toHaveText('37.000')
  // KV-009: ⋮ → Ghi chú dòng 2.
  await page.getByRole('button', { name: 'Thêm thao tác dòng 2' }).click()
  await page.getByRole('menuitem', { name: 'Ghi chú' }).click()
  await expect(page.getByRole('textbox', { name: 'Ghi chú dòng 2' })).toBeFocused()
  await page.keyboard.type('ướp lạnh')
  // ⋮ → Xem chi tiết.
  await page.getByRole('button', { name: 'Thêm thao tác dòng 1' }).click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết' }).click()
  const det = page.getByRole('dialog', { name: 'Chi tiết hàng' })
  await expect(det).toContainText(P.soda!.barcode)
  await det.getByRole('button', { name: 'Đóng' }).last().click()
  // KV-015: in tạm tính.
  await page.getByRole('button', { name: 'In tạm tính' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __printed: string[] }).__printed.join('\n')))
    .toContain('PHIẾU TẠM TÍNH')
  // KV-013: Chuyển khoản 1 chạm → tài khoản nhận hiện ngay → F9.
  await page.getByRole('radio', { name: 'Chuyển khoản' }).click()
  await expect(page.getByRole('combobox', { name: 'Tài khoản nhận' })).toBeVisible()
  await page
    .getByRole('combobox', { name: 'Tài khoản nhận' })
    .selectOption({ label: `VCB quầy ${RUN} · 0071000123` })
  await page.keyboard.press('F9')
  await expect(page.getByText(/Đã lập hóa đơn HD/)).toBeVisible()
  const items: { id: string; total: string }[] = (await call('GET', '/api/v1/sales/invoices?limit=10')).items
  const inv = items.find((x) => x.total === '37000')!
  const d = await call('GET', `/api/v1/sales/invoices/${inv.id}`)
  expect(d.lines.map((l: { lineDiscount: string; note: string | null }) => [l.lineDiscount, l.note])).toEqual(
    [
      ['3000', null],
      ['0', 'ướp lạnh'],
    ],
  )
  expect(d.vouchers.map((v: { method: string; amount: string }) => `${v.method}:${v.amount}`)).toEqual([
    'BANK_TRANSFER:37000',
  ])
})

test('kết ca (S16): tiền mặt dự kiến = đầu ca + thu − chi; nhập thực tế → ca đóng, có chênh lệch, in phiếu bàn giao', async ({
  page,
}) => {
  // Ghi lại nội dung các lần in (in qua iframe ẩn) để kiểm phiếu bàn giao ca.
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string[] }
    w.__printed = []
    new MutationObserver((ms) =>
      ms.forEach((m) =>
        m.addedNodes.forEach((n) => {
          if (n instanceof HTMLIFrameElement) w.__printed.push(n.contentDocument?.body?.textContent ?? '')
        }),
      ),
    ).observe(document, { childList: true, subtree: true })
  })
  await loginPos(page)
  // Bán 1 hóa đơn tiền mặt trong ca.
  await page.keyboard.press('F3')
  await page.keyboard.type(P.soda!.barcode)
  await page.keyboard.press('Enter')
  await expect(payable(page)).toHaveText('10.000')
  await page.keyboard.press('F9')
  await expect(page.getByText(/Đã lập hóa đơn HD/)).toBeVisible()

  const open = (await call('GET', '/api/v1/sales/shifts?status=OPEN')).items.find(
    (x: { userName: string }) => x.userName === 'Thu ngân CN1',
  )
  const sum = await call('GET', `/api/v1/sales/shifts/${open.id}/summary`)
  expect(BigInt(sum.expectedCash)).toBe(BigInt(sum.openingCash) + BigInt(sum.cashIn) - BigInt(sum.cashOut))
  expect(BigInt(sum.cashIn)).toBeGreaterThanOrEqual(10000n)

  await page.getByRole('button', { name: /^Kết ca \(/ }).click()
  const dlg = page.getByRole('dialog', { name: `Kết ca ${sum.code}` })
  const fmt = (v: bigint) => v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  await expect(dlg.getByTestId('expected-cash')).toHaveText(fmt(BigInt(sum.expectedCash)))
  const actual = BigInt(sum.expectedCash) - 1000n
  await dlg.getByLabel('Tiền mặt thực tế').fill(actual.toString())
  await expect(dlg.getByTestId('difference')).toHaveText('-1.000')
  // Lệch bao nhiêu cũng phải giải trình (chủ dự án 05/12): chưa ghi lý do → nút kết ca khóa
  await expect(dlg.getByRole('button', { name: 'Kết ca và in phiếu' })).toBeDisabled()
  await dlg.getByLabel('Lý do chênh lệch (bắt buộc)').fill('Thối nhầm 1.000')
  await dlg.getByRole('button', { name: 'Kết ca và in phiếu' }).click()
  await expect(page.getByText(`Đã kết ca ${sum.code}`)).toBeVisible()

  const closed = await call('GET', `/api/v1/sales/shifts/${open.id}/summary`)
  expect(closed).toMatchObject({
    status: 'CLOSED',
    actualCash: actual.toString(),
    difference: '-1000',
    differenceReason: 'Thối nhầm 1.000',
  })
  await expect
    .poll(async () =>
      (await page.evaluate(() => (window as unknown as { __printed: string[] }).__printed)).join('\n'),
    )
    .toContain('PHIẾU BÀN GIAO CA')
  // Ca đã đóng → máy bán đòi mở ca mới trước khi bán tiếp.
  await expect(page.getByRole('dialog', { name: 'Mở ca làm việc' })).toBeVisible()
})
