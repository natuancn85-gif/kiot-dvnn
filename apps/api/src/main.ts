import { createApp } from './bootstrap'
import { startDrain } from './health/drain'

const { app } = await createApp()
const port = Number(process.env.PORT ?? 3000)
await app.listen(port)
console.log(`API chạy tại http://localhost:${port} — tài liệu: /api/docs`)

// S21: dừng êm (cập nhật không gián đoạn) — xem health/drain.ts
let stopping = false
for (const sig of ['SIGTERM', 'SIGINT'] as const)
  process.on(sig, () => {
    if (stopping) return
    stopping = true
    startDrain()
    const drainMs = Number(process.env.DRAIN_MS ?? (process.env.NODE_ENV === 'production' ? 5000 : 0))
    setTimeout(() => {
      setTimeout(() => process.exit(0), 20_000).unref()
      void app.close().finally(() => process.exit(0))
    }, drainMs)
  })
