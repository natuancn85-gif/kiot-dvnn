/**
 * Tìm chữ dùng chung (CR-045, theo H13 / CR-031): không dấu (hàm SQL `bo_dau`), nhiều từ — mỗi từ phải có trong
 * chuỗi ghép các cột, thứ tự nào cũng được. Dùng cho khách, NCC… (hàng hóa dùng `productMatchSql` của catalog).
 * `cols` là các biểu thức cột (có thể NULL), `q` là tham số SQL chứa chuỗi người dùng gõ, vd. `$2`.
 */
export function textMatchSql(cols: string[], q: string): string {
  const hay = cols.map((c) => `COALESCE(${c}, '')`).join(` || ' ' || `)
  return `NOT EXISTS (SELECT 1 FROM regexp_split_to_table(bo_dau(${q}), '\\s+') w
                   WHERE w <> '' AND strpos(bo_dau(${hay}), w) = 0)`
}
