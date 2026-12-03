-- Gói 5 (CR-023, đối chiếu KiotViet KV-018, QĐ-06): đặt hàng khách + tiền cọc.
-- Chỉ THÊM bảng / cột / giá trị → tương thích ngược khi 2 bản API thay phiên (S21).

-- Phiếu đặt hàng (DH): chứng từ ghi sổ chỉ có phần quỹ (thu cọc). Hủy = phiếu chi đảo tại ngày hủy (QĐ-11).
CREATE TABLE orders (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  sold_by uuid NOT NULL REFERENCES users(id),
  customer_id uuid NULL REFERENCES customers(id),
  price_book_id uuid NULL REFERENCES price_books(id),
  sale_channel_id uuid NULL REFERENCES sale_channels(id),
  expected_at timestamptz NULL,
  receiver_name text NULL,
  receiver_phone text NULL,
  delivery_address text NULL,
  note text NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  total_goods numeric(18,2) NOT NULL DEFAULT 0,
  line_discount_total numeric(18,2) NOT NULL DEFAULT 0,
  discount numeric(18,2) NOT NULL DEFAULT 0,
  discount_ratio numeric(9,4) NULL,
  total numeric(18,2) NOT NULL CHECK (total >= 0),
  deposit numeric(18,2) NOT NULL DEFAULT 0 CHECK (deposit >= 0),
  deposit_method text NULL,
  deposit_fund_id uuid NULL REFERENCES cash_funds(id),
  -- Phần cọc đã trừ vào hóa đơn (QĐ-06) — hóa đơn ghi / hủy cập nhật có điều kiện.
  deposit_used numeric(18,2) NOT NULL DEFAULT 0 CHECK (deposit_used >= 0 AND deposit_used <= deposit),
  completed_at timestamptz NULL,
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL)),
  CHECK (deposit = 0 OR customer_id IS NOT NULL)
);
CREATE INDEX orders_branch_time_idx ON orders (branch_id, txn_time DESC);
CREATE INDEX orders_customer_idx ON orders (customer_id);

CREATE TABLE order_lines (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  unit_price numeric(18,4) NOT NULL CHECK (unit_price >= 0),
  line_amount numeric(18,2) NOT NULL,
  line_discount numeric(18,2) NOT NULL DEFAULT 0,
  line_discount_ratio numeric(9,4) NULL,
  promotion_id uuid NULL REFERENCES promotions(id),
  -- SL đã giao (Σ SL trên hóa đơn chưa hủy tạo từ phiếu đặt, cùng hàng).
  delivered_qty numeric(18,4) NOT NULL DEFAULT 0 CHECK (delivered_qty >= 0),
  note text NULL,
  UNIQUE (order_id, line_no),
  UNIQUE (order_id, product_id)
);

ALTER TABLE invoices ADD CONSTRAINT invoices_order_fk FOREIGN KEY (order_id) REFERENCES orders(id);
CREATE INDEX invoices_order_idx ON invoices (order_id) WHERE order_id IS NOT NULL;

-- Thanh toán bằng tiền cọc của phiếu đặt (không qua quỹ — tiền đã vào quỹ lúc thu cọc).
ALTER TABLE invoice_payments DROP CONSTRAINT IF EXISTS invoice_payments_method_check;
ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payments_method_check
  CHECK (method IN ('CASH','BANK_TRANSFER','CARD','WALLET','QR','POINTS','VOUCHER','COUPON','DEPOSIT'));

GRANT SELECT, INSERT, UPDATE, DELETE ON orders, order_lines TO app_rw;

-- Quyền mới cho vai trò mẫu đang có: Quản trị + Quản lý chi nhánh đủ quyền; Thu ngân xem / tạo.
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k FROM roles r
CROSS JOIN unnest(ARRAY['sales.order.view','sales.order.create','sales.order.update','sales.order.cancel']) AS k
WHERE r.is_system AND r.name IN ('Quản trị', 'Quản lý chi nhánh')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k FROM roles r
CROSS JOIN unnest(ARRAY['sales.order.view','sales.order.create']) AS k
WHERE r.is_system AND r.name = 'Thu ngân'
ON CONFLICT DO NOTHING;
