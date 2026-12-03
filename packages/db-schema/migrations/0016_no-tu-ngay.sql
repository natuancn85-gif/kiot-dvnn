-- H14 (CR-033, KV-048): phiếu điều chỉnh công nợ mang "nợ từ ngày" — ngày phát sinh gốc của khoản nợ chuyển từ KiotViet.
-- Ngày chứng từ (txn_time) giữ nguyên; chỉ khoản nợ mở (open_debt_items.doc_time) lấy ngày này để tính "số ngày nợ".
-- Chỉ thêm cột NULL — tương thích ngược.
ALTER TABLE debt_adjustments ADD COLUMN debt_since date NULL;
