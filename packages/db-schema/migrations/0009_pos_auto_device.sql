-- KV01: máy bán tự đăng ký (không khai báo mã máy). Mỗi trình duyệt/máy cài POS có 1 mã cài đặt (install_id) do máy sinh;
-- lần đầu vào bán hàng máy chủ tự tạo dòng devices (mã M… tự đánh số). Đổi chi nhánh tại chỗ → cùng máy chuyển sang chi nhánh mới.
ALTER TABLE devices ADD COLUMN install_id uuid NULL;
CREATE UNIQUE INDEX devices_install_id_uq ON devices (install_id) WHERE install_id IS NOT NULL;
