import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

const api = process.env.API_URL ?? 'http://localhost:3000'

/** Màn hình bán hàng dạng PWA (QĐ-14): cài như app, chạy được khi mất mạng (hàng đợi offline làm ở S19). */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // App điện thoại (CR-052, apps/mobile): giao diện nằm sẵn trong app, cập nhật theo bản app → không dùng service worker.
      disable: process.env.KIOT_MOBILE === '1',
      registerType: 'autoUpdate',
      manifest: {
        name: 'Màn hình bán hàng',
        short_name: 'Bán hàng',
        lang: 'vi',
        display: 'standalone',
        start_url: '/',
        theme_color: '#1e40af',
        background_color: '#ffffff',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        // Font chữ (tiếng Việt + Latin) tải sẵn để bán offline vẫn đúng font.
        globPatterns: ['**/*.{js,css,html}', '**/be-vietnam-pro-{vietnamese,latin}-*-normal*.woff2'],
        navigateFallbackDenylist: [/^\/api\//, /^\/health/],
        // Thư viện đọc Excel (~1 MB, chỉ dùng khi Import giỏ hàng) không tải sẵn vào máy bán.
        globIgnores: ['**/node_modules/**/*', '**/exceljs*.js'],
      },
    }),
  ],
  server: {
    port: Number(process.env.POS_PORT ?? 5174),
    strictPort: true,
    // Codespaces mở cổng qua tên miền *.app.github.dev. Trong Codespaces "localhost" có thể chỉ là IPv6 (::1)
    // trong khi bộ chuyển cổng gọi 127.0.0.1 → HTTP 502; nghe mọi địa chỉ để chắc chắn vào được.
    allowedHosts: ['.app.github.dev'],
    host: process.env.CODESPACES ? true : undefined,
    proxy: { '/api': api, '/health': api },
  },
  preview: { port: 4174, proxy: { '/api': api, '/health': api } },
})
