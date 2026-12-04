-- CR-045 (thử 200 lần máy bán): vé chuyển phiên trang quản lý → máy bán (#vao=…, 60 giây) chỉ dùng được 1 lần.
-- Ghi mã vé (jti) đã dùng; vé cũ hơn 1 ngày xóa dần khi đổi vé. Chỉ thêm bảng mới → tương thích ngược
-- (bản API cũ ký vé không có jti → không ghi bảng này).
CREATE TABLE used_handoff_tickets (
  jti uuid PRIMARY KEY,
  used_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON used_handoff_tickets TO app_rw;
