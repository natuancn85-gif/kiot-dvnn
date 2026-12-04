-- CR-037 (12/2026): module Thuế & Kế toán — thông tin người nộp thuế theo chi nhánh, ngành nghề tính thuế theo nhóm hàng,
-- tờ khai thuế hộ kinh doanh, hóa đơn điện tử (kết nối nhà cung cấp + chứng từ phát hành).
-- Chỉ thêm bảng mới + quyền cho vai trò mẫu → bản API cũ vẫn chạy (S21: migration tương thích ngược).

-- Thông tin người nộp thuế: mỗi chi nhánh = 1 địa điểm kinh doanh (hộ kinh doanh khai theo địa điểm).
CREATE TABLE tax_profiles (
  branch_id uuid PRIMARY KEY REFERENCES branches(id),
  taxpayer_type text NOT NULL DEFAULT 'HOUSEHOLD' CHECK (taxpayer_type IN ('HOUSEHOLD','ENTERPRISE')),
  -- Hộ kinh doanh: TNCN theo tỷ lệ % doanh thu (RATE) hoặc theo lợi nhuận (PROFIT).
  hkd_method text NOT NULL DEFAULT 'RATE' CHECK (hkd_method IN ('RATE','PROFIT')),
  taxpayer_name text NULL,
  tax_code text NULL,
  address text NULL,
  phone text NULL,
  email text NULL,
  bank_account text NULL,
  tax_office text NULL,
  -- Ngành nghề mặc định cho hàng chưa gán nhóm (mã HKD_TAX_GROUPS trong domain-core).
  default_group text NOT NULL DEFAULT 'GOODS' CHECK (default_group IN ('GOODS','SERVICE','RENTAL','PRODUCTION','OTHER')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES users(id)
);

-- Ngành nghề tính thuế theo nhóm hàng (nhóm con không gán → theo nhóm cha → mặc định của chi nhánh).
CREATE TABLE tax_category_groups (
  category_id uuid PRIMARY KEY REFERENCES categories(id),
  group_code text NOT NULL CHECK (group_code IN ('GOODS','SERVICE','RENTAL','PRODUCTION','OTHER')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES users(id)
);

-- Tờ khai thuế đã lập: chụp số liệu lúc lập (data), đánh dấu đã nộp. Lập lại cùng kỳ = tờ khai bổ sung (revision + 1).
CREATE SEQUENCE tax_declaration_code_seq;
CREATE TABLE tax_declarations (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  form text NOT NULL CHECK (form IN ('HKD_QUARTER','HKD_YEAR')),
  period_year integer NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  period_quarter integer NULL CHECK (period_quarter BETWEEN 1 AND 4),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED')),
  revenue numeric(18,2) NOT NULL DEFAULT 0,
  vat_amount numeric(18,2) NOT NULL DEFAULT 0,
  pit_amount numeric(18,2) NOT NULL DEFAULT 0,
  data jsonb NOT NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz NULL,
  submitted_by uuid NULL REFERENCES users(id),
  CHECK ((form = 'HKD_QUARTER') = (period_quarter IS NOT NULL)),
  CHECK ((status = 'SUBMITTED') = (submitted_at IS NOT NULL))
);
CREATE UNIQUE INDEX tax_declarations_period_uq
  ON tax_declarations (branch_id, form, period_year, COALESCE(period_quarter, 0), revision);

-- Kết nối nhà cung cấp hóa đơn điện tử (ký hiệu mẫu số / ký hiệu hóa đơn, thông tin đăng nhập ở config — không trả ra API).
CREATE TABLE einvoice_accounts (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  provider text NOT NULL,
  tax_code text NOT NULL,
  template_code text NULL,
  series text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}',
  -- NULL = mọi chi nhánh.
  branch_ids uuid[] NULL,
  -- Tự phát hành khi hóa đơn bán hoàn thành (cần việc nền sự kiện).
  auto_issue boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NULL REFERENCES users(id)
);

-- Hóa đơn điện tử của hóa đơn bán: 1 dòng / hóa đơn. PENDING = chờ gửi nhà cung cấp (việc nền gửi lại khi lỗi mạng).
-- invoices.e_invoice_status do module này cập nhật (01-csdl-gd1 §10: cột chừa sẵn cho I1).
CREATE TABLE einvoice_documents (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL UNIQUE REFERENCES invoices(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  account_id uuid NOT NULL REFERENCES einvoice_accounts(id),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ISSUED','ERROR')),
  buyer jsonb NOT NULL DEFAULT '{}',
  -- Nội dung gửi nhà cung cấp, chụp lúc yêu cầu phát hành (gửi lại dùng đúng nội dung này).
  payload jsonb NOT NULL DEFAULT '{}',
  total numeric(18,2) NOT NULL,
  vat_total numeric(18,2) NOT NULL DEFAULT 0,
  provider_ref text NULL,
  template_code text NULL,
  series text NULL,
  invoice_no text NULL,
  lookup_code text NULL,
  issued_at timestamptz NULL,
  error_message text NULL,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_until timestamptz NULL,
  requested_by uuid NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'ISSUED') = (issued_at IS NOT NULL))
);
CREATE INDEX einvoice_documents_branch_idx ON einvoice_documents (branch_id, status, created_at DESC);
CREATE INDEX einvoice_documents_pending_idx ON einvoice_documents (next_attempt_at) WHERE status = 'PENDING';

GRANT SELECT, INSERT, UPDATE, DELETE ON tax_profiles, tax_category_groups, tax_declarations, einvoice_accounts,
  einvoice_documents TO app_rw;
GRANT USAGE, SELECT ON SEQUENCE tax_declaration_code_seq TO app_rw;

-- Quyền mới cho vai trò mẫu đang có: Quản trị + Quản lý chi nhánh.
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k FROM roles r
CROSS JOIN unnest(ARRAY['accounting.tax.view','accounting.tax.manage','accounting.einvoice.view',
  'accounting.einvoice.issue','accounting.einvoice.config']) AS k
WHERE r.is_system AND r.name IN ('Quản trị', 'Quản lý chi nhánh')
ON CONFLICT DO NOTHING;
