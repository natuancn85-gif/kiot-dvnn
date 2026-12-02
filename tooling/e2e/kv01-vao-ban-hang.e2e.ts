/**
 * KV01 — giống KiotViet: đang đăng nhập trang quản lý bấm "Bán hàng" → vào thẳng màn hình bán (không đăng nhập lại,
 * không mã máy); đổi chi nhánh tại chỗ trên máy bán; F4 thêm khách với đầy đủ thông tin.
 */
import { type APIRequestContext, expect, request, test } from '@playwright/test'
import { API_PORT } from './env'
import { ensureShiftOpen } from './pos-shift'
import { pickBranch } from './web-branch'

const API = `http://localhost:${API_PORT}`
let ctx: APIRequestContext
let token = ''
const call = async (path: string, branch?: string) => {
  const r = await ctx.get(API + path, {
    headers: { authorization: `Bearer ${token}`, ...(branch ? { 'x-branch-id': branch } : {}) },
  })
  return r.json()
}
test.beforeAll(async () => {
  ctx = await request.newContext()
  const r = await ctx.post(`${API}/api/v1/auth/login`, { data: { username: 'admin', password: '123456' } })
  token = (await r.json()).accessToken
})
test.afterAll(async () => ctx.dispose())

test('trang quản lý → Bán hàng: vào thẳng, đổi chi nhánh tại chỗ, F4 thêm khách đầy đủ', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => localStorage.setItem('kiot.pos.autoPrint', '0'))
  await page.goto('/login')
  await page.getByLabel('Tên đăng nhập').fill('admin')
  await page.getByLabel('Mật khẩu').fill('123456')
  await page.getByRole('button', { name: 'Đăng nhập' }).click()
  await pickBranch(page, /CN1/)

  const [pos] = await Promise.all([
    context.waitForEvent('page'),
    page.getByRole('link', { name: 'Bán hàng' }).click(),
  ])
  // Không có ô đăng nhập, không hỏi mã máy.
  const search = pos.getByRole('combobox', { name: 'Tìm hàng' })
  await expect(search).toBeEnabled({ timeout: 30_000 })
  await expect(pos.getByLabel('Tên đăng nhập')).toHaveCount(0)
  expect(pos.url()).not.toContain('vao=')
  await ensureShiftOpen(pos)

  // Đổi chi nhánh tại chỗ (chủ cửa hàng có CN1 + CN2).
  const branch = pos.getByRole('combobox', { name: 'Chi nhánh' })
  await expect(branch.locator('option:checked')).toHaveText(/Chi nhánh 1/)
  await branch.selectOption({ label: 'Chi nhánh 2 - Chợ' })
  await expect(pos.getByRole('combobox', { name: 'Chi nhánh' }).locator('option:checked')).toHaveText(
    /Chi nhánh 2/,
  )
  await expect(search).toBeEnabled({ timeout: 30_000 })
  await ensureShiftOpen(pos)
  await expect(pos.getByLabel('Tên đăng nhập')).toHaveCount(0)

  // F4 → + Thêm → form đầy đủ.
  const run = Date.now().toString().slice(-6)
  await pos.keyboard.press('F4')
  const dlg = pos.getByRole('dialog', { name: 'Chọn khách hàng (F4)' })
  await dlg.getByRole('button', { name: 'Thêm khách hàng' }).click()
  const form = pos.getByRole('dialog', { name: 'Thêm khách hàng' })
  await form.getByLabel('Tên khách hàng *').fill(`Chị Tư ${run}`)
  await form.getByLabel('Điện thoại').fill(`0988${run}`)
  await form.getByLabel('Ngày sinh').fill('1990-05-20')
  await form.getByLabel('Giới tính').selectOption({ label: 'Nữ' })
  await form.getByLabel('Email').fill(`tu${run}@vidu.vn`)
  await form.getByLabel('Địa chỉ').fill('12 Lê Lợi')
  await form.getByLabel('Phường/Xã').fill('Bến Nghé')
  await form.getByRole('button', { name: 'Lưu và chọn' }).click()
  await expect(form).toBeHidden()
  await expect(pos.getByTestId('customer')).toHaveText(`Chị Tư ${run}`)

  const b2 = (await call('/api/v1/auth/me')).branches.find((b: { code: string }) => b.code === 'CN2').id
  const found = (await call(`/api/v1/partners/customers?q=0988${run}`, b2)).items[0]
  expect(found).toMatchObject({
    name: `Chị Tư ${run}`,
    birthDate: '1990-05-20',
    gender: 'FEMALE',
    address: '12 Lê Lợi',
    ward: 'Bến Nghé',
  })
})
