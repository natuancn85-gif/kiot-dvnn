-- Gói 1 (đối chiếu KiotViet, KV-004 / KV-005): ảnh đại diện của hàng — hiện trên lưới bán và gợi ý tìm hàng ở máy bán.
-- Đường dẫn: ảnh tải lên máy chủ (/api/v1/catalog/anh/<tên>) hoặc liên kết https (vd. ảnh chuyển từ KiotViet).
-- Cột mới cho phép NULL → tương thích ngược (bản API cũ không đọc cột này). products đã nằm trong danh sách đồng bộ.
ALTER TABLE products ADD COLUMN image_url text NULL CHECK (image_url IS NULL OR length(image_url) <= 1000);
