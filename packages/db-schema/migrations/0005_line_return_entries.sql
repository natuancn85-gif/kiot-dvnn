-- S13 (CR-009): sổ "đã trả" theo dòng chứng từ gốc (trả hàng → dòng hóa đơn / thành phần combo; trả hàng nhập → dòng phiếu nhập).
-- Cột ⚙ qty_returned / refunded_* trên dòng gốc = Σ sổ này (bất biến 11) — bộ ghi sổ ghi, hủy phiếu trả ghi đảo.
CREATE TABLE line_return_entries (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  target_table text NOT NULL CHECK (target_table IN ('invoice_lines','invoice_line_components','purchase_receipt_lines')),
  target_line_id uuid NOT NULL,
  qty numeric(18,4) NOT NULL,
  gross numeric(18,2) NOT NULL DEFAULT 0,
  pre_tax numeric(18,2) NOT NULL DEFAULT 0,
  vat numeric(18,2) NOT NULL DEFAULT 0,
  points numeric(18,2) NOT NULL DEFAULT 0,
  txn_time timestamptz NOT NULL,
  reverses_entry_id uuid NULL UNIQUE REFERENCES line_return_entries(id)
);
CREATE INDEX line_return_entries_target_idx ON line_return_entries (target_table, target_line_id);
CREATE INDEX line_return_entries_doc_idx ON line_return_entries (doc_type, doc_id);

GRANT SELECT, INSERT ON line_return_entries TO app_rw;
