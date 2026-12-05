-- CR-050: phân quyền chi tiết như KiotViet. Khóa "quản lý" gộp được tách thành Thêm / Sửa / Xóa…; báo cáo tách theo từng mục.
-- Chỉ THÊM dòng (khóa cũ giữ nguyên) → không ai mất quyền đang có, bản API cũ vẫn chạy (tương thích ngược).
-- Sinh từ PERMISSION_SPLITS / PERMISSION_GRANTS_FROM (@kiot/contracts).

-- 1) Khóa cũ tách thành nhiều khóa mới: ai có khóa cũ thì có đủ khóa mới.
WITH m(old_key, new_key) AS (VALUES
  ('purchasing.cost_type.manage', 'purchasing.cost_type.create'),
  ('purchasing.cost_type.manage', 'purchasing.cost_type.update'),
  ('purchasing.cost_type.manage', 'purchasing.cost_type.delete'),
  ('marketing.promotion.manage', 'marketing.promotion.create'),
  ('marketing.promotion.manage', 'marketing.promotion.update'),
  ('marketing.voucher.manage', 'marketing.voucher.create'),
  ('marketing.voucher.manage', 'marketing.voucher.update'),
  ('marketing.voucher.manage', 'marketing.voucher.delete'),
  ('marketing.voucher.manage', 'marketing.voucher.issue'),
  ('cashbook.fund.manage', 'cashbook.fund.create'),
  ('cashbook.fund.manage', 'cashbook.fund.update'),
  ('platform.print_template.manage', 'platform.print_template.update'),
  ('hr.employee.manage', 'hr.employee.create'),
  ('hr.employee.manage', 'hr.employee.update'),
  ('hr.employee.manage', 'hr.employee.delete'),
  ('hr.employee.manage', 'hr.employee.salary_edit'),
  ('hr.timekeeping.manage', 'hr.timekeeping.create'),
  ('hr.timekeeping.manage', 'hr.timekeeping.update'),
  ('hr.timekeeping.manage', 'hr.timekeeping.delete'),
  ('hr.paysheet.manage', 'hr.paysheet.create'),
  ('hr.paysheet.manage', 'hr.paysheet.update'),
  ('hr.paysheet.manage', 'hr.paysheet.delete'),
  ('hr.paysheet.manage', 'hr.paysheet.lock'),
  ('hr.commission.manage', 'hr.commission.create'),
  ('hr.commission.manage', 'hr.commission.update'),
  ('hr.commission.manage', 'hr.commission.delete'),
  ('report.end_of_day.view', 'report.end_of_day.sales'),
  ('report.end_of_day.view', 'report.end_of_day.cash'),
  ('report.end_of_day.view', 'report.end_of_day.products'),
  ('report.end_of_day.view', 'report.end_of_day.summary'),
  ('report.sales.view', 'report.sales.time'),
  ('report.sales.view', 'report.sales.branch'),
  ('report.sales.view', 'report.sales.staff'),
  ('report.sales.view', 'report.product.sales'),
  ('report.sales.view', 'report.channel.sales'),
  ('report.profit.view', 'report.sales.profit'),
  ('report.profit.view', 'report.product.profit'),
  ('report.profit.view', 'report.finance.view'),
  ('report.inventory.view', 'report.product.stock'),
  ('report.debt.view', 'report.customer.debt'),
  ('report.debt.view', 'report.supplier.debt'),
  ('sales.settings.manage', 'sales.surcharge.view'),
  ('sales.settings.manage', 'sales.surcharge.create'),
  ('sales.settings.manage', 'sales.surcharge.update')
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, m.new_key FROM role_permissions rp JOIN m ON m.old_key = rp.permission_key
ON CONFLICT DO NOTHING;

WITH m(old_key, new_key) AS (VALUES
  ('purchasing.cost_type.manage', 'purchasing.cost_type.create'),
  ('purchasing.cost_type.manage', 'purchasing.cost_type.update'),
  ('purchasing.cost_type.manage', 'purchasing.cost_type.delete'),
  ('marketing.promotion.manage', 'marketing.promotion.create'),
  ('marketing.promotion.manage', 'marketing.promotion.update'),
  ('marketing.voucher.manage', 'marketing.voucher.create'),
  ('marketing.voucher.manage', 'marketing.voucher.update'),
  ('marketing.voucher.manage', 'marketing.voucher.delete'),
  ('marketing.voucher.manage', 'marketing.voucher.issue'),
  ('cashbook.fund.manage', 'cashbook.fund.create'),
  ('cashbook.fund.manage', 'cashbook.fund.update'),
  ('platform.print_template.manage', 'platform.print_template.update'),
  ('hr.employee.manage', 'hr.employee.create'),
  ('hr.employee.manage', 'hr.employee.update'),
  ('hr.employee.manage', 'hr.employee.delete'),
  ('hr.employee.manage', 'hr.employee.salary_edit'),
  ('hr.timekeeping.manage', 'hr.timekeeping.create'),
  ('hr.timekeeping.manage', 'hr.timekeeping.update'),
  ('hr.timekeeping.manage', 'hr.timekeeping.delete'),
  ('hr.paysheet.manage', 'hr.paysheet.create'),
  ('hr.paysheet.manage', 'hr.paysheet.update'),
  ('hr.paysheet.manage', 'hr.paysheet.delete'),
  ('hr.paysheet.manage', 'hr.paysheet.lock'),
  ('hr.commission.manage', 'hr.commission.create'),
  ('hr.commission.manage', 'hr.commission.update'),
  ('hr.commission.manage', 'hr.commission.delete'),
  ('report.end_of_day.view', 'report.end_of_day.sales'),
  ('report.end_of_day.view', 'report.end_of_day.cash'),
  ('report.end_of_day.view', 'report.end_of_day.products'),
  ('report.end_of_day.view', 'report.end_of_day.summary'),
  ('report.sales.view', 'report.sales.time'),
  ('report.sales.view', 'report.sales.branch'),
  ('report.sales.view', 'report.sales.staff'),
  ('report.sales.view', 'report.product.sales'),
  ('report.sales.view', 'report.channel.sales'),
  ('report.profit.view', 'report.sales.profit'),
  ('report.profit.view', 'report.product.profit'),
  ('report.profit.view', 'report.finance.view'),
  ('report.inventory.view', 'report.product.stock'),
  ('report.debt.view', 'report.customer.debt'),
  ('report.debt.view', 'report.supplier.debt'),
  ('sales.settings.manage', 'sales.surcharge.view'),
  ('sales.settings.manage', 'sales.surcharge.create'),
  ('sales.settings.manage', 'sales.surcharge.update')
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT ON (o.user_id, o.branch_id, m.new_key) o.user_id, o.branch_id, m.new_key, o.granted
FROM user_permission_overrides o JOIN m ON m.old_key = o.permission_key
ORDER BY o.user_id, o.branch_id, m.new_key, o.granted
ON CONFLICT DO NOTHING;

-- 2) Quyền mới tách từ quyền đang có (vd. "Xem SĐT" ← "Xem khách hàng"): vai trò có ĐỦ các quyền gốc thì được cấp.
WITH g(new_key, from_keys) AS (VALUES
  ('inventory.transfer.copy', ARRAY['inventory.transfer.create']::text[]),
  ('inventory.stocktake.copy', ARRAY['inventory.stocktake.create']::text[]),
  ('inventory.stock.view', ARRAY['catalog.product.view']::text[]),
  ('partners.supplier.phone', ARRAY['partners.supplier.view']::text[]),
  ('partners.supplier.debt.adjust_cancel', ARRAY['partners.supplier.debt.adjust']::text[]),
  ('partners.supplier.debt.pay_update', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.supplier.debt.pay_cancel', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('purchasing.receipt.complete', ARRAY['purchasing.receipt.create']::text[]),
  ('purchasing.receipt.copy', ARRAY['purchasing.receipt.create']::text[]),
  ('sales.stock.view', ARRAY['sales.invoice.create']::text[]),
  ('sales.invoice.update_info', ARRAY['sales.invoice.update']::text[]),
  ('sales.invoice.copy', ARRAY['sales.invoice.create']::text[]),
  ('sales.return.reprint', ARRAY['sales.return.view']::text[]),
  ('partners.customer.phone', ARRAY['partners.customer.view']::text[]),
  ('partners.customer.debt.adjust_cancel', ARRAY['partners.customer.debt.adjust']::text[]),
  ('partners.customer.debt.pay_update', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.customer.debt.pay_cancel', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('partners.points.view', ARRAY['partners.customer.view']::text[]),
  ('hr.employee.salary_view', ARRAY['hr.employee.view']::text[])
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, g.new_key FROM roles r CROSS JOIN g
WHERE (SELECT count(*) FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_key = ANY(g.from_keys)) = cardinality(g.from_keys)
ON CONFLICT DO NOTHING;

-- Ghi đè riêng từng người: bị bỏ 1 quyền gốc → bỏ luôn quyền mới; được thêm quyền gốc → thêm quyền mới khi vai trò
-- (hoặc ghi đè) cũng có đủ các quyền gốc còn lại.
WITH g(new_key, from_keys) AS (VALUES
  ('inventory.transfer.copy', ARRAY['inventory.transfer.create']::text[]),
  ('inventory.stocktake.copy', ARRAY['inventory.stocktake.create']::text[]),
  ('inventory.stock.view', ARRAY['catalog.product.view']::text[]),
  ('partners.supplier.phone', ARRAY['partners.supplier.view']::text[]),
  ('partners.supplier.debt.adjust_cancel', ARRAY['partners.supplier.debt.adjust']::text[]),
  ('partners.supplier.debt.pay_update', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.supplier.debt.pay_cancel', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('purchasing.receipt.complete', ARRAY['purchasing.receipt.create']::text[]),
  ('purchasing.receipt.copy', ARRAY['purchasing.receipt.create']::text[]),
  ('sales.stock.view', ARRAY['sales.invoice.create']::text[]),
  ('sales.invoice.update_info', ARRAY['sales.invoice.update']::text[]),
  ('sales.invoice.copy', ARRAY['sales.invoice.create']::text[]),
  ('sales.return.reprint', ARRAY['sales.return.view']::text[]),
  ('partners.customer.phone', ARRAY['partners.customer.view']::text[]),
  ('partners.customer.debt.adjust_cancel', ARRAY['partners.customer.debt.adjust']::text[]),
  ('partners.customer.debt.pay_update', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.customer.debt.pay_cancel', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('partners.points.view', ARRAY['partners.customer.view']::text[]),
  ('hr.employee.salary_view', ARRAY['hr.employee.view']::text[])
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT o.user_id, o.branch_id, g.new_key, false
FROM user_permission_overrides o JOIN g ON o.permission_key = ANY(g.from_keys)
WHERE NOT o.granted
ON CONFLICT DO NOTHING;

WITH g(new_key, from_keys) AS (VALUES
  ('inventory.transfer.copy', ARRAY['inventory.transfer.create']::text[]),
  ('inventory.stocktake.copy', ARRAY['inventory.stocktake.create']::text[]),
  ('inventory.stock.view', ARRAY['catalog.product.view']::text[]),
  ('partners.supplier.phone', ARRAY['partners.supplier.view']::text[]),
  ('partners.supplier.debt.adjust_cancel', ARRAY['partners.supplier.debt.adjust']::text[]),
  ('partners.supplier.debt.pay_update', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.supplier.debt.pay_cancel', ARRAY['partners.supplier.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('purchasing.receipt.complete', ARRAY['purchasing.receipt.create']::text[]),
  ('purchasing.receipt.copy', ARRAY['purchasing.receipt.create']::text[]),
  ('sales.stock.view', ARRAY['sales.invoice.create']::text[]),
  ('sales.invoice.update_info', ARRAY['sales.invoice.update']::text[]),
  ('sales.invoice.copy', ARRAY['sales.invoice.create']::text[]),
  ('sales.return.reprint', ARRAY['sales.return.view']::text[]),
  ('partners.customer.phone', ARRAY['partners.customer.view']::text[]),
  ('partners.customer.debt.adjust_cancel', ARRAY['partners.customer.debt.adjust']::text[]),
  ('partners.customer.debt.pay_update', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.update']::text[]),
  ('partners.customer.debt.pay_cancel', ARRAY['partners.customer.debt.pay', 'cashbook.voucher.cancel']::text[]),
  ('partners.points.view', ARRAY['partners.customer.view']::text[]),
  ('hr.employee.salary_view', ARRAY['hr.employee.view']::text[])
),
eff AS (
  SELECT ubr.user_id, ubr.branch_id, rp.permission_key FROM user_branch_roles ubr JOIN role_permissions rp ON rp.role_id = ubr.role_id
  WHERE NOT EXISTS (SELECT 1 FROM user_permission_overrides x WHERE x.user_id = ubr.user_id AND x.branch_id = ubr.branch_id
                    AND x.permission_key = rp.permission_key AND NOT x.granted)
  UNION
  SELECT user_id, branch_id, permission_key FROM user_permission_overrides WHERE granted
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT DISTINCT o.user_id, o.branch_id, g.new_key, true
FROM user_permission_overrides o JOIN g ON o.permission_key = ANY(g.from_keys)
WHERE o.granted
  AND (SELECT count(DISTINCT e.permission_key) FROM eff e WHERE e.user_id = o.user_id AND e.branch_id = o.branch_id
       AND e.permission_key = ANY(g.from_keys)) = cardinality(g.from_keys)
ON CONFLICT DO NOTHING;

