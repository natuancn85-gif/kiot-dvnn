-- Đặt hàng nhập — giảm giá, chi phí, tiền trả trước NCC (CR-066, 21/12/2026). Chỉ THÊM cột có mặc định → bản API cũ vẫn chạy.
-- - Giảm giá từng dòng (`purchase_order_lines.discount`) và giảm giá cả phiếu (`purchase_orders.discount`).
-- - Chi phí nhập trả NCC (`purchase_orders.costs`: [{costTypeId, name, amount}]) — phiếu đặt KHÔNG ghi sổ nên giữ dạng chụp lại.
-- - `total` vẫn là tổng tiền hàng (sau giảm giá dòng); cần trả NCC = total − discount + cost_total.
-- - Tiền trả trước NCC = phiếu chi sổ quỹ (related_doc_type 'PURCHASE_ORDER'), không có cột riêng ở đây.
ALTER TABLE purchase_order_lines
  ADD COLUMN discount numeric(18,2) NOT NULL DEFAULT 0 CHECK (discount >= 0);
ALTER TABLE purchase_orders
  ADD COLUMN discount numeric(18,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  ADD COLUMN costs jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN cost_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (cost_total >= 0);
