/**
 * S21 — chạy bộ kiểm bất biến (gồm chạy lại toàn bộ sổ kho) trên 1 CSDL bất kỳ — dùng khi diễn tập khôi phục:
 * CSDL dựng lại từ bản sao lưu phải 0 sai lệch. In số liệu chính để so với CSDL đang chạy.
 *   DATABASE_URL=... pnpm exec tsx tooling/van-hanh/kiem-bat-bien.ts
 */
import pg from 'pg'
import { allInvariants } from '@kiot/test-kit'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 })
const t0 = performance.now()
const problems = await allInvariants().runAll(pool)
const so = (
  await pool.query(
    `SELECT (SELECT count(*) FROM invoices)::int AS "hoaDon", (SELECT count(*) FROM stock_movements)::int AS "dongKho",
       (SELECT count(*) FROM products)::int AS "maHang", (SELECT max(created_at) FROM invoices) AS "hoaDonCuoi"`,
  )
).rows[0]
await pool.end()
console.log(
  JSON.stringify({ saiLech: problems.length, giay: Math.round((performance.now() - t0) / 100) / 10, ...so }),
)
for (const p of problems.slice(0, 10)) console.log('  ✘', JSON.stringify(p))
process.exit(problems.length ? 1 : 0)
