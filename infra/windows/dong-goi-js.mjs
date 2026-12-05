/**
 * TM2 — Gói mã máy chủ thành vài file JavaScript (bản Windows, không Docker, không mã nguồn TypeScript):
 *   app/api.mjs           máy chủ app (NestJS)            ← apps/api/src/main.ts
 *   app/migrate.mjs       tạo / cập nhật bảng             ← packages/db-schema/src/migrate.ts
 *   app/sau-migrate.mjs   tài khoản ứng dụng + quyền      ← tooling/van-hanh/sau-migrate.ts
 *   app/khoi-tao.mjs      khởi tạo cửa hàng mới           ← packages/db-schema/src/khoi-tao-cli.ts
 *   app/dat-lai-dang-nhap.mjs                             ← packages/db-schema/src/dat-lai-dang-nhap.ts
 * TypeScript dịch bằng SWC (giữ decorator metadata cho NestJS — esbuild không làm được), esbuild gom thành 1 file mỗi lệnh.
 * Thư viện ngoài (node_modules) để nguyên, cài riêng cho Windows (dong-goi.sh).
 * Dùng: node infra/windows/dong-goi-js.mjs <thư mục ra>
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from '@swc/core'
import { build } from 'esbuild'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = resolve(process.argv[2] ?? `${ROOT}/dist/windows/app`)

export const ENTRIES = {
  api: 'apps/api/src/main.ts',
  migrate: 'packages/db-schema/src/migrate.ts',
  'sau-migrate': 'tooling/van-hanh/sau-migrate.ts',
  'khoi-tao': 'packages/db-schema/src/khoi-tao-cli.ts',
  'dat-lai-dang-nhap': 'packages/db-schema/src/dat-lai-dang-nhap.ts',
}

/** Dịch .ts bằng SWC (decorator kiểu cũ + metadata như vitest.config.ts). */
const swcPlugin = {
  name: 'swc-ts',
  setup(b) {
    b.onLoad({ filter: /\.tsx?$/ }, async (args) => {
      const src = await readFile(args.path, 'utf8')
      const r = await transform(src, {
        filename: args.path,
        sourceMaps: false,
        jsc: {
          target: 'es2022',
          parser: { syntax: 'typescript', decorators: true, tsx: args.path.endsWith('.tsx') },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          keepClassNames: true,
        },
      })
      return { contents: r.code, loader: 'js' }
    })
  },
}

/** Gói @kiot/* (mã của mình) vào file; mọi thư viện khác để ngoài. */
const externalNodeModules = {
  name: 'external-node-modules',
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith('@kiot/')) return null
      if (args.path.startsWith('node:')) return { path: args.path, external: true }
      return { path: args.path, external: true }
    })
  },
}

const res = await build({
  metafile: true,
  absWorkingDir: ROOT,
  entryPoints: Object.fromEntries(Object.entries(ENTRIES).map(([k, v]) => [k, resolve(ROOT, v)])),
  outdir: OUT,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  splitting: false,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: true,
  keepNames: true,
  legalComments: 'none',
  // Thư viện CommonJS (class-validator…) gọi require() — tạo require cho bản ESM.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  plugins: [externalNodeModules, swcPlugin],
  logLevel: 'warning',
})
// Danh sách thư viện ngoài thật sự dùng (gói gốc, bỏ đường dẫn con) → dong-goi.sh cài đúng các gói này.
const ext = new Set()
for (const o of Object.values(res.metafile.outputs))
  for (const i of o.imports)
    if (i.external && !i.path.startsWith('node:')) {
      const p = i.path.split('/')
      ext.add(p[0].startsWith('@') ? `${p[0]}/${p[1]}` : p[0])
    }
await writeFile(resolve(OUT, 'externals.json'), JSON.stringify([...ext].sort(), null, 2) + '\n')
console.log(`✔ Đã gói ${Object.keys(ENTRIES).length} lệnh vào ${OUT} (${ext.size} thư viện ngoài)`)
