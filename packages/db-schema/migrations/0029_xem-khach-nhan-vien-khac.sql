-- CR-050 bước 4 (tab "Phân quyền khác" như KiotViet): khi bật "Quản lý khách hàng theo người phụ trách", người có quyền
-- "Xem khách hàng của nhân viên khác" thấy khách do các nhân viên được chọn phụ trách. Không có dòng nào = Tất cả nhân viên.
-- Chỉ thêm bảng mới → tương thích ngược.
CREATE TABLE user_customer_staff_scopes (
  user_id uuid NOT NULL REFERENCES users(id),
  target_user_id uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (user_id, target_user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON user_customer_staff_scopes TO app_rw;
