-- 0001_init.sql — Schema GĐ1 theo docs/thiet-ke/04-csdl-api/01-csdl-gd1.md (S01)
-- Kiểu số: qty numeric(18,4) · price numeric(18,4) · ucost numeric(18,6) · val4 numeric(20,4)
--          money numeric(18,2) · pts numeric(18,2) · ratio numeric(9,4)
-- id: UUID v7 do ứng dụng sinh (không đặt DEFAULT).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =====================================================================
-- 1. platform
-- =====================================================================
CREATE TABLE users (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  username text NOT NULL,
  password_hash text NOT NULL,
  display_name text NOT NULL,
  phone text NULL,
  email text NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  is_owner boolean NOT NULL DEFAULT false,
  two_factor_secret text NULL,
  deleted_at timestamptz NULL
);
CREATE UNIQUE INDEX users_username_uq ON users (lower(username));
CREATE UNIQUE INDEX users_owner_uq ON users (is_owner) WHERE is_owner;

CREATE TABLE branches (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,4}$'),
  name text NOT NULL,
  phone text NULL,
  address text NULL,
  area text NULL,
  ward text NULL,
  pickup_address text NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  lock_date date NULL,
  txid xid8 NOT NULL
);

CREATE TABLE warehouses (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  code text NOT NULL,
  name text NOT NULL,
  allows_direct_sale boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  txid xid8 NOT NULL,
  UNIQUE (branch_id, code)
);
CREATE UNIQUE INDEX warehouses_default_uq ON warehouses (branch_id) WHERE is_default;

CREATE TABLE roles (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE,
  is_system boolean NOT NULL DEFAULT false,
  txid xid8 NOT NULL
);

CREATE TABLE role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id),
  permission_key text NOT NULL,
  txid xid8 NOT NULL,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE user_branch_roles (
  user_id uuid NOT NULL REFERENCES users(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  txid xid8 NOT NULL,
  PRIMARY KEY (user_id, branch_id)
);

CREATE TABLE user_permission_overrides (
  user_id uuid NOT NULL REFERENCES users(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  permission_key text NOT NULL,
  granted boolean NOT NULL,
  txid xid8 NOT NULL,
  PRIMARY KEY (user_id, branch_id, permission_key)
);

CREATE TABLE user_access_windows (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time time NOT NULL,
  end_time time NOT NULL
);

CREATE TABLE devices (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^M[0-9]{3,5}$'),
  branch_id uuid NOT NULL REFERENCES branches(id),
  name text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED')),
  last_seen_at timestamptz NULL,
  last_clock_offset_ms bigint NULL,
  last_device_seq bigint NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  device_id uuid NULL REFERENCES devices(id),
  refresh_token_hash text NOT NULL UNIQUE,
  ip text NULL,
  user_agent text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE settings (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  scope text NOT NULL CHECK (scope IN ('SYSTEM','BRANCH')),
  branch_id uuid NULL REFERENCES branches(id),
  key text NOT NULL,
  value jsonb NOT NULL,
  txid xid8 NOT NULL,
  CHECK ((scope = 'SYSTEM') = (branch_id IS NULL)),
  UNIQUE NULLS NOT DISTINCT (scope, branch_id, key)
);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY,
  at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NULL,
  branch_id uuid NULL,
  device_id uuid NULL,
  ip text NULL,
  module text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NULL,
  entity_code text NULL,
  before jsonb NULL,
  after jsonb NULL,
  PRIMARY KEY (id, at)
) PARTITION BY RANGE (at);
CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT;
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);
CREATE INDEX audit_logs_branch_idx ON audit_logs (branch_id, at);

CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  branch_id uuid NULL REFERENCES branches(id),
  template text NOT NULL,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz NULL
);
CREATE INDEX notifications_user_idx ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE print_templates (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  doc_type text NOT NULL,
  name text NOT NULL,
  paper_size text NOT NULL CHECK (paper_size IN ('K57','K80','A5','A4','LABEL')),
  html text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  branch_id uuid NULL REFERENCES branches(id)
);
CREATE UNIQUE INDEX print_templates_default_uq ON print_templates (doc_type, branch_id) NULLS NOT DISTINCT WHERE is_default;

-- =====================================================================
-- 2. catalog
-- =====================================================================
CREATE TABLE categories (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  parent_id uuid NULL REFERENCES categories(id),
  name text NOT NULL CHECK (length(name) <= 125),
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 3),
  sort_order integer NOT NULL DEFAULT 0,
  deleted_at timestamptz NULL,
  txid xid8 NOT NULL
);
CREATE UNIQUE INDEX categories_name_uq ON categories (parent_id, lower(name)) NULLS NOT DISTINCT WHERE deleted_at IS NULL;

CREATE TABLE user_product_group_scopes (
  user_id uuid NOT NULL REFERENCES users(id),
  category_id uuid NOT NULL REFERENCES categories(id),
  PRIMARY KEY (user_id, category_id)
);

CREATE TABLE brands (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL,
  deleted_at timestamptz NULL,
  txid xid8 NOT NULL
);
CREATE UNIQUE INDEX brands_name_uq ON brands (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE shelves (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE
);

CREATE TABLE products (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  barcode text NULL,
  name text NOT NULL,
  full_name text NOT NULL,
  type text NOT NULL DEFAULT 'GOODS' CHECK (type IN ('GOODS','SERVICE','COMBO')),
  category_id uuid NOT NULL REFERENCES categories(id),
  brand_id uuid NULL REFERENCES brands(id),
  master_product_id uuid NULL REFERENCES products(id),
  master_unit_id uuid NULL REFERENCES products(id),
  unit_name text NOT NULL DEFAULT '',
  conversion_value numeric(18,4) NOT NULL DEFAULT 1 CHECK (conversion_value > 0),
  base_price numeric(18,4) NOT NULL DEFAULT 0 CHECK (base_price >= 0),
  weight numeric(18,4) NULL,
  allows_sale boolean NOT NULL DEFAULT true,
  is_reward_point boolean NOT NULL DEFAULT true,
  is_lot_tracked boolean NOT NULL DEFAULT false,
  lot_required boolean NOT NULL DEFAULT false,
  is_serial_tracked boolean NOT NULL DEFAULT false,
  serial_required boolean NOT NULL DEFAULT false,
  is_manufactured boolean NOT NULL DEFAULT false,
  vat_rate_sale numeric(9,4) NULL,
  vat_rate_purchase numeric(9,4) NULL,
  vat_category_sale text NULL CHECK (vat_category_sale IN ('RATE','KCT','KKKNT')),
  apply_tax_reduction boolean NOT NULL DEFAULT false,
  min_qty numeric(18,4) NULL,
  max_qty numeric(18,4) NULL,
  description text NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  deleted_at timestamptz NULL,
  txid xid8 NOT NULL,
  CHECK (master_unit_id IS NULL OR master_unit_id <> id),
  CHECK (master_unit_id IS NOT NULL OR conversion_value = 1),
  CHECK (NOT is_serial_tracked OR conversion_value = trunc(conversion_value)),
  CHECK (type <> 'COMBO' OR (NOT is_lot_tracked AND NOT is_serial_tracked))
);
CREATE UNIQUE INDEX products_barcode_uq ON products (barcode) WHERE barcode IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX products_master_unit_idx ON products (master_unit_id);
CREATE INDEX products_master_product_idx ON products (master_product_id);
CREATE INDEX products_name_trgm ON products USING gin (lower(full_name) gin_trgm_ops);
CREATE INDEX products_code_trgm ON products USING gin (code gin_trgm_ops);

CREATE TABLE product_barcodes (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  barcode text NOT NULL UNIQUE,
  txid xid8 NOT NULL
);

CREATE TABLE product_attributes (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  name text NOT NULL,
  value text NOT NULL,
  txid xid8 NOT NULL,
  UNIQUE (product_id, name)
);

CREATE TABLE product_images (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  url text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE product_shelves (
  product_id uuid NOT NULL REFERENCES products(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  shelf_id uuid NOT NULL REFERENCES shelves(id),
  PRIMARY KEY (product_id, branch_id, shelf_id)
);

CREATE TABLE product_branch_status (
  product_id uuid NOT NULL REFERENCES products(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  allows_sale boolean NOT NULL,
  txid xid8 NOT NULL,
  PRIMARY KEY (product_id, branch_id)
);

CREATE TABLE product_formulas (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  component_id uuid NOT NULL REFERENCES products(id),
  quantity numeric(18,4) NOT NULL CHECK (quantity > 0),
  txid xid8 NOT NULL,
  UNIQUE (product_id, component_id),
  CHECK (product_id <> component_id)
);

CREATE TABLE price_books (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE,
  start_at timestamptz NULL,
  end_at timestamptz NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  base_source text NULL CHECK (base_source IN ('GENERAL','PRICEBOOK','COST','LAST_PURCHASE')),
  base_price_book_id uuid NULL REFERENCES price_books(id),
  formula_level smallint NOT NULL DEFAULT 0 CHECK (formula_level BETWEEN 0 AND 2),
  formula_type text NULL CHECK (formula_type IN ('PERCENT','AMOUNT')),
  formula_value numeric(18,4) NULL,
  rounding text NOT NULL DEFAULT 'NONE' CHECK (rounding IN ('NONE','UNIT','TEN','HUNDRED','THOUSAND','TEN_THOUSAND')),
  auto_update boolean NOT NULL DEFAULT false,
  auto_add_products boolean NOT NULL DEFAULT false,
  outside_rule text NOT NULL DEFAULT 'ALLOW_WARN' CHECK (outside_rule IN ('ALLOW_WARN','DENY')),
  is_updating boolean NOT NULL DEFAULT false,
  txid xid8 NOT NULL,
  CHECK (base_price_book_id IS NULL OR base_price_book_id <> id),
  CHECK ((base_source = 'PRICEBOOK') = (base_price_book_id IS NOT NULL))
);

CREATE TABLE price_book_scopes (
  id uuid PRIMARY KEY,
  price_book_id uuid NOT NULL REFERENCES price_books(id),
  scope_type text NOT NULL CHECK (scope_type IN ('BRANCH','CUSTOMER_GROUP','USER')),
  scope_id uuid NOT NULL,
  txid xid8 NOT NULL,
  UNIQUE (price_book_id, scope_type, scope_id)
);

CREATE TABLE price_book_items (
  price_book_id uuid NOT NULL REFERENCES price_books(id),
  product_id uuid NOT NULL REFERENCES products(id),
  price numeric(18,4) NOT NULL CHECK (price >= 0),
  txid xid8 NOT NULL,
  PRIMARY KEY (price_book_id, product_id)
);

CREATE TABLE price_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  price_book_id uuid NULL REFERENCES price_books(id),
  product_id uuid NOT NULL REFERENCES products(id),
  old_price numeric(18,4) NULL,
  new_price numeric(18,4) NOT NULL,
  changed_by uuid NOT NULL REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX price_history_product_idx ON price_history (product_id, changed_at DESC);

CREATE TABLE user_device_prefs (
  user_id uuid NOT NULL REFERENCES users(id),
  device_id uuid NOT NULL REFERENCES devices(id),
  last_price_book_id uuid NULL REFERENCES price_books(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_id)
);

CREATE TABLE product_lots (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  product_id uuid NOT NULL REFERENCES products(id),
  lot_name text NOT NULL,
  expiry_date date NULL,
  UNIQUE (product_id, lot_name)
);

CREATE TABLE product_serials (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  product_id uuid NOT NULL REFERENCES products(id),
  serial text NOT NULL,
  status text NOT NULL DEFAULT 'IN_STOCK'
    CHECK (status IN ('IN_STOCK','IN_TRANSIT','SOLD','RETURNED_TO_SUPPLIER','DISPOSED','LOST')),
  warehouse_id uuid NULL REFERENCES warehouses(id),
  last_doc_type text NULL,
  last_doc_id uuid NULL,
  UNIQUE (product_id, serial)
);

-- =====================================================================
-- 3. partners
-- =====================================================================
CREATE TABLE customers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  name text NOT NULL,
  phone text NULL,
  sub_phone text NULL,
  email text NULL,
  address text NULL,
  area text NULL,
  ward text NULL,
  birth_date date NULL,
  gender text NULL CHECK (gender IN ('MALE','FEMALE','OTHER')),
  type text NOT NULL DEFAULT 'PERSON' CHECK (type IN ('PERSON','ORGANIZATION')),
  organization text NULL,
  tax_code text NULL,
  id_number text NULL,
  passport text NULL,
  einvoice_info jsonb NULL,
  owner_user_id uuid NULL REFERENCES users(id),
  debt_limit numeric(18,2) NULL,
  debt_days_limit integer NULL,
  client_uuid uuid NULL,
  merged_into_id uuid NULL REFERENCES customers(id),
  note text NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  deleted_at timestamptz NULL,
  txid xid8 NOT NULL
);
CREATE UNIQUE INDEX customers_branch_phone_uq ON customers (branch_id, phone) WHERE phone IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX customers_client_uuid_uq ON customers (client_uuid) WHERE client_uuid IS NOT NULL;
CREATE INDEX customers_sync_idx ON customers (branch_id, txid, id);
CREATE INDEX customers_name_trgm ON customers USING gin (lower(name) gin_trgm_ops);

CREATE TABLE customer_groups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE,
  discount numeric(18,2) NULL,
  discount_ratio numeric(9,4) NULL,
  owner_user_id uuid NULL REFERENCES users(id),
  auto_update boolean NOT NULL DEFAULT false,
  conditions jsonb NULL,
  branch_scope uuid[] NULL,
  note text NULL,
  deleted_at timestamptz NULL,
  txid xid8 NOT NULL,
  CHECK (discount IS NULL OR discount_ratio IS NULL)
);

CREATE TABLE customer_group_members (
  group_id uuid NOT NULL REFERENCES customer_groups(id),
  customer_id uuid NOT NULL REFERENCES customers(id),
  source text NOT NULL CHECK (source IN ('AUTO','MANUAL')),
  removed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  txid xid8 NOT NULL,
  PRIMARY KEY (group_id, customer_id)
);

CREATE TABLE supplier_groups (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE
);

CREATE TABLE suppliers (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  name text NOT NULL,
  phone text NULL,
  email text NULL,
  address text NULL,
  area text NULL,
  ward text NULL,
  organization text NULL,
  tax_code text NULL,
  contact_name text NULL,
  group_id uuid NULL REFERENCES supplier_groups(id),
  payment_terms_days integer NULL,
  note text NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  deleted_at timestamptz NULL
);
CREATE UNIQUE INDEX suppliers_branch_phone_uq ON suppliers (branch_id, phone) WHERE phone IS NOT NULL AND deleted_at IS NULL;

-- =====================================================================
-- 4. cashbook
-- =====================================================================
CREATE TABLE cash_funds (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  type text NOT NULL CHECK (type IN ('CASH','BANK','WALLET')),
  branch_id uuid NULL REFERENCES branches(id),
  name text NOT NULL,
  bank_name text NULL,
  account_number text NULL,
  account_name text NULL,
  qr_notify_registered boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  txid xid8 NOT NULL,
  CHECK ((type = 'CASH') = (branch_id IS NOT NULL))
);
CREATE UNIQUE INDEX cash_funds_cash_branch_uq ON cash_funds (branch_id) WHERE type = 'CASH';

CREATE TABLE cash_fund_branches (
  fund_id uuid NOT NULL REFERENCES cash_funds(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  txid xid8 NOT NULL,
  PRIMARY KEY (fund_id, branch_id)
);

CREATE TABLE cash_voucher_types (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('IN','OUT')),
  system_code text NULL UNIQUE,
  default_business_result boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE'))
);

-- Khối CT (đầu chứng từ) lặp lại ở mọi bảng chứng từ dưới đây.

CREATE TABLE sale_channels (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE,
  is_default boolean NOT NULL DEFAULT false,
  txid xid8 NOT NULL
);

CREATE TABLE shifts (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  user_id uuid NOT NULL REFERENCES users(id),
  device_id uuid NULL REFERENCES devices(id),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  opened_at timestamptz NOT NULL,
  closed_at timestamptz NULL,
  opening_cash numeric(18,2) NOT NULL DEFAULT 0,
  expected_cash numeric(18,2) NULL,
  actual_cash numeric(18,2) NULL,
  difference numeric(18,2) NULL,
  difference_reason text NULL,
  note text NULL,
  confirmed_by uuid NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX shifts_open_uq ON shifts (user_id, branch_id) WHERE status = 'OPEN';

CREATE TABLE cash_docs (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  doc_type text NOT NULL CHECK (doc_type IN ('PT','PC')),
  fund_id uuid NOT NULL REFERENCES cash_funds(id),
  voucher_type_id uuid NOT NULL REFERENCES cash_voucher_types(id),
  method text NOT NULL DEFAULT 'CASH' CHECK (method IN ('CASH','BANK_TRANSFER','CARD','WALLET','QR')),
  amount numeric(18,2) NOT NULL CHECK (amount > 0 AND amount = trunc(amount)),
  partner_type text NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER','USER','DELIVERY','OTHER')),
  partner_id uuid NULL,
  payer_payee_name text NULL,
  business_result boolean NOT NULL DEFAULT false,
  allocation_mode text NOT NULL DEFAULT 'NONE' CHECK (allocation_mode IN ('NONE','AUTO_OLDEST','MANUAL')),
  linked_doc_id uuid NULL REFERENCES cash_docs(id),
  shift_id uuid NULL REFERENCES shifts(id)
);
CREATE INDEX cash_docs_branch_time_idx ON cash_docs (branch_id, txn_time DESC);

CREATE TABLE cash_doc_allocations (
  id uuid PRIMARY KEY,
  cash_doc_id uuid NOT NULL REFERENCES cash_docs(id),
  target_doc_type text NOT NULL,
  target_doc_id uuid NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0)
);

CREATE TABLE payment_discounts (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  partner_type text NOT NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER')),
  partner_id uuid NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  allocation_mode text NOT NULL DEFAULT 'NONE' CHECK (allocation_mode IN ('NONE','AUTO_OLDEST','MANUAL'))
);
CREATE INDEX payment_discounts_branch_time_idx ON payment_discounts (branch_id, txn_time DESC);

CREATE TABLE debt_adjustments (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  partner_type text NOT NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER')),
  partner_id uuid NOT NULL,
  new_debt numeric(18,2) NOT NULL,
  delta numeric(18,2) NOT NULL DEFAULT 0
);
CREATE INDEX debt_adjustments_branch_time_idx ON debt_adjustments (branch_id, txn_time DESC);

-- =====================================================================
-- 5. purchasing
-- =====================================================================
CREATE TABLE purchase_cost_types (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('SUPPLIER','OTHER')),
  value numeric(18,2) NULL,
  value_ratio numeric(9,4) NULL,
  auto_apply boolean NOT NULL DEFAULT false,
  refundable boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  sort_order integer NOT NULL DEFAULT 0,
  CHECK ((value IS NULL) <> (value_ratio IS NULL))
);

CREATE TABLE purchase_cost_type_branches (
  cost_type_id uuid NOT NULL REFERENCES purchase_cost_types(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  PRIMARY KEY (cost_type_id, branch_id)
);

CREATE TABLE purchase_receipts (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  supplier_id uuid NULL REFERENCES suppliers(id),
  purchase_order_id uuid NULL,
  version_no integer NOT NULL DEFAULT 1,
  total_goods numeric(18,2) NOT NULL DEFAULT 0,
  discount numeric(18,2) NOT NULL DEFAULT 0,
  discount_ratio numeric(9,4) NULL,
  supplier_costs numeric(18,2) NOT NULL DEFAULT 0,
  other_costs numeric(18,2) NOT NULL DEFAULT 0,
  total_payable numeric(18,2) NOT NULL DEFAULT 0,
  paid numeric(18,2) NOT NULL DEFAULT 0,
  debt numeric(18,2) NOT NULL DEFAULT 0,
  paid_fund_id uuid NULL REFERENCES cash_funds(id),
  paid_method text NULL,
  received_by uuid NULL REFERENCES users(id)
);
CREATE INDEX purchase_receipts_branch_time_idx ON purchase_receipts (branch_id, txn_time DESC);
CREATE INDEX purchase_receipts_supplier_idx ON purchase_receipts (supplier_id, txn_time);

CREATE TABLE purchase_receipt_lines (
  id uuid PRIMARY KEY,
  receipt_id uuid NOT NULL REFERENCES purchase_receipts(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  line_amount numeric(18,2) NOT NULL DEFAULT 0,
  line_discount numeric(18,2) NOT NULL DEFAULT 0,
  line_discount_ratio numeric(9,4) NULL,
  allocated_discount numeric(18,2) NOT NULL DEFAULT 0,
  allocated_cost numeric(18,2) NOT NULL DEFAULT 0,
  stock_value numeric(20,4) NOT NULL DEFAULT 0,
  unit_cost_in numeric(18,6) NOT NULL DEFAULT 0,
  lot_id uuid NULL REFERENCES product_lots(id),
  qty_returned numeric(18,4) NOT NULL DEFAULT 0,
  UNIQUE (receipt_id, line_no)
);

CREATE TABLE purchase_receipt_costs (
  id uuid PRIMARY KEY,
  receipt_id uuid NOT NULL REFERENCES purchase_receipts(id),
  cost_type_id uuid NOT NULL REFERENCES purchase_cost_types(id),
  value numeric(18,2) NOT NULL,
  value_ratio numeric(9,4) NULL,
  is_supplier_expense boolean NOT NULL,
  refundable boolean NOT NULL
);

CREATE TABLE purchase_receipt_versions (
  id uuid PRIMARY KEY,
  receipt_id uuid NOT NULL REFERENCES purchase_receipts(id),
  version_no integer NOT NULL,
  snapshot jsonb NOT NULL,
  replaced_at timestamptz NOT NULL,
  replaced_by uuid NOT NULL REFERENCES users(id),
  UNIQUE (receipt_id, version_no)
);

CREATE TABLE purchase_returns (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  purchase_receipt_id uuid NULL REFERENCES purchase_receipts(id),
  supplier_id uuid NULL REFERENCES suppliers(id),
  total_return numeric(18,2) NOT NULL DEFAULT 0,
  refundable_costs numeric(18,2) NOT NULL DEFAULT 0,
  supplier_paid numeric(18,2) NOT NULL DEFAULT 0,
  paid_fund_id uuid NULL REFERENCES cash_funds(id),
  paid_method text NULL,
  debt_change numeric(18,2) NOT NULL DEFAULT 0,
  returned_by uuid NULL REFERENCES users(id)
);
CREATE INDEX purchase_returns_branch_time_idx ON purchase_returns (branch_id, txn_time DESC);

CREATE TABLE purchase_return_lines (
  id uuid PRIMARY KEY,
  return_id uuid NOT NULL REFERENCES purchase_returns(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  purchase_receipt_line_id uuid NULL REFERENCES purchase_receipt_lines(id),
  return_price numeric(18,4) NOT NULL DEFAULT 0,
  return_value numeric(18,2) NOT NULL DEFAULT 0,
  lot_id uuid NULL REFERENCES product_lots(id),
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  value_change numeric(20,4) NOT NULL DEFAULT 0,
  cost_adjustment numeric(20,4) NOT NULL DEFAULT 0,
  UNIQUE (return_id, line_no)
);

-- =====================================================================
-- 6. sales
-- =====================================================================
CREATE TABLE surcharge_types (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  value numeric(18,2) NULL,
  value_ratio numeric(9,4) NULL,
  auto_apply boolean NOT NULL DEFAULT false,
  refundable boolean NOT NULL DEFAULT false,
  branch_scope uuid[] NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  txid xid8 NOT NULL
);

CREATE TABLE shift_totals (
  shift_id uuid NOT NULL REFERENCES shifts(id),
  kind text NOT NULL CHECK (kind IN ('SALE','RECEIPT','PAYMENT','RETURN')),
  method text NOT NULL,
  amount numeric(18,2) NOT NULL,
  PRIMARY KEY (shift_id, kind, method)
);

CREATE TABLE shift_cash_counts (
  shift_id uuid NOT NULL REFERENCES shifts(id),
  denomination integer NOT NULL,
  count integer NOT NULL CHECK (count >= 0),
  PRIMARY KEY (shift_id, denomination)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('COMPLETED','PROCESSING','FAILED_DELIVERY','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL REFERENCES invoices(id),
  replaced_by_doc_id uuid NULL REFERENCES invoices(id),
  doc_type text NOT NULL DEFAULT 'HD' CHECK (doc_type IN ('HD','HDO')),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  customer_id uuid NULL REFERENCES customers(id),
  sold_by uuid NOT NULL REFERENCES users(id),
  cashier_id uuid NOT NULL REFERENCES users(id),
  price_book_id uuid NULL REFERENCES price_books(id),
  order_id uuid NULL,
  shift_id uuid NULL REFERENCES shifts(id),
  sale_channel_id uuid NULL REFERENCES sale_channels(id),
  device_id uuid NULL REFERENCES devices(id),
  device_seq bigint NULL,
  device_sold_at timestamptz NULL,
  synced_at timestamptz NULL,
  catalog_txid xid8 NULL,
  clock_suspect boolean NOT NULL DEFAULT false,
  tax_mode text NOT NULL DEFAULT 'NONE' CHECK (tax_mode IN ('INCLUSIVE','EXCLUSIVE','NONE')),
  is_tax_inclusive boolean NOT NULL DEFAULT false,
  total_goods numeric(18,2) NOT NULL DEFAULT 0,
  line_discount_total numeric(18,2) NOT NULL DEFAULT 0,
  discount numeric(18,2) NOT NULL DEFAULT 0,
  discount_ratio numeric(9,4) NULL,
  pre_tax_total numeric(18,2) NOT NULL DEFAULT 0,
  vat_total numeric(18,2) NOT NULL DEFAULT 0,
  gross_total numeric(18,2) NOT NULL DEFAULT 0,
  surcharge_total numeric(18,2) NOT NULL DEFAULT 0,
  total numeric(18,2) NOT NULL DEFAULT 0,
  paid numeric(18,2) NOT NULL DEFAULT 0,
  debt numeric(18,2) NOT NULL DEFAULT 0,
  customer_given numeric(18,2) NULL,
  change_amount numeric(18,2) NOT NULL DEFAULT 0,
  cash_rounding numeric(18,2) NOT NULL DEFAULT 0,
  points_earned numeric(18,2) NOT NULL DEFAULT 0,
  points_used numeric(18,2) NOT NULL DEFAULT 0,
  e_invoice_status text NOT NULL DEFAULT 'NONE'
    CHECK (e_invoice_status IN ('NONE','DRAFT','PROCESSING','ISSUED','SENT','ACCEPTED','REJECTED','ERROR')),
  edited_from_code text NULL,
  CHECK (customer_id IS NOT NULL OR debt = 0),
  CHECK (pre_tax_total + vat_total = gross_total)
);
CREATE INDEX invoices_branch_time_idx ON invoices (branch_id, txn_time DESC);
CREATE INDEX invoices_customer_idx ON invoices (customer_id, txn_time);
CREATE INDEX invoices_shift_idx ON invoices (shift_id);
CREATE INDEX invoices_seller_idx ON invoices (sold_by, txn_time);
CREATE UNIQUE INDEX invoices_device_seq_uq ON invoices (device_id, device_seq) WHERE doc_type = 'HDO';

CREATE TABLE invoice_lines (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  base_price numeric(18,4) NOT NULL DEFAULT 0,
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  line_amount numeric(18,2) NOT NULL DEFAULT 0 CHECK (line_amount >= 0),
  line_discount numeric(18,2) NOT NULL DEFAULT 0,
  line_discount_ratio numeric(9,4) NULL,
  allocated_doc_discount numeric(18,2) NOT NULL DEFAULT 0,
  net_amount numeric(18,2) NOT NULL DEFAULT 0,
  vat_rate numeric(9,4) NOT NULL DEFAULT 0,
  pre_tax_amount numeric(18,2) NOT NULL DEFAULT 0,
  vat_amount numeric(18,2) NOT NULL DEFAULT 0,
  gross_amount numeric(18,2) NOT NULL DEFAULT 0,
  net_unit_price numeric(18,6) NOT NULL DEFAULT 0,
  points_earned numeric(18,2) NOT NULL DEFAULT 0,
  promotion_id uuid NULL,
  warranty_months integer NULL,
  lot_id uuid NULL REFERENCES product_lots(id),
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  cost_amount numeric(20,4) NOT NULL DEFAULT 0,
  qty_returned numeric(18,4) NOT NULL DEFAULT 0,
  refunded_gross numeric(18,2) NOT NULL DEFAULT 0,
  refunded_pre_tax numeric(18,2) NOT NULL DEFAULT 0,
  refunded_vat numeric(18,2) NOT NULL DEFAULT 0,
  refunded_points numeric(18,2) NOT NULL DEFAULT 0,
  UNIQUE (invoice_id, line_no),
  CHECK (pre_tax_amount + vat_amount = gross_amount),
  CHECK (qty_returned <= qty)
);

CREATE TABLE invoice_line_components (
  id uuid PRIMARY KEY,
  invoice_line_id uuid NOT NULL REFERENCES invoice_lines(id),
  component_product_id uuid NOT NULL REFERENCES products(id),
  qty_per_combo numeric(18,4) NOT NULL,
  qty_base numeric(18,4) NOT NULL,
  allocated_amount numeric(18,2) NOT NULL,
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  qty_returned numeric(18,4) NOT NULL DEFAULT 0,
  UNIQUE (invoice_line_id, component_product_id)
);

CREATE TABLE invoice_surcharges (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  surcharge_type_id uuid NOT NULL REFERENCES surcharge_types(id),
  amount numeric(18,2) NOT NULL,
  refundable boolean NOT NULL
);

CREATE TABLE invoice_payments (
  id uuid PRIMARY KEY,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  method text NOT NULL CHECK (method IN ('CASH','BANK_TRANSFER','CARD','WALLET','QR','POINTS','VOUCHER','COUPON')),
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  fund_id uuid NULL REFERENCES cash_funds(id),
  bank_ref text NULL,
  cash_voucher_id uuid NULL
);

CREATE TABLE sales_returns (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('PROCESSING','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  invoice_id uuid NULL REFERENCES invoices(id),
  type text NOT NULL CHECK (type IN ('BY_INVOICE','QUICK','EXCHANGE','DELIVERY_RETURN')),
  customer_id uuid NULL REFERENCES customers(id),
  received_by uuid NULL REFERENCES users(id),
  shift_id uuid NULL REFERENCES shifts(id),
  total_return numeric(18,2) NOT NULL DEFAULT 0,
  return_fee numeric(18,2) NOT NULL DEFAULT 0,
  discount numeric(18,2) NOT NULL DEFAULT 0,
  surcharge_refund numeric(18,2) NOT NULL DEFAULT 0,
  refund_amount numeric(18,2) NOT NULL DEFAULT 0,
  debt_change numeric(18,2) NOT NULL DEFAULT 0,
  exchange_invoice_id uuid NULL REFERENCES invoices(id),
  tax_mode text NOT NULL DEFAULT 'NONE' CHECK (tax_mode IN ('INCLUSIVE','EXCLUSIVE','NONE')),
  e_invoice_adjust_status text NOT NULL DEFAULT 'NONE',
  CHECK (customer_id IS NOT NULL OR debt_change = 0)
);
CREATE INDEX sales_returns_branch_time_idx ON sales_returns (branch_id, txn_time DESC);
CREATE INDEX sales_returns_invoice_idx ON sales_returns (invoice_id);

CREATE TABLE sales_return_lines (
  id uuid PRIMARY KEY,
  sales_return_id uuid NOT NULL REFERENCES sales_returns(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  invoice_line_id uuid NULL REFERENCES invoice_lines(id),
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  refund_gross numeric(18,2) NOT NULL DEFAULT 0,
  refund_pre_tax numeric(18,2) NOT NULL DEFAULT 0,
  refund_vat numeric(18,2) NOT NULL DEFAULT 0,
  vat_rate numeric(9,4) NOT NULL DEFAULT 0,
  is_final_for_line boolean NOT NULL DEFAULT false,
  points_deducted numeric(18,2) NOT NULL DEFAULT 0,
  lot_id uuid NULL REFERENCES product_lots(id),
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  UNIQUE (sales_return_id, line_no),
  CHECK (refund_pre_tax + refund_vat = refund_gross)
);

CREATE TABLE sales_return_line_components (
  id uuid PRIMARY KEY,
  sales_return_line_id uuid NOT NULL REFERENCES sales_return_lines(id),
  invoice_line_component_id uuid NOT NULL REFERENCES invoice_line_components(id),
  component_product_id uuid NOT NULL REFERENCES products(id),
  qty_base numeric(18,4) NOT NULL,
  refund_amount numeric(18,2) NOT NULL,
  unit_cost numeric(18,6) NOT NULL DEFAULT 0
);

CREATE TABLE sales_return_surcharges (
  id uuid PRIMARY KEY,
  sales_return_id uuid NOT NULL REFERENCES sales_returns(id),
  surcharge_type_id uuid NOT NULL REFERENCES surcharge_types(id),
  amount numeric(18,2) NOT NULL
);

-- =====================================================================
-- 7. inventory
-- =====================================================================
CREATE TABLE stocktakes (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  balanced_at timestamptz NULL,
  counted_by uuid NULL REFERENCES users(id),
  count_all boolean NOT NULL DEFAULT false,
  merged_from uuid[] NULL,
  total_actual numeric(18,4) NOT NULL DEFAULT 0,
  total_increase numeric(18,4) NOT NULL DEFAULT 0,
  total_decrease numeric(18,4) NOT NULL DEFAULT 0,
  total_diff_value numeric(20,4) NOT NULL DEFAULT 0
);
CREATE INDEX stocktakes_branch_time_idx ON stocktakes (branch_id, txn_time DESC);

CREATE TABLE stocktake_lines (
  id uuid PRIMARY KEY,
  stocktake_id uuid NOT NULL REFERENCES stocktakes(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  lot_id uuid NULL REFERENCES product_lots(id),
  snapshot_system_qty numeric(18,4) NOT NULL DEFAULT 0,
  counted_at timestamptz NULL,
  counted_by uuid NULL REFERENCES users(id),
  actual_qty numeric(18,4) NULL,
  diff_qty numeric(18,4) NOT NULL DEFAULT 0,
  current_qty_at_balance numeric(18,4) NULL,
  has_interleaved_docs boolean NOT NULL DEFAULT false,
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  diff_value numeric(20,4) NOT NULL DEFAULT 0,
  UNIQUE (stocktake_id, line_no),
  UNIQUE NULLS NOT DISTINCT (stocktake_id, product_id, lot_id)
);

CREATE TABLE disposal_reasons (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE,
  system_code text NULL UNIQUE
);

CREATE TABLE disposals (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  reason_id uuid NOT NULL REFERENCES disposal_reasons(id),
  disposed_by uuid NULL REFERENCES users(id),
  total_value numeric(20,4) NOT NULL DEFAULT 0
);
CREATE INDEX disposals_branch_time_idx ON disposals (branch_id, txn_time DESC);

CREATE TABLE disposal_lines (
  id uuid PRIMARY KEY,
  disposal_id uuid NOT NULL REFERENCES disposals(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  lot_id uuid NULL REFERENCES product_lots(id),
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  value numeric(20,4) NOT NULL DEFAULT 0,
  UNIQUE (disposal_id, line_no)
);

CREATE TABLE internal_issue_types (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL REFERENCES users(id),
  updated_by uuid NULL REFERENCES users(id),
  name text NOT NULL UNIQUE
);

CREATE TABLE internal_issues (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','COMPLETED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  issue_type_id uuid NOT NULL REFERENCES internal_issue_types(id),
  issued_by uuid NULL REFERENCES users(id),
  receiver_user_id uuid NULL REFERENCES users(id),
  total_value numeric(20,4) NOT NULL DEFAULT 0
);
CREATE INDEX internal_issues_branch_time_idx ON internal_issues (branch_id, txn_time DESC);

CREATE TABLE internal_issue_lines (
  id uuid PRIMARY KEY,
  internal_issue_id uuid NOT NULL REFERENCES internal_issues(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  lot_id uuid NULL REFERENCES product_lots(id),
  unit_cost numeric(18,6) NOT NULL DEFAULT 0,
  value numeric(20,4) NOT NULL DEFAULT 0,
  UNIQUE (internal_issue_id, line_no)
);

CREATE TABLE transfers (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL CHECK (status IN ('DRAFT','IN_TRANSIT','RECEIVED','CANCELLED')),
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL UNIQUE,
  version integer NOT NULL DEFAULT 1,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  from_warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  to_branch_id uuid NOT NULL REFERENCES branches(id),
  to_warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  sent_at timestamptz NULL,
  received_at timestamptz NULL,
  sent_by uuid NULL REFERENCES users(id),
  received_by uuid NULL REFERENCES users(id),
  note_receive text NULL,
  has_discrepancy boolean NOT NULL DEFAULT false,
  price_locked_mismatch boolean NOT NULL DEFAULT false,
  price_mismatch_amount numeric(20,4) NULL,
  total_qty numeric(18,4) NOT NULL DEFAULT 0,
  total_value numeric(20,4) NOT NULL DEFAULT 0,
  CHECK (from_warehouse_id <> to_warehouse_id),
  CHECK (received_at IS NULL OR received_at >= sent_at)
);
CREATE INDEX transfers_branch_time_idx ON transfers (branch_id, txn_time DESC);
CREATE INDEX transfers_to_branch_idx ON transfers (to_branch_id, status);

CREATE TABLE transfer_lines (
  id uuid PRIMARY KEY,
  transfer_id uuid NOT NULL REFERENCES transfers(id),
  line_no integer NOT NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  base_product_id uuid NOT NULL REFERENCES products(id),
  conversion_value numeric(18,4) NOT NULL CHECK (conversion_value > 0),
  qty numeric(18,4) NOT NULL CHECK (qty > 0),
  base_qty numeric(18,4) NOT NULL,
  note text NULL,
  lot_id uuid NULL REFERENCES product_lots(id),
  transfer_price numeric(18,6) NOT NULL DEFAULT 0,
  value numeric(20,4) NOT NULL DEFAULT 0,
  UNIQUE (transfer_id, line_no)
);

CREATE TABLE transfer_discrepancies (
  id uuid PRIMARY KEY,
  transfer_id uuid NOT NULL REFERENCES transfers(id),
  reported_by uuid NOT NULL REFERENCES users(id),
  reported_at timestamptz NOT NULL,
  note text NOT NULL CHECK (length(note) > 0),
  images text[] NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  resolved_by uuid NULL REFERENCES users(id),
  resolved_at timestamptz NULL,
  resolution_note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL
);
CREATE UNIQUE INDEX transfer_discrepancies_open_uq ON transfer_discrepancies (transfer_id) WHERE status = 'OPEN';

CREATE TABLE negative_stock_alerts (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  invoice_id uuid NOT NULL REFERENCES invoices(id),
  invoice_line_id uuid NOT NULL UNIQUE REFERENCES invoice_lines(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  product_id uuid NOT NULL REFERENCES products(id),
  qty_sold numeric(18,4) NOT NULL,
  onhand_before numeric(18,4) NOT NULL,
  onhand_after numeric(18,4) NOT NULL,
  sold_at timestamptz NOT NULL,
  synced_at timestamptz NOT NULL,
  cashier_id uuid NOT NULL REFERENCES users(id),
  device_id uuid NULL REFERENCES devices(id),
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','RECOVERED','RESOLVED')),
  resolved_by uuid NULL REFERENCES users(id),
  resolved_at timestamptz NULL,
  resolution_note text NULL,
  related_doc_type text NULL,
  related_doc_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX negative_stock_alerts_branch_idx ON negative_stock_alerts (branch_id, status);
CREATE INDEX negative_stock_alerts_open_idx ON negative_stock_alerts (warehouse_id, product_id) WHERE status = 'NEW';

-- =====================================================================
-- 8. sync
-- =====================================================================
CREATE TABLE sync_sessions (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES devices(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  lower_txid xid8 NOT NULL,
  upper_txid xid8 NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz NULL
);

CREATE TABLE device_sync_cursors (
  device_id uuid NOT NULL REFERENCES devices(id),
  entity text NOT NULL,
  last_txid xid8 NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (device_id, entity)
);

CREATE TABLE offline_invoice_issues (
  id uuid PRIMARY KEY,
  device_id uuid NOT NULL REFERENCES devices(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  client_uuid uuid NOT NULL,
  invoice_id uuid NULL REFERENCES invoices(id),
  kind text NOT NULL CHECK (kind IN ('ERROR','REVIEW','CLOCK_SUSPECT','CUSTOMER_MERGED')),
  reasons text[] NOT NULL,
  payload jsonb NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  resolved_by uuid NULL REFERENCES users(id),
  resolved_at timestamptz NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX offline_invoice_issues_idx ON offline_invoice_issues (branch_id, kind, status);

-- =====================================================================
-- 9. posting-engine (sổ, số dư, tổng hợp, hàng đợi)
-- =====================================================================
CREATE TABLE stock_movements (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  product_id uuid NOT NULL REFERENCES products(id),
  lot_id uuid NULL REFERENCES product_lots(id),
  serial_id uuid NULL REFERENCES product_serials(id),
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  doc_line_id uuid NULL,
  doc_code text NOT NULL,
  doc_version integer NOT NULL DEFAULT 1,
  txn_time timestamptz NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  step_kind text NOT NULL CHECK (step_kind IN ('OUT','IN_PRICED','IN_AT_CURRENT','SUPPLIER_RETURN','SAME_BRANCH_MOVE')),
  qty_change numeric(18,4) NOT NULL CHECK (qty_change <> 0),
  step_value numeric(20,4) NULL,
  unit_cost numeric(18,6) NOT NULL,
  value_change numeric(20,4) NOT NULL,
  cost_adjustment numeric(20,4) NOT NULL DEFAULT 0,
  onhand_after numeric(18,4) NOT NULL,
  branch_qty_after numeric(18,4) NOT NULL,
  branch_value_after numeric(20,4) NOT NULL,
  cost_after numeric(18,6) NOT NULL,
  reverses_movement_id uuid NULL REFERENCES stock_movements(id),
  source_movement_id uuid NULL REFERENCES stock_movements(id),
  partner_type text NULL,
  partner_id uuid NULL
);
CREATE UNIQUE INDEX stock_movements_reverses_uq ON stock_movements (reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;
CREATE INDEX stock_movements_card_idx ON stock_movements (product_id, warehouse_id, txn_time, seq);
CREATE INDEX stock_movements_branch_prod_idx ON stock_movements (product_id, branch_id, txn_time, seq);
CREATE INDEX stock_movements_doc_idx ON stock_movements (doc_type, doc_id);
CREATE INDEX stock_movements_branch_time_idx ON stock_movements (branch_id, txn_time);

CREATE TABLE stock_balances (
  product_id uuid NOT NULL REFERENCES products(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  on_hand numeric(18,4) NOT NULL DEFAULT 0,
  reserved numeric(18,4) NOT NULL DEFAULT 0,
  on_order numeric(18,4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  txid xid8 NOT NULL,
  PRIMARY KEY (product_id, warehouse_id)
);
CREATE INDEX stock_balances_lock_idx ON stock_balances (branch_id, warehouse_id, product_id);
CREATE INDEX stock_balances_sync_idx ON stock_balances (branch_id, txid);

CREATE TABLE branch_costs (
  product_id uuid NOT NULL REFERENCES products(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  on_hand_total numeric(18,4) NOT NULL DEFAULT 0,
  stock_value numeric(20,4) NOT NULL DEFAULT 0,
  avg_cost numeric(18,6) NOT NULL DEFAULT 0,
  last_purchase_price numeric(18,4) NULL,
  is_recalculating boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id, product_id),
  CHECK (on_hand_total <> 0 OR stock_value = 0)
);

CREATE TABLE lot_balances (
  product_id uuid NOT NULL REFERENCES products(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  lot_id uuid NULL REFERENCES product_lots(id),
  on_hand numeric(18,4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (product_id, warehouse_id, lot_id)
);

CREATE TABLE partner_ledger (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  partner_type text NOT NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER','DELIVERY')),
  partner_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  doc_code text NOT NULL,
  txn_time timestamptz NOT NULL,
  amount_change numeric(18,2) NOT NULL CHECK (amount_change <> 0),
  balance_after numeric(18,2) NOT NULL,
  reverses_entry_id uuid NULL UNIQUE REFERENCES partner_ledger(id),
  posted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_ledger_partner_idx ON partner_ledger (partner_type, partner_id, txn_time, seq);
CREATE INDEX partner_ledger_doc_idx ON partner_ledger (doc_type, doc_id);

CREATE TABLE debt_allocations (
  id uuid PRIMARY KEY,
  partner_type text NOT NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER','DELIVERY')),
  partner_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  credit_doc_type text NOT NULL,
  credit_doc_id uuid NOT NULL,
  debit_doc_type text NOT NULL,
  debit_doc_id uuid NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz NULL,
  reversed_by_doc_type text NULL,
  reversed_by_doc_id uuid NULL
);
CREATE INDEX debt_allocations_debit_idx ON debt_allocations (debit_doc_type, debit_doc_id) WHERE reversed_at IS NULL;
CREATE INDEX debt_allocations_credit_idx ON debt_allocations (credit_doc_type, credit_doc_id) WHERE reversed_at IS NULL;
CREATE INDEX debt_allocations_partner_idx ON debt_allocations (partner_type, partner_id);

CREATE TABLE open_debt_items (
  partner_type text NOT NULL CHECK (partner_type IN ('CUSTOMER','SUPPLIER','DELIVERY')),
  partner_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  doc_code text NOT NULL,
  doc_time timestamptz NOT NULL,
  side text NOT NULL CHECK (side IN ('DEBIT','CREDIT')),
  original_amount numeric(18,2) NOT NULL CHECK (original_amount > 0),
  remaining numeric(18,2) NOT NULL CHECK (remaining >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (doc_type, doc_id, side)
);
CREATE INDEX open_debt_items_open_idx ON open_debt_items (partner_type, partner_id, side, doc_time) WHERE remaining > 0;

CREATE TABLE customer_stats (
  customer_id uuid PRIMARY KEY REFERENCES customers(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  debt numeric(18,2) NOT NULL DEFAULT 0,
  unallocated_credit numeric(18,2) NOT NULL DEFAULT 0,
  total_invoiced numeric(18,2) NOT NULL DEFAULT 0,
  total_net numeric(18,2) NOT NULL DEFAULT 0,
  invoice_count integer NOT NULL DEFAULT 0,
  points numeric(18,2) NOT NULL DEFAULT 0,
  total_points numeric(18,2) NOT NULL DEFAULT 0,
  last_purchase_at timestamptz NULL,
  oldest_open_debt_at timestamptz NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  txid xid8 NOT NULL
);
CREATE INDEX customer_stats_sync_idx ON customer_stats (branch_id, txid);

CREATE TABLE supplier_stats (
  supplier_id uuid PRIMARY KEY REFERENCES suppliers(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  debt numeric(18,2) NOT NULL DEFAULT 0,
  unallocated_credit numeric(18,2) NOT NULL DEFAULT 0,
  total_purchased numeric(18,2) NOT NULL DEFAULT 0,
  total_returned numeric(18,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cash_vouchers (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  code text NOT NULL UNIQUE,
  direction text NOT NULL CHECK (direction IN ('IN','OUT')),
  fund_id uuid NOT NULL REFERENCES cash_funds(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  voucher_type_id uuid NOT NULL REFERENCES cash_voucher_types(id),
  method text NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  txn_time timestamptz NOT NULL,
  business_date date NOT NULL,
  partner_type text NULL,
  partner_id uuid NULL,
  payer_payee_name text NULL,
  business_result boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','CANCELLED')),
  source_doc_type text NOT NULL,
  source_doc_id uuid NOT NULL,
  source_doc_code text NOT NULL,
  linked_voucher_id uuid NULL REFERENCES cash_vouchers(id),
  reverses_voucher_id uuid NULL REFERENCES cash_vouchers(id),
  shift_id uuid NULL REFERENCES shifts(id),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  note text NULL
);
CREATE UNIQUE INDEX cash_vouchers_reverses_uq ON cash_vouchers (reverses_voucher_id) WHERE reverses_voucher_id IS NOT NULL;
CREATE INDEX cash_vouchers_fund_idx ON cash_vouchers (fund_id, branch_id, txn_time);
CREATE INDEX cash_vouchers_source_idx ON cash_vouchers (source_doc_type, source_doc_id);
CREATE INDEX cash_vouchers_shift_idx ON cash_vouchers (shift_id);

CREATE TABLE fund_daily (
  fund_id uuid NOT NULL REFERENCES cash_funds(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  business_date date NOT NULL,
  total_in numeric(18,2) NOT NULL DEFAULT 0,
  total_out numeric(18,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (fund_id, branch_id, business_date)
);

CREATE TABLE point_ledger (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  doc_line_id uuid NULL,
  txn_time timestamptz NOT NULL,
  points_change numeric(18,2) NOT NULL,
  balance_after numeric(18,2) NOT NULL,
  reason text NOT NULL,
  reverses_entry_id uuid NULL UNIQUE REFERENCES point_ledger(id)
);

CREATE TABLE daily_product_stats (
  business_date date NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  product_id uuid NOT NULL REFERENCES products(id),
  qty_sold numeric(18,4) NOT NULL DEFAULT 0,
  goods_amount numeric(18,2) NOT NULL DEFAULT 0,
  discount_amount numeric(18,2) NOT NULL DEFAULT 0,
  revenue_pre_tax numeric(18,2) NOT NULL DEFAULT 0,
  vat_amount numeric(18,2) NOT NULL DEFAULT 0,
  gross_amount numeric(18,2) NOT NULL DEFAULT 0,
  cogs numeric(20,4) NOT NULL DEFAULT 0,
  qty_returned numeric(18,4) NOT NULL DEFAULT 0,
  return_pre_tax numeric(18,2) NOT NULL DEFAULT 0,
  return_vat numeric(18,2) NOT NULL DEFAULT 0,
  return_cogs numeric(20,4) NOT NULL DEFAULT 0,
  cost_adjustment numeric(20,4) NOT NULL DEFAULT 0,
  qty_in numeric(18,4) NOT NULL DEFAULT 0,
  value_in numeric(20,4) NOT NULL DEFAULT 0,
  qty_out numeric(18,4) NOT NULL DEFAULT 0,
  value_out numeric(20,4) NOT NULL DEFAULT 0,
  disposal_value numeric(20,4) NOT NULL DEFAULT 0,
  internal_issue_value numeric(20,4) NOT NULL DEFAULT 0,
  stocktake_gain_value numeric(20,4) NOT NULL DEFAULT 0,
  stocktake_loss_value numeric(20,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (business_date, branch_id, product_id)
);

CREATE TABLE daily_branch_metrics (
  business_date date NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  metric text NOT NULL,
  method text NOT NULL DEFAULT '',
  amount numeric(20,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (business_date, branch_id, metric, method)
);

CREATE TABLE outbox_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type text NOT NULL,
  payload jsonb NOT NULL,
  dedupe_key text NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  last_error text NULL,
  sent_at timestamptz NULL
);
CREATE INDEX outbox_events_pending_idx ON outbox_events (available_at) WHERE sent_at IS NULL;

CREATE TABLE processed_client_events (
  client_uuid uuid PRIMARY KEY,
  device_id uuid NULL REFERENCES devices(id),
  device_seq bigint NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  command text NOT NULL CHECK (command IN ('POST','CANCEL','REPLACE')),
  doc_type text NOT NULL,
  doc_id uuid NULL,
  status text NOT NULL CHECK (status IN ('IN_PROGRESS','DONE','FAILED')),
  response jsonb NULL,
  request_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL
);

CREATE TABLE cost_recalc_queue (
  id uuid PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  from_time timestamptz NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz NULL,
  claimed_by text NULL
);
CREATE UNIQUE INDEX cost_recalc_queue_pending_uq ON cost_recalc_queue (product_id, branch_id) WHERE claimed_at IS NULL;

CREATE TABLE sync_tombstones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity text NOT NULL,
  entity_key jsonb NOT NULL,
  branch_id uuid NULL,
  txid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sync_tombstones_txid_idx ON sync_tombstones (txid, id);
