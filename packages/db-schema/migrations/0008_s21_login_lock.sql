-- S21 (CR-016): tạm khóa đăng nhập khi sai nhiều lần — đếm nhanh LOGIN_FAILED theo tên đăng nhập trong nhật ký,
-- tính từ lần đăng nhập đúng (LOGIN) hoặc lần được đặt lại mật khẩu / 2 lớp (LOGIN_RESET — lệnh dat-lai-dang-nhap) gần nhất.
CREATE INDEX audit_logs_login_idx ON audit_logs (lower(entity_code), at)
  WHERE action IN ('LOGIN', 'LOGIN_FAILED', 'LOGIN_RESET');
