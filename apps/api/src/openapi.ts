/** Sinh apps/api/openapi.json (CI so sánh với nhánh main để báo thay đổi API phá vỡ). */
import { writeFileSync } from 'node:fs'
import { createApp } from './bootstrap'

const { app, openapi } = await createApp()
writeFileSync(new URL('../openapi.json', import.meta.url), JSON.stringify(openapi, null, 2) + '\n')
await app.close()
console.log('Đã ghi apps/api/openapi.json')
