-- Chạy sau mỗi lần migrate (trien-khai.sh): tài khoản ứng dụng chỉ có quyền app_rw
-- (không sửa/xóa nhật ký, không xóa dòng sổ — 13.5), kể cả bảng thêm ở migration sau.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
DO $$
DECLARE t regclass;
BEGIN
  FOR t IN SELECT 'audit_logs'::regclass UNION SELECT inhrelid::regclass FROM pg_inherits WHERE inhparent = 'audit_logs'::regclass LOOP
    EXECUTE format('REVOKE UPDATE, DELETE ON %s FROM app_rw', t);
  END LOOP;
END $$;
REVOKE DELETE ON stock_movements, partner_ledger, cash_vouchers, point_ledger FROM app_rw;
-- CR-044: mã danh mục tự sinh nhảy bộ đếm qua mã đã có (setval) → cần UPDATE trên 4 bộ đếm mã danh mục.
GRANT UPDATE ON SEQUENCE seq_code_sp, seq_code_cb, seq_code_kh, seq_code_ncc TO app_rw;
