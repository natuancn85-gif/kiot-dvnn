-- S14 (CR-010): kiểm kho đầu kỳ — nhập tồn đầu khi mới dùng phần mềm / chuyển dữ liệu, có giá vốn nhập tay (IN_PRICED).
-- Phiếu thường: thừa → nhập theo giá vốn hiện tại (IN_AT_CURRENT), thiếu → xuất (OUT).
ALTER TABLE stocktakes ADD COLUMN is_opening boolean NOT NULL DEFAULT false;
-- Giá vốn nhập tay của dòng (chỉ phiếu đầu kỳ; NULL = theo giá vốn hiện tại). Đơn vị cơ bản.
ALTER TABLE stocktake_lines ADD COLUMN opening_unit_cost numeric(18,6) NULL CHECK (opening_unit_cost IS NULL OR opening_unit_cost >= 0);
-- Lần sửa phiếu tạm (khóa lạc quan khi nhiều người cùng đếm; hoàn thành kiểm lại số này).
ALTER TABLE stocktakes ADD COLUMN draft_rev integer NOT NULL DEFAULT 0;
CREATE INDEX stocktakes_warehouse_status_idx ON stocktakes (warehouse_id, status);
