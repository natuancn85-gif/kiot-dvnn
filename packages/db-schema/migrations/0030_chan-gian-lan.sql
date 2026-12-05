-- CR-054 (rà gian lận 05/12/2026, chủ dự án duyệt): chặn các lỗ hổng nhân viên có thể lợi dụng.
-- Chỉ đổi DỮ LIỆU (quyền, thiết lập) — không đổi bảng → tương thích ngược (bản API cũ vẫn chạy).

-- 1) Hủy / sửa chứng từ đã hoàn thành: mặc định chỉ Chủ cửa hàng (chủ dự án: "quyền hủy các chứng từ hầu như chỉ có chủ
--    mới làm được"). Bỏ 2 quyền hủy theo tuổi khỏi mọi vai trò và quyền lẻ; Chủ cửa hàng tự cấp lại cho ai cần
--    (Hủy của mình trong ca · trong 7 ngày · mọi lúc). Mỗi lần người khác hủy → báo ngay Chủ cửa hàng (API).
DELETE FROM role_permissions
WHERE permission_key IN ('platform.doc_cancel.within_7_days', 'platform.doc_cancel.any_age');
DELETE FROM user_permission_overrides
WHERE granted AND permission_key IN ('platform.doc_cancel.within_7_days', 'platform.doc_cancel.any_age');

-- 2) Quyền mới "Bán nợ" (sales.invoice.debt): cấp cho vai trò đang tạo được hóa đơn, TRỪ vai trò mẫu "Thu ngân"
--    (như 0027 — thu ngân bán nợ cho khách tự tạo là lỗ hổng). Chủ cửa hàng cấp thêm nếu cần.
INSERT INTO role_permissions(role_id, permission_key)
SELECT rp.role_id, 'sales.invoice.debt'
FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
WHERE rp.permission_key = 'sales.invoice.create' AND NOT (r.is_system AND r.name = 'Thu ngân')
ON CONFLICT DO NOTHING;

-- 3) Thiết lập chưa ai đổi tay (updated_by trống) đang ở mức lỏng → mức an toàn mới.
UPDATE settings SET value = '"BLOCK"'::jsonb, updated_at = now()
WHERE scope = 'SYSTEM' AND key = 'return_overdue_rule' AND value = '"WARN"'::jsonb AND updated_by IS NULL;
UPDATE settings SET value = '10'::jsonb, updated_at = now()
WHERE scope = 'SYSTEM' AND key = 'max_discount_ratio' AND value = '100'::jsonb AND updated_by IS NULL;
