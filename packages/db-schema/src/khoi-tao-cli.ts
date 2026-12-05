/** Lệnh khởi tạo cửa hàng mới (TM2) — xem khoi-tao.ts. In 1 dòng JSON để bộ cài đọc. */
import { khoiTao, parseArgs } from './khoi-tao'

try {
  const r = await khoiTao(process.env.DATABASE_URL ?? '', parseArgs(process.argv.slice(2)))
  console.log(JSON.stringify(r ? { status: 'CREATED', ...r } : { status: 'SKIPPED' }))
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
