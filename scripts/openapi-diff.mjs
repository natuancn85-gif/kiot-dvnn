// So sánh OpenAPI của nhánh hiện tại với nhánh main: báo đường dẫn / phương thức bị xóa (thay đổi phá vỡ → cần CR).
// Dùng: node scripts/openapi-diff.mjs <file-main> <file-moi>
import { readFileSync, existsSync, statSync } from 'node:fs'
const [oldF, newF] = process.argv.slice(2)
if (!existsSync(oldF) || statSync(oldF).size === 0) {
  console.log('Nhánh main chưa có openapi.json — bỏ qua so sánh.')
  process.exit(0)
}
const ops = (doc) =>
  new Set(
    Object.entries(doc.paths ?? {}).flatMap(([p, m]) => Object.keys(m).map((k) => `${k.toUpperCase()} ${p}`)),
  )
const a = ops(JSON.parse(readFileSync(oldF, 'utf8')))
const b = ops(JSON.parse(readFileSync(newF, 'utf8')))
const removed = [...a].filter((x) => !b.has(x))
const added = [...b].filter((x) => !a.has(x))
if (added.length) console.log('Thêm mới:\n  ' + added.join('\n  '))
if (removed.length) {
  console.error(
    'THAY ĐỔI PHÁ VỠ — endpoint bị xóa (cần CR trong docs/yeu-cau-thay-doi/):\n  ' + removed.join('\n  '),
  )
  process.exit(1)
}
console.log('OpenAPI: không có thay đổi phá vỡ.')
