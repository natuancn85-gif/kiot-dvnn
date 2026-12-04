-- CR-044 (thử 100 lần T1): mã danh mục tự sinh (SP / CB / KH / NCC) nhảy bộ đếm qua mã đã có bằng setval
-- (platform/engine/providers.ts — PlatformCodes.nextFree). setval cần quyền UPDATE trên bộ đếm; 0002 chỉ cấp
-- USAGE, SELECT cho app_rw → tài khoản ứng dụng gặp "permission denied for sequence" (HTTP 500).
-- Chỉ thêm quyền → tương thích ngược.
GRANT UPDATE ON SEQUENCE seq_code_sp, seq_code_cb, seq_code_kh, seq_code_ncc TO app_rw;
