-- Chủ dự án 03/12 (đối chiếu KiotViet, KV-017): máy bán không bắt buộc mở / kết ca.
-- Tắt thiết lập shift_required đã lưu ở mọi chi nhánh; muốn dùng lại thì bật ở Thiết lập → Kết ca.
UPDATE settings SET value = 'false'::jsonb, updated_at = now()
WHERE key = 'shift_required' AND value = 'true'::jsonb;
