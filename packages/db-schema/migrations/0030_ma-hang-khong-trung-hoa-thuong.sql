-- CR-058 (kiểm toán 06/12/2026, PR1): mã hàng không phân biệt hoa / thường ở mức CSDL — 2 người tạo "sp01" / "SP01" cùng lúc
-- (hoặc nhập Excel song song) không còn lọt qua phép kiểm của ứng dụng. Chỉ THÊM chỉ mục (tương thích ngược).
-- Dữ liệu cũ đã có mã trùng kiểu này thì bỏ qua (không làm hỏng lần cập nhật) — sửa mã trùng rồi chạy lại câu CREATE INDEX.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM products GROUP BY lower(code) HAVING count(*) > 1) THEN
    RAISE NOTICE 'Đang có mã hàng trùng nhau (khác hoa / thường) — chưa tạo chỉ mục products_code_lower_uq';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS products_code_lower_uq ON products (lower(code));
  END IF;
END $$;
