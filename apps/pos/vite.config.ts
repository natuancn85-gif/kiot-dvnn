import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Màn hình bán hàng dạng PWA (QĐ-14): cài như app, chạy được khi mất mạng (hàng đợi offline làm ở S19). */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Màn hình bán hàng',
        short_name: 'Bán hàng',
        lang: 'vi',
        display: 'standalone',
        start_url: '/',
        theme_color: '#0b6bcb',
        background_color: '#ffffff',
        icons: [],
      },
      workbox: { navigateFallback: '/index.html' },
    }),
  ],
  server: { port: 5174, proxy: { '/api': 'http://localhost:3000', '/health': 'http://localhost:3000' } },
})
