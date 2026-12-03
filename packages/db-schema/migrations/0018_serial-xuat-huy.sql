-- CR-035 (đợt 2): serial trên phiếu xuất hủy / xuất dùng nội bộ (giữ cả ở phiếu tạm). Chỉ thêm cột — bản API cũ vẫn chạy.
ALTER TABLE disposal_lines ADD COLUMN serials text[] NULL;
ALTER TABLE internal_issue_lines ADD COLUMN serials text[] NULL;
