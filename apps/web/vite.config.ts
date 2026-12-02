import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const api = process.env.API_URL ?? 'http://localhost:3000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // Codespaces mở cổng qua tên miền *.app.github.dev. Trong Codespaces "localhost" có thể chỉ là IPv6 (::1)
    // trong khi bộ chuyển cổng gọi 127.0.0.1 → HTTP 502; nghe mọi địa chỉ để chắc chắn vào được.
    allowedHosts: ['.app.github.dev'],
    host: process.env.CODESPACES ? true : undefined,
    proxy: { '/api': api, '/health': api },
  },
  preview: { port: Number(process.env.WEB_PORT ?? 4173), proxy: { '/api': api, '/health': api } },
})
