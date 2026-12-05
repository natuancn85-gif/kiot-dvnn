-- Rà bảo mật 04/12/2026: tạm khóa đăng nhập theo cả địa chỉ IP (dò mật khẩu nhiều tài khoản từ 1 nơi) — đếm nhanh
-- LOGIN_FAILED theo ip trong nhật ký. Chỉ thêm index → tương thích ngược.
CREATE INDEX audit_logs_login_ip_idx ON audit_logs (ip, at) WHERE action = 'LOGIN_FAILED';
