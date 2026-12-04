-- CR-041 — Sổ quỹ: tài khoản ngân hàng của công ty + phân quyền từng tài khoản; chuyển tiền giữa chi nhánh (gửi / nhận
-- như chuyển hàng). Chỉ THÊM cột có mặc định / bảng mới → tương thích ngược khi 2 bản API thay phiên (S21).
-- Số 0021 (0022 dành cho luồng phân quyền theo chi nhánh).

-- Phạm vi áp dụng tài khoản (như KiotViet "Toàn hệ thống" / "Chi nhánh"): bật → mọi chi nhánh, kể cả chi nhánh tạo sau
-- (cash_fund_branches vẫn được điền đủ để máy bán đồng bộ như cũ).
ALTER TABLE cash_funds ADD COLUMN all_branches boolean NOT NULL DEFAULT false;
-- Phân quyền tài khoản: bật → chỉ người trong cash_fund_users (và chủ cửa hàng) thấy / lập phiếu / lọc sổ quỹ tài khoản này.
ALTER TABLE cash_funds ADD COLUMN restrict_users boolean NOT NULL DEFAULT false;
ALTER TABLE cash_funds ADD COLUMN note text NULL;

CREATE TABLE cash_fund_users (
  fund_id uuid NOT NULL REFERENCES cash_funds(id),
  user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fund_id, user_id)
);
CREATE INDEX cash_fund_users_user_idx ON cash_fund_users (user_id);

-- Chuyển tiền giữa chi nhánh: gửi = phiếu chi ở chi nhánh gửi (send_doc_id); nhận = phiếu thu vào tiền mặt chi nhánh nhận
-- (receive_doc_id sinh sẵn lúc gửi → nhận lại nhiều lần vẫn chỉ 1 phiếu). Trong lúc "Đang chuyển" tiền không nằm ở quỹ nào.
CREATE TABLE fund_branch_transfers (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  from_branch_id uuid NOT NULL REFERENCES branches(id),
  to_branch_id uuid NOT NULL REFERENCES branches(id),
  from_fund_id uuid NOT NULL REFERENCES cash_funds(id),
  to_fund_id uuid NULL REFERENCES cash_funds(id),
  amount numeric(18,2) NOT NULL CHECK (amount > 0 AND amount = trunc(amount)),
  status text NOT NULL CHECK (status IN ('SENT','RECEIVED','CANCELLED')),
  note text NULL,
  send_doc_id uuid NOT NULL REFERENCES cash_docs(id),
  receive_doc_id uuid NOT NULL,
  sent_by uuid NOT NULL REFERENCES users(id),
  sent_at timestamptz NOT NULL,
  received_by uuid NULL REFERENCES users(id),
  received_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES users(id),
  cancelled_at timestamptz NULL,
  cancel_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_branch_id <> to_branch_id)
);
CREATE INDEX fund_branch_transfers_from_idx ON fund_branch_transfers (from_branch_id, sent_at DESC);
CREATE INDEX fund_branch_transfers_to_idx ON fund_branch_transfers (to_branch_id, status, sent_at DESC);
