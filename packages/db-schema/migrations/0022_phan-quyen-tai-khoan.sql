-- CR-040: phân quyền sâu theo chi nhánh, lịch sử thao tác lọc theo tài khoản / chi nhánh, quản lý theo tài khoản
-- (bỏ màn hình Máy bán hàng). Chỉ thêm — bản API cũ vẫn chạy được (CLAUDE.md "Chạy thật").

-- Thiết bị đăng nhập của từng tài khoản: lần dùng gần nhất (cập nhật khi đổi token).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_used_at timestamptz NULL;
UPDATE sessions SET last_used_at = created_at WHERE last_used_at IS NULL;

-- Lọc lịch sử thao tác theo người làm.
CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs (user_id, at);

-- Quyền "Máy bán" bỏ khỏi cây quyền (máy tự tạo khi đăng nhập màn hình bán — CR-017).
DELETE FROM role_permissions WHERE permission_key = 'platform.device.manage';
DELETE FROM user_permission_overrides WHERE permission_key = 'platform.device.manage';
