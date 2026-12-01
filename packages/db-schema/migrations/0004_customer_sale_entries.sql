-- S11 (CR-008): sổ chỉ số mua hàng của khách (tổng bán, tổng bán trừ trả, số lần mua) — bộ ghi sổ ghi, hủy ghi đảo;
-- customer_stats.total_invoiced / total_net / invoice_count / last_purchase_at là bộ đệm của sổ này (bất biến 4b).
CREATE TABLE customer_sale_entries (
  id uuid PRIMARY KEY,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  doc_type text NOT NULL,
  doc_id uuid NOT NULL,
  txn_time timestamptz NOT NULL,
  invoiced numeric(18,2) NOT NULL,
  net numeric(18,2) NOT NULL,
  invoice_count integer NOT NULL,
  reverses_entry_id uuid NULL UNIQUE REFERENCES customer_sale_entries(id)
);
CREATE INDEX customer_sale_entries_customer_idx ON customer_sale_entries (customer_id, txn_time);
CREATE INDEX customer_sale_entries_doc_idx ON customer_sale_entries (doc_type, doc_id);

GRANT SELECT, INSERT ON customer_sale_entries TO app_rw;
