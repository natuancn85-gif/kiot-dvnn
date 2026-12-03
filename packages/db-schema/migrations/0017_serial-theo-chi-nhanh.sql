-- H14 (CR-035, KV-069): Serial / IMEI bật theo chi nhánh.
-- 1. Thiết lập serial_tracking_enabled chuyển từ SYSTEM sang BRANCH: giá trị SYSTEM cũ (nếu có) chép cho mọi chi nhánh.
INSERT INTO settings(id, scope, branch_id, key, value, txid)
SELECT gen_random_uuid(), 'BRANCH', b.id, s.key, s.value, pg_current_xact_id()
FROM settings s CROSS JOIN branches b
WHERE s.scope = 'SYSTEM' AND s.key = 'serial_tracking_enabled'
ON CONFLICT DO NOTHING;
DELETE FROM settings WHERE scope = 'SYSTEM' AND key = 'serial_tracking_enabled';

-- 2. Serial của từng dòng chứng từ + bước chuyển trạng thái (để hủy / sửa đảo lại đúng). Chỉ posting-engine ghi (applyDocSerials).
--    from_status NULL = serial mới tạo bởi chứng từ này (hủy → xóa serial nếu vẫn đúng trạng thái).
CREATE TABLE doc_line_serials (
  id uuid PRIMARY KEY,
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  doc_version integer NOT NULL DEFAULT 1,
  line_id uuid NULL,
  product_id uuid NOT NULL REFERENCES products(id),
  serial text NOT NULL,
  from_status text NULL,
  from_warehouse_id uuid NULL REFERENCES warehouses(id),
  to_status text NOT NULL,
  to_warehouse_id uuid NULL REFERENCES warehouses(id),
  reversed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX doc_line_serials_doc_idx ON doc_line_serials (doc_type, doc_id);
CREATE INDEX doc_line_serials_serial_idx ON doc_line_serials (product_id, serial);

-- 3. Serial nhập trên phiếu nhập (giữ cả ở phiếu tạm; phiếu đã nhập đọc doc_line_serials).
ALTER TABLE purchase_receipt_lines ADD COLUMN serials text[] NULL;
ALTER TABLE transfer_lines ADD COLUMN serials text[] NULL;
