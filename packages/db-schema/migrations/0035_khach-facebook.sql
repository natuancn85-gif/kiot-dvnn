-- KV-044 (20/12/2026): form khách hàng có ô Facebook như KiotViet. Chỉ THÊM cột cho phép trống → bản API cũ vẫn chạy.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS facebook text NULL;
