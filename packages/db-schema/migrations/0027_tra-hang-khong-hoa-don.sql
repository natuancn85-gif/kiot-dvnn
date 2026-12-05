-- Rà bảo mật vòng 3 (CR-047): quyền mới "Trả hàng không theo hóa đơn" (trả nhanh, hoàn tiền theo giá nhập tay).
-- Cấp sẵn cho vai trò đang có quyền tạo phiếu trả, TRỪ vai trò mẫu "Thu ngân" (thu ngân trả theo hóa đơn; cần trả nhanh thì
-- Chủ cửa hàng tự tích thêm). Chỉ thêm dòng → tương thích ngược (bản API cũ không đọc quyền này).
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, 'sales.return.without_invoice'
FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
WHERE rp.permission_key = 'sales.return.create' AND NOT (r.is_system AND r.name = 'Thu ngân')
ON CONFLICT DO NOTHING;
