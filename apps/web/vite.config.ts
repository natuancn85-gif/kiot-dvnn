import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const api = process.env.API_URL ?? 'http://localhost:3000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // Codespaces mở cổng qua tên miền *.app.github.dev
    allowedHosts: ['.app.github.dev'],
    proxy: { '/api': api, '/health': api },
  },
  preview: { port: Number(process.env.WEB_PORT ?? 4173), proxy: { '/api': api, '/health': api } },
})
