-- Gói 2 (CR-020, đối chiếu KiotViet KV-014): khuyến mại + voucher.
-- Chỉ THÊM bảng / cột (cột mới cho phép NULL) → tương thích ngược khi 2 bản API thay phiên (S21).

-- Khuyến mại: điều kiện + quy tắc (jsonb, API kiểm cấu trúc). Đồng bộ xuống máy bán (máy tự tính như máy chủ — domain-core).
CREATE TABLE promotions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(name) > 0),
  kind text NOT NULL CHECK (kind IN ('INVOICE_DISCOUNT','INVOICE_GIFT','PRODUCT_DISCOUNT','BUY_GET')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  start_at timestamptz NULL,
  end_at timestamptz NULL,
  branch_ids uuid[] NULL,
  customer_group_ids uuid[] NULL,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text NULL,
  txid xid8 NOT NULL,
  CHECK (start_at IS NULL OR end_at IS NULL OR start_at <= end_at)
);
CREATE TRIGGER trg_promotions_txid BEFORE INSERT OR UPDATE ON promotions FOR EACH ROW EXECUTE FUNCTION bump_sync_txid();
CREATE INDEX promotions_txid_idx ON promotions (txid);

-- Khuyến mại giảm giá hóa đơn đã áp (giảm dòng ghi ở invoice_lines.promotion_id có sẵn).
ALTER TABLE invoices ADD COLUMN promotion_id uuid NULL REFERENCES promotions(id);

-- Voucher: đợt phát hành (mệnh giá, hạn, chi nhánh dùng được) → từng mã.
CREATE TABLE voucher_campaigns (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(name) > 0),
  value numeric(18,2) NOT NULL CHECK (value > 0),
  min_invoice_total numeric(18,2) NOT NULL DEFAULT 0 CHECK (min_invoice_total >= 0),
  start_at timestamptz NULL,
  end_at timestamptz NULL,
  branch_ids uuid[] NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  note text NULL
);

CREATE TABLE vouchers (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL REFERENCES voucher_campaigns(id),
  code text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('ISSUED','USED','CANCELLED')),
  used_invoice_id uuid NULL REFERENCES invoices(id),
  used_at timestamptz NULL,
  CHECK ((status = 'USED') = (used_invoice_id IS NOT NULL))
);
CREATE INDEX vouchers_campaign_idx ON vouchers (campaign_id, status);

-- Thanh toán không qua quỹ (VOUCHER, POINTS): ghi mã voucher dùng để trả.
ALTER TABLE invoice_payments ADD COLUMN voucher_id uuid NULL REFERENCES vouchers(id);

GRANT SELECT, INSERT, UPDATE, DELETE ON promotions, voucher_campaigns, vouchers TO app_rw;

-- Quyền mới cho vai trò mẫu đang có (CSDL đã chạy thật): Quản trị + Quản lý chi nhánh được xem / quản lý khuyến mại, voucher.
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k FROM roles r
CROSS JOIN unnest(ARRAY['marketing.promotion.view','marketing.promotion.manage','marketing.voucher.view','marketing.voucher.manage']) AS k
WHERE r.is_system AND r.name IN ('Quản trị', 'Quản lý chi nhánh')
ON CONFLICT DO NOTHING;
