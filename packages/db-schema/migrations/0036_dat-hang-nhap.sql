-- Đặt hàng nhập (DHN — CR-065, 20/12/2026): phiếu đặt hàng gửi nhà cung cấp, KHÔNG ghi sổ (không đổi tồn, giá vốn, công nợ, quỹ).
-- Phiếu nhập tạo từ phiếu đặt mang `purchase_receipts.purchase_order_id` (cột có sẵn từ 0001); số đã nhập = Σ dòng phiếu nhập
-- đã hoàn thành của phiếu đặt (tính lúc đọc — hủy phiếu nhập thì tự giảm). Chỉ THÊM bảng / khóa ngoại → bản API cũ vẫn chạy.
CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  supplier_id uuid NULL REFERENCES suppliers(id),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','CONFIRMED','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL DEFAULT now(),
  expected_date date NULL,
  note text NULL,
  total numeric(18,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  client_uuid uuid NOT NULL UNIQUE,
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL))
);
CREATE INDEX purchase_orders_branch_time_idx ON purchase_orders (branch_id, txn_time DESC);
CREATE INDEX purchase_orders_supplier_idx ON purchase_orders (supplier_id);

CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES purchase_orders(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_price numeric(18,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  line_amount numeric(18,2) NOT NULL DEFAULT 0,
  note text NULL,
  UNIQUE (order_id, line_no)
);
CREATE INDEX purchase_order_lines_product_idx ON purchase_order_lines (product_id);

ALTER TABLE purchase_receipts
  ADD CONSTRAINT purchase_receipts_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES purchase_orders(id);
CREATE INDEX purchase_receipts_purchase_order_idx ON purchase_receipts (purchase_order_id) WHERE purchase_order_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON purchase_orders, purchase_order_lines TO app_rw;

-- Quyền MỚI của tính năng mới: ai đang xem / tạo / sửa / hủy phiếu nhập hàng thì làm được việc tương ứng với phiếu đặt hàng nhập
-- (PERMISSION_GRANTS_FROM). Chỉ THÊM dòng → không ai mất quyền, không ai được thêm quyền ngoài nhóm Nhập hàng.
WITH g(new_key, from_key) AS (VALUES
  ('purchasing.order.view', 'purchasing.receipt.view'),
  ('purchasing.order.create', 'purchasing.receipt.create'),
  ('purchasing.order.update', 'purchasing.receipt.update'),
  ('purchasing.order.cancel', 'purchasing.receipt.cancel')
)
INSERT INTO role_permissions(role_id, permission_key)
SELECT DISTINCT rp.role_id, g.new_key FROM role_permissions rp JOIN g ON g.from_key = rp.permission_key
ON CONFLICT DO NOTHING;

WITH g(new_key, from_key) AS (VALUES
  ('purchasing.order.view', 'purchasing.receipt.view'),
  ('purchasing.order.create', 'purchasing.receipt.create'),
  ('purchasing.order.update', 'purchasing.receipt.update'),
  ('purchasing.order.cancel', 'purchasing.receipt.cancel')
)
INSERT INTO user_permission_overrides(user_id, branch_id, permission_key, granted)
SELECT o.user_id, o.branch_id, g.new_key, o.granted
FROM user_permission_overrides o JOIN g ON g.from_key = o.permission_key
ON CONFLICT DO NOTHING;
