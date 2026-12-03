-- Vòng 6 (CR-026, KV-033): số hóa đơn đầu vào của NCC trên phiếu nhập. Thêm cột cho phép NULL → tương thích ngược.
ALTER TABLE purchase_receipts ADD COLUMN supplier_invoice_no text NULL;
CREATE INDEX purchase_receipts_supplier_invoice_idx ON purchase_receipts (supplier_invoice_no) WHERE supplier_invoice_no IS NOT NULL;
