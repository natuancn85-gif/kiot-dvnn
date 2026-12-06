-- CR-063 (chủ dự án 06/12/2026): bán số lượng lẻ (0,5 chai…) chỉ cho hàng được đánh dấu — mặc định TẮT.
-- Trước đây mọi hàng đều bán được số lẻ: thu ngân bấm 0,5 rồi đưa cả cái, kho chỉ lệch 0,5.
-- Tương thích ngược: thêm cột có mặc định; bản API cũ không đọc cột này.
ALTER TABLE products ADD COLUMN IF NOT EXISTS allow_fraction_qty boolean NOT NULL DEFAULT false;

-- Hàng đang bán theo cân / đo (đơn vị kg, g, lít, mét…) hoặc đã từng bán số lẻ → bật sẵn để cửa hàng không bị chặn đột ngột.
UPDATE products p SET allow_fraction_qty = true
WHERE p.deleted_at IS NULL AND (
  lower(btrim(p.unit_name)) IN ('kg', 'kí', 'ký', 'kilo', 'kilogam', 'g', 'gam', 'gram', 'gr', 'lạng', 'cân', 'yến', 'tạ', 'tấn',
                                'l', 'lít', 'lit', 'ml', 'm', 'mét', 'met', 'cm', 'm2', 'm3')
  OR EXISTS (SELECT 1 FROM invoice_lines l WHERE l.product_id = p.id AND l.qty <> trunc(l.qty))
);
