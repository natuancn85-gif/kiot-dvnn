-- CR-059: thêm quyền "Xem, chỉnh sửa phiếu nhập hàng, kho và sổ quỹ của nhân viên khác" (inventory.other_staff.view) — tách khỏi
-- quyền của bán hàng (sales.other_staff.view, GIỮ NGUYÊN: không ai được cấp thêm quyền xem hóa đơn của người khác).
-- Trước CR-059 phần nhập hàng / kho / sổ quỹ không xét "phiếu của ai" → ai đang xem được các loại phiếu đó thì được cấp sẵn
-- quyền mới, để không ai mất phiếu khỏi danh sách. Chủ cửa hàng bỏ tích sau nếu muốn người đó chỉ thấy phiếu của mình.
-- Chỉ THÊM dòng (tương thích ngược).
WITH v(k) AS (VALUES
  ('purchasing.receipt.view'), ('purchasing.return.view'), ('inventory.transfer.view'), ('inventory.stocktake.view'),
  ('inventory.internal_issue.view'), ('inventory.disposal.view'), ('cashbook.fund.view')
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, 'inventory.other_staff.view' FROM role_permissions rp JOIN v ON v.k = rp.permission_key
ON CONFLICT DO NOTHING;

WITH v(k) AS (VALUES
  ('purchasing.receipt.view'), ('purchasing.return.view'), ('inventory.transfer.view'), ('inventory.stocktake.view'),
  ('inventory.internal_issue.view'), ('inventory.disposal.view'), ('cashbook.fund.view')
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT o.user_id, o.branch_id, 'inventory.other_staff.view', true
FROM user_permission_overrides o JOIN v ON v.k = o.permission_key WHERE o.granted
ON CONFLICT DO NOTHING;

-- CR-059: quyền "Xem và sửa giá nhập" (purchasing.price.view) trước đây không có tác dụng (ai xem được phiếu nhập cũng thấy giá).
-- Nay có tác dụng → vai trò / quyền lẻ đang xem được phiếu nhập / trả hàng nhập được cấp sẵn, không ai đang thấy giá bị mất.
WITH v(k) AS (VALUES ('purchasing.receipt.view'), ('purchasing.return.view'))
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, 'purchasing.price.view' FROM role_permissions rp JOIN v ON v.k = rp.permission_key
ON CONFLICT DO NOTHING;

WITH v(k) AS (VALUES ('purchasing.receipt.view'), ('purchasing.return.view'))
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT o.user_id, o.branch_id, 'purchasing.price.view', true
FROM user_permission_overrides o JOIN v ON v.k = o.permission_key WHERE o.granted
ON CONFLICT DO NOTHING;
