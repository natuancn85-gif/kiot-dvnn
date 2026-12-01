-- 0002 — sequence sinh mã (01-csdl-gd1 §13.1), trigger đồng bộ (§13.2–13.4), quyền (§13.5)

-- 13.1 Sequence sinh mã chứng từ / danh mục
CREATE SEQUENCE seq_code_hd AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_th AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_pn AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_thn AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_ch AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_kk AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_xh AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_xd AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_sx AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_pt AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_pc AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_cktt AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_dcn AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_kc AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_dh AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_dhn AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_sp AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_kh AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_ncc AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_cb AS bigint START 1 NO CYCLE;
CREATE SEQUENCE seq_code_m AS bigint START 1 NO CYCLE; -- mã máy bán M001…

-- 13.2 Trigger gán txid
CREATE FUNCTION bump_sync_txid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.txid := pg_current_xact_id();
  RETURN NEW;
END $$;

-- 13.3 Trigger ghi tombstone khi xóa cứng
CREATE FUNCTION write_sync_tombstone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO sync_tombstones (entity, entity_key, branch_id)
  VALUES (TG_TABLE_NAME, to_jsonb(OLD) - 'txid', (to_jsonb(OLD) ->> 'branch_id')::uuid);
  RETURN OLD;
END $$;

-- 13.4 Gắn trigger cho danh sách bảng đồng bộ (giữ đúng thứ tự với src/sync-tables.ts)
DO $$
DECLARE
  t text;
  sync_tables text[] := ARRAY[
    'branches','warehouses','roles','role_permissions','user_branch_roles','user_permission_overrides',
    'settings','categories','brands','products','product_barcodes','product_attributes',
    'product_branch_status','product_formulas','price_books','price_book_scopes','price_book_items',
    'customers','customer_groups','customer_group_members','customer_stats','cash_funds',
    'cash_fund_branches','sale_channels','surcharge_types','stock_balances'];
  tomb_tables text[] := ARRAY[
    'role_permissions','user_branch_roles','user_permission_overrides','product_barcodes',
    'product_attributes','product_formulas','price_book_scopes','price_book_items',
    'customer_group_members','cash_fund_branches'];
BEGIN
  FOREACH t IN ARRAY sync_tables LOOP
    EXECUTE format('CREATE TRIGGER trg_%1$s_txid BEFORE INSERT OR UPDATE ON %1$I FOR EACH ROW EXECUTE FUNCTION bump_sync_txid()', t);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %1$s_txid_idx ON %1$I (txid)', t);
  END LOOP;
  FOREACH t IN ARRAY tomb_tables LOOP
    EXECUTE format('CREATE TRIGGER trg_%1$s_tomb AFTER DELETE ON %1$I FOR EACH ROW EXECUTE FUNCTION write_sync_tombstone()', t);
  END LOOP;
END $$;

-- 13.5 Role ứng dụng: không sửa/xóa nhật ký, không xóa dòng sổ
-- Role là đối tượng chung cả cụm PostgreSQL: nhiều CSDL (test chạy song song) có thể cùng tạo → bỏ qua nếu đã có.
DO $$
BEGIN
  CREATE ROLE app_rw NOLOGIN;
EXCEPTION WHEN duplicate_object OR unique_violation THEN
  NULL;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_rw;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_rw;
REVOKE UPDATE, DELETE ON audit_logs FROM app_rw;
REVOKE DELETE ON stock_movements, partner_ledger, cash_vouchers, point_ledger FROM app_rw;
