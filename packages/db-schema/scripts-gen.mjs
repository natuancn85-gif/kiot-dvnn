// Sinh lại src/generated/schema.ts từ CSDL đã migrate (drizzle-kit pull) rồi sửa các chỗ drizzle chưa hỗ trợ.
// Chạy: pnpm --filter @kiot/db-schema gen  (cần DATABASE_URL trỏ tới CSDL vừa migrate)
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
execSync('npx drizzle-kit pull', { stdio: 'inherit' })
for (const f of readdirSync('src/generated'))
  if (f.endsWith('.sql') || f === 'meta') rmSync(`src/generated/${f}`, { recursive: true })
let s = readFileSync('src/generated/schema.ts', 'utf8')
s = s.replace(/\t\/\/ TODO: failed to parse database type 'xid8'\n/g, '')
s = s.replace(/\.default\('\)/g, ".default('')")
s = s.replace(/unknown\("(\w+)"\)/g, 'xid8("$1")')
s = s.replace(/^(import .*\n)/, `$1import { xid8 } from "../types"\n`)
// bảng con của phân vùng audit_logs: bỏ (bảng cha khai tay ở src/audit-logs.ts)
s = s.replace(/export const auditLogsDefault = pgTable\([\s\S]*?\n\]\);\n/, '')
s = '// TỰ SINH bằng scripts-gen.mjs — KHÔNG SỬA TAY. Sửa migration SQL rồi sinh lại.\n' + s
writeFileSync('src/generated/schema.ts', s)
let r = readFileSync('src/generated/relations.ts', 'utf8')
r = r.replace(
  /import \{([^}]*)\} from "\.\/schema";/,
  (m, names) =>
    `import {${names
      .split(',')
      .filter((n) => n.trim() !== 'auditLogsDefault')
      .join(',')}} from "./schema";`,
)
r = r.replace(/export const auditLogsDefaultRelations[\s\S]*?\n\}\)\);\n/, '')
writeFileSync('src/generated/relations.ts', '// TỰ SINH — KHÔNG SỬA TAY.\n' + r)
console.log('Đã sinh src/generated/schema.ts')
