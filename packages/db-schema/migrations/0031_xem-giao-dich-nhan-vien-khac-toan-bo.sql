-- CR-059: quyền "Xem, chỉnh sửa giao dịch của nhân viên khác" (sales.other_staff.view) nay áp cho cả nhập hàng, kho, sổ quỹ
-- (trước chỉ áp cho bán hàng). Để không ai đang làm việc bị mất phiếu khỏi danh sách: vai trò / quyền lẻ đang xem được phiếu
-- nhập, trả hàng nhập, chuyển kho, kiểm kho, xuất hủy / xuất dùng, sổ quỹ thì được cấp sẵn quyền này. Chủ cửa hàng bỏ tích sau
-- nếu muốn người đó chỉ thấy phiếu của mình. Chỉ THÊM dòng (tương thích ngược).
WITH v(k) AS (VALUES
  ('purchasing.receipt.view'), ('purchasing.return.view'), ('inventory.transfer.view'), ('inventory.stocktake.view'),
  ('inventory.internal_issue.view'), ('inventory.disposal.view'), ('cashbook.fund.view')
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, 'sales.other_staff.view' FROM role_permissions rp JOIN v ON v.k = rp.permission_key
ON CONFLICT DO NOTHING;

WITH v(k) AS (VALUES
  ('purchasing.receipt.view'), ('purchasing.return.view'), ('inventory.transfer.view'), ('inventory.stocktake.view'),
  ('inventory.internal_issue.view'), ('inventory.disposal.view'), ('cashbook.fund.view')
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT o.user_id, o.branch_id, 'sales.other_staff.view', true
FROM user_permission_overrides o JOIN v ON v.k = o.permission_key WHERE o.granted
ON CONFLICT DO NOTHING;
