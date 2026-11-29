import { createApp } from './bootstrap'

const { app } = await createApp()
const port = Number(process.env.PORT ?? 3000)
await app.listen(port)
console.log(`API chạy tại http://localhost:${port} — tài liệu: /api/docs`)
