// Build giao diện cho app điện thoại (CR-052): trang quản lý vào www/, màn hình bán hàng vào www/pos/ (không service worker).
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const www = resolve(mobile, 'www')
const env = { ...process.env, KIOT_MOBILE: '1' }
const run = (filter, args) =>
  execFileSync('pnpm', ['--filter', filter, 'exec', 'vite', 'build', ...args], { stdio: 'inherit', env })

rmSync(www, { recursive: true, force: true })
run('@kiot/web', ['--outDir', www])
run('@kiot/pos', ['--base', '/pos/', '--outDir', resolve(www, 'pos')])
console.log(`\nĐã build giao diện vào ${www}. Tiếp: pnpm --filter @kiot/mobile exec cap sync`)
