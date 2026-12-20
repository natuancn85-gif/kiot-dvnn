-- KV-067 (20/12/2026): Báo cáo khách hàng · Bán hàng và Báo cáo nhà cung cấp · Nhập hàng (như KiotViet). Hai quyền MỚI tách từ
-- quyền công nợ của cùng báo cáo (PERMISSION_GRANTS_FROM): ai đang xem được báo cáo công nợ khách / NCC thì xem được báo cáo
-- bán hàng / nhập hàng tương ứng. Chỉ THÊM dòng → không ai mất quyền, bản API cũ vẫn chạy (tương thích ngược).
WITH g(new_key, from_key) AS (VALUES
  ('report.customer.sales', 'report.customer.debt'),
  ('report.supplier.purchase', 'report.supplier.debt')
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, g.new_key FROM role_permissions rp JOIN g ON g.from_key = rp.permission_key
ON CONFLICT DO NOTHING;

-- Ghi đè riêng từng người: được thêm / bị bỏ quyền công nợ → quyền mới theo cùng.
WITH g(new_key, from_key) AS (VALUES
  ('report.customer.sales', 'report.customer.debt'),
  ('report.supplier.purchase', 'report.supplier.debt')
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT o.user_id, o.branch_id, g.new_key, o.granted
FROM user_permission_overrides o JOIN g ON g.from_key = o.permission_key
ON CONFLICT DO NOTHING;
