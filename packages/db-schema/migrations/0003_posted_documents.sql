-- S04 (CR-001, thêm vào): sổ đăng ký chứng từ đã ghi sổ + chỉ số tổng hợp ngày theo chứng từ.
-- Bộ ghi sổ cần 2 bảng này để hủy / sửa chứng từ một cách chung cho mọi loại (hợp đồng mục 4.2:
-- "bộ ghi sổ tự dựng bút toán đảo từ các dòng sổ đã lưu") và để kiểm bất biến 7 (tổng hợp ngày = cộng chi tiết).

CREATE TABLE posted_documents (
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  code text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  branch_id uuid NOT NULL REFERENCES branches(id),
  txn_time timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('POSTED','CANCELLED')),
  source text NOT NULL CHECK (source IN ('web','pos','offline','api','import')),
  client_uuid uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  posted_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES users(id),
  cancel_reason text NULL,
  replaces_doc_id uuid NULL,
  replaced_by_doc_id uuid NULL,
  PRIMARY KEY (doc_type, doc_id),
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL))
);
CREATE UNIQUE INDEX posted_documents_code_uq ON posted_documents (doc_type, code);
CREATE INDEX posted_documents_branch_time_idx ON posted_documents (branch_id, txn_time);

CREATE TABLE posted_doc_metrics (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES branches(id),
  business_date date NOT NULL,
  target text NOT NULL CHECK (target IN ('BRANCH','PRODUCT')),
  metric text NOT NULL,
  method text NOT NULL DEFAULT '',
  product_id uuid NULL REFERENCES products(id),
  amount numeric(20,4) NOT NULL,
  reverses_id bigint NULL UNIQUE REFERENCES posted_doc_metrics(id),
  CHECK ((target = 'PRODUCT') = (product_id IS NOT NULL))
);
CREATE INDEX posted_doc_metrics_doc_idx ON posted_doc_metrics (doc_type, doc_id);
CREATE INDEX posted_doc_metrics_day_idx ON posted_doc_metrics (business_date, branch_id);

GRANT SELECT, INSERT, UPDATE ON posted_documents TO app_rw;
GRANT SELECT, INSERT ON posted_doc_metrics TO app_rw;
