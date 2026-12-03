-- NV1 — Nhân viên (CR-038, học theo nghiệp vụ KiotViet): hồ sơ nhân viên, ca làm việc, lịch làm việc, chấm công,
-- bảng hoa hồng, bảng lương + phiếu lương. Thanh toán lương = phiếu chi sổ quỹ (cash_docs.related_doc_type = 'PAYSLIP').
-- Chỉ THÊM bảng → tương thích ngược khi 2 bản API thay phiên (S21). Số 0020 (0019 dành cho Thuế & Kế toán).

CREATE TABLE commission_tables (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  -- NULL = áp dụng mọi chi nhánh.
  branch_ids uuid[] NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE commission_table_items (
  id uuid PRIMARY KEY,
  table_id uuid NOT NULL REFERENCES commission_tables(id) ON DELETE CASCADE,
  product_id uuid NULL REFERENCES products(id),
  category_id uuid NULL REFERENCES categories(id),
  -- PERCENT: commission_ratio = % doanh thu dòng; AMOUNT: amount = VNĐ / 1 đơn vị bán.
  kind text NOT NULL CHECK (kind IN ('PERCENT','AMOUNT')),
  commission_ratio numeric(9,4) NULL CHECK (commission_ratio BETWEEN 0 AND 100),
  amount numeric(18,2) NULL CHECK (amount >= 0 AND amount = trunc(amount)),
  CHECK ((product_id IS NULL) <> (category_id IS NULL)),
  CHECK ((kind = 'PERCENT') = (commission_ratio IS NOT NULL) AND (kind = 'AMOUNT') = (amount IS NOT NULL))
);
CREATE UNIQUE INDEX commission_items_product_uq ON commission_table_items (table_id, product_id) WHERE product_id IS NOT NULL;
CREATE UNIQUE INDEX commission_items_category_uq ON commission_table_items (table_id, category_id) WHERE category_id IS NOT NULL;

CREATE TABLE employees (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  attendance_code text NULL,
  name text NOT NULL,
  phone text NULL,
  id_number text NULL,
  birth_date date NULL,
  gender text NULL CHECK (gender IN ('MALE','FEMALE')),
  email text NULL,
  address text NULL,
  department text NULL,
  job_title text NULL,
  start_date date NULL,
  -- Tài khoản đăng nhập liên kết (để tính doanh thu / hoa hồng theo người bán trên hóa đơn).
  user_id uuid NULL UNIQUE REFERENCES users(id),
  -- Chi nhánh trả lương: bảng lương của chi nhánh nào gồm nhân viên này.
  pay_branch_id uuid NOT NULL REFERENCES branches(id),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  note text NULL,
  -- Thiết lập lương.
  salary_basis text NULL CHECK (salary_basis IN ('SHIFT','HOUR','STANDARD_DAY','FIXED')),
  base_rate numeric(18,2) NOT NULL DEFAULT 0 CHECK (base_rate >= 0 AND base_rate = trunc(base_rate)),
  standard_days integer NOT NULL DEFAULT 26 CHECK (standard_days BETWEEN 1 AND 31),
  overtime_per_hour numeric(18,2) NOT NULL DEFAULT 0 CHECK (overtime_per_hour >= 0),
  bonus_tiers jsonb NOT NULL DEFAULT '[]',
  allowances jsonb NOT NULL DEFAULT '[]',
  deductions jsonb NOT NULL DEFAULT '[]',
  commission_table_id uuid NULL REFERENCES commission_tables(id),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL
);
CREATE UNIQUE INDEX employees_attendance_code_uq ON employees (attendance_code)
  WHERE attendance_code IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX employees_pay_branch_idx ON employees (pay_branch_id);

-- Chi nhánh làm việc (nhiều chi nhánh; luôn gồm chi nhánh trả lương).
CREATE TABLE employee_branches (
  employee_id uuid NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  PRIMARY KEY (employee_id, branch_id)
);
CREATE INDEX employee_branches_branch_idx ON employee_branches (branch_id);

-- Ca làm việc theo chi nhánh (khác "ca bán hàng / bàn giao ca" của máy bán).
CREATE TABLE work_shifts (
  id uuid PRIMARY KEY,
  branch_id uuid NOT NULL REFERENCES branches(id),
  name text NOT NULL,
  start_time text NOT NULL CHECK (start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX work_shifts_branch_idx ON work_shifts (branch_id);

-- Lịch làm việc: nhân viên × ca × ngày.
CREATE TABLE work_schedules (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id),
  shift_id uuid NOT NULL REFERENCES work_shifts(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  work_date date NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, shift_id, work_date)
);
CREATE INDEX work_schedules_branch_date_idx ON work_schedules (branch_id, work_date);

-- Bảng chấm công: nhân viên × ca × ngày. Phút là số nguyên (đếm thời gian, không phải tiền).
CREATE TABLE attendances (
  id uuid PRIMARY KEY,
  employee_id uuid NOT NULL REFERENCES employees(id),
  shift_id uuid NOT NULL REFERENCES work_shifts(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('WORKED','LEAVE_PAID','LEAVE_UNPAID')),
  check_in text NULL CHECK (check_in ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  check_out text NULL CHECK (check_out ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  worked_minutes integer NOT NULL DEFAULT 0 CHECK (worked_minutes >= 0),
  late_minutes integer NOT NULL DEFAULT 0 CHECK (late_minutes >= 0),
  early_minutes integer NOT NULL DEFAULT 0 CHECK (early_minutes >= 0),
  overtime_minutes integer NOT NULL DEFAULT 0 CHECK (overtime_minutes >= 0),
  note text NULL,
  updated_by uuid NOT NULL REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, shift_id, work_date)
);
CREATE INDEX attendances_branch_date_idx ON attendances (branch_id, work_date);
CREATE INDEX attendances_employee_date_idx ON attendances (employee_id, work_date);

-- Bảng lương của 1 chi nhánh cho 1 kỳ làm việc. DRAFT = tạm tính (tải lại được), LOCKED = đã chốt (trả lương), CANCELLED.
CREATE TABLE paysheets (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','LOCKED','CANCELLED')),
  total numeric(18,2) NOT NULL DEFAULT 0,
  note text NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  calculated_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz NULL,
  locked_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES users(id),
  CHECK (period_end >= period_start),
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL))
);
CREATE INDEX paysheets_branch_idx ON paysheets (branch_id, period_start DESC);

CREATE TABLE payslips (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  paysheet_id uuid NOT NULL REFERENCES paysheets(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  work_shifts integer NOT NULL DEFAULT 0,
  work_days integer NOT NULL DEFAULT 0,
  work_minutes integer NOT NULL DEFAULT 0,
  late_count integer NOT NULL DEFAULT 0,
  early_count integer NOT NULL DEFAULT 0,
  overtime_minutes integer NOT NULL DEFAULT 0,
  revenue numeric(18,2) NOT NULL DEFAULT 0,
  base_salary numeric(18,2) NOT NULL DEFAULT 0,
  overtime_pay numeric(18,2) NOT NULL DEFAULT 0,
  bonus numeric(18,2) NOT NULL DEFAULT 0,
  commission numeric(18,2) NOT NULL DEFAULT 0,
  allowance numeric(18,2) NOT NULL DEFAULT 0,
  deduction numeric(18,2) NOT NULL DEFAULT 0,
  extra_bonus numeric(18,2) NOT NULL DEFAULT 0 CHECK (extra_bonus >= 0),
  extra_deduction numeric(18,2) NOT NULL DEFAULT 0 CHECK (extra_deduction >= 0),
  total numeric(18,2) NOT NULL DEFAULT 0,
  -- Thiết lập lương chụp lúc tính (xem lại vì sao ra số này).
  setup jsonb NOT NULL DEFAULT '{}',
  note text NULL,
  UNIQUE (paysheet_id, employee_id),
  CHECK (total = base_salary + overtime_pay + bonus + commission + allowance + extra_bonus - deduction - extra_deduction)
);
CREATE INDEX payslips_employee_idx ON payslips (employee_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON commission_tables, commission_table_items, employees, employee_branches,
  work_shifts, work_schedules, attendances, paysheets, payslips TO app_rw;

-- Quyền mới cho vai trò mẫu: Quản trị + Quản lý chi nhánh đủ quyền.
INSERT INTO role_permissions(role_id, permission_key)
SELECT r.id, k FROM roles r
CROSS JOIN unnest(ARRAY['hr.employee.view','hr.employee.manage','hr.timekeeping.view','hr.timekeeping.manage',
  'hr.paysheet.view','hr.paysheet.manage','hr.paysheet.pay','hr.commission.view','hr.commission.manage']) AS k
WHERE r.is_system AND r.name IN ('Quản trị', 'Quản lý chi nhánh')
ON CONFLICT DO NOTHING;
