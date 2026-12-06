-- CR-054 (chủ dự án 05/12/2026): xuất hủy / xuất dùng nội bộ / kiểm kho chỉ người được duyệt mới hoàn thành; cảnh báo cần Chủ
-- cửa hàng xem (hủy / sửa, trả hàng, xuất hủy, kiểm kho) chỉ hết khi Chủ cửa hàng bấm "Đã xem". Chỉ đổi dữ liệu + thêm chỉ mục
-- (tương thích ngược: bản API cũ vẫn chạy).

-- Quyền duyệt mới: cấp cho 2 vai trò mẫu quản lý (đang lập được phiếu). Vai trò khác: Chủ cửa hàng tự cấp.
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k.key
FROM roles r
CROSS JOIN (VALUES ('inventory.disposal.approve', 'inventory.disposal.create'),
                   ('inventory.internal_issue.approve', 'inventory.internal_issue.create')) AS k(key, need)
WHERE r.is_system AND r.name IN ('Quản trị', 'Quản lý chi nhánh')
  AND EXISTS (SELECT 1 FROM role_permissions p WHERE p.role_id = r.id AND p.permission_key = k.need)
ON CONFLICT DO NOTHING;

-- Vai trò mẫu "Nhân viên kho": đếm và lưu phiếu kiểm kho được, cân bằng kho (hoàn thành) cần người duyệt.
DELETE FROM role_permissions p
USING roles r
WHERE r.id = p.role_id AND r.is_system AND r.name = 'Nhân viên kho'
  AND p.permission_key = 'inventory.stocktake.complete';

-- Chủ cửa hàng bấm "Đã xem" → hết cảnh báo cho mọi người nhận cùng sự kiện.
CREATE INDEX IF NOT EXISTS notifications_alert_event_idx ON notifications ((data->>'_eventId'))
  WHERE template IN ('doc.cancelled', 'doc.alert');
