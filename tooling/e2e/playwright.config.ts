/**
 * Test giao diện (Playwright): chạy API + web thật trên CSDL kiot_e2e (tạo bởi prepare.ts — `pnpm e2e`).
 * Máy dev không tải được trình duyệt Playwright: đặt PW_CHROMIUM=<đường dẫn chrome>.
 */
import { defineConfig, devices } from '@playwright/test'
import { API_PORT, E2E_DB_URL, POS_PORT, WEB_PORT } from './env'

const root = new URL('../../', import.meta.url).pathname

export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts',
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  // Mọi file test dùng chung 1 CSDL, cùng thu ngân / chi nhánh / máy bán và đọc "hóa đơn mới nhất", báo cáo trong ngày, ca đang mở…
  // Chạy song song nhiều file thì test này thấy hóa đơn / tiền ca / doanh thu của test kia → lỗi ngẫu nhiên trên CI. Chạy lần lượt.
  workers: 1,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]]
    : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
      },
    },
  ],
  webServer: [
    {
      command: 'node --import @swc-node/register/esm-register src/main.ts',
      cwd: `${root}apps/api`,
      url: `http://localhost:${API_PORT}/health`,
      env: { PORT: String(API_PORT), DATABASE_URL: E2E_DB_URL, NODE_ENV: 'test' },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm exec vite',
      cwd: `${root}apps/web`,
      url: `http://localhost:${WEB_PORT}`,
      env: {
        WEB_PORT: String(WEB_PORT),
        API_URL: `http://localhost:${API_PORT}`,
        VITE_POS_URL: `http://localhost:${POS_PORT}`,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm exec vite',
      cwd: `${root}apps/pos`,
      url: `http://localhost:${POS_PORT}`,
      env: { POS_PORT: String(POS_PORT), API_URL: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
