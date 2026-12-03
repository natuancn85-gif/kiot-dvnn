/**
 * H13 (CR-031) — tìm hàng như KiotViet, bằng SQL: không dấu (hàm `bo_dau`, migration 0015), nhiều từ (mỗi từ khớp ở mã / tên /
 * mã vạch, thứ tự nào cũng được), đúng mã / mã vạch luôn khớp. Hạng khớp giống `hangKhop` của domain-core:
 * 0 đúng mã / mã vạch · 1 mã bắt đầu bằng từ khóa · 2 tên bắt đầu bằng cụm · 3 tên bắt đầu bằng từ đầu tiên + mọi từ là đầu từ
 * · 4 tên chứa cụm · 5 mọi từ là đầu từ · 6 còn lại.
 * `q` là tham số SQL chứa chuỗi người dùng gõ (đã trim, giữ nguyên hoa thường), vd. `$2`.
 */
export function productMatchSql(p: string, q: string): string {
  return `(lower(${p}.code) = lower(${q}) OR ${p}.barcode = ${q}
    OR EXISTS (SELECT 1 FROM product_barcodes xb WHERE xb.product_id = ${p}.id AND xb.barcode = ${q})
    OR NOT EXISTS (SELECT 1 FROM regexp_split_to_table(bo_dau(${q}), '\\s+') w
                   WHERE w <> '' AND strpos(bo_dau(${p}.code || ' ' || ${p}.full_name || ' ' || COALESCE(${p}.barcode, '')), w) = 0))`
}

export function productRankSql(p: string, q: string): string {
  const phrase = `regexp_replace(bo_dau(btrim(${q})), '\\s+', ' ', 'g')`
  const name = `bo_dau(${p}.full_name)`
  const allStarts = `NOT EXISTS (SELECT 1 FROM regexp_split_to_table(bo_dau(${q}), '\\s+') w
                     WHERE w <> '' AND strpos(' ' || regexp_replace(${name}, '[^a-z0-9]+', ' ', 'g'), ' ' || w) = 0)`
  return `(CASE
    WHEN lower(${p}.code) = lower(${q}) OR ${p}.barcode = ${q}
      OR EXISTS (SELECT 1 FROM product_barcodes xb WHERE xb.product_id = ${p}.id AND xb.barcode = ${q}) THEN 0
    WHEN starts_with(bo_dau(${p}.code), ${phrase}) THEN 1
    WHEN starts_with(${name}, ${phrase}) THEN 2
    WHEN ${allStarts} AND starts_with(${name}, split_part(${phrase}, ' ', 1)) THEN 3
    WHEN strpos(${name}, ${phrase}) > 0 THEN 4
    WHEN ${allStarts} THEN 5
    ELSE 6 END)`
}
