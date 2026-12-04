-- CR-044 (thử 100 lần T7): băm NỘI DUNG LỆNH GỐC người dùng gửi (trước khi máy chủ tính lại giá / khuyến mại) để lệnh gửi
-- lại cùng Idempotency-Key nhưng nội dung khác bị báo IDEMPOTENCY_KEY_REUSED thay vì trả nhầm chứng từ cũ.
-- Cột mới cho phép NULL (bản API cũ không ghi) → tương thích ngược; NULL = không so.
ALTER TABLE processed_client_events ADD COLUMN body_hash text NULL;
