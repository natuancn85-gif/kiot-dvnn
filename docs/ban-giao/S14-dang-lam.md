# S14 — ĐANG LÀM (ghi chú giữa chừng, xóa khi viết S14.md)

Nhánh `s14-kho` (tách từ `s13-tra-hang`). Cập nhật: 30/11/2026.

## Đã xong (đã test)

- Migration `0006_stocktake_opening.sql` (CR-010, chưa viết file CR): `stocktakes.is_opening`, `stocktakes.draft_rev`,
  `stocktake_lines.opening_unit_cost`; schema Drizzle đã sinh lại; test migrate thêm cột `opening_unit_cost`.
- posting-engine (CR-010, thêm vào):
  - `LINE_COST_TABLES` + `stocktake_lines` (giá trị lệch có dấu → `diff_value`, tổng `stocktakes.total_diff_value`),
    `disposal_lines` / `internal_issue_lines` (→ `unit_cost`, `value`, tổng `total_value`) — `writeInventoryLineCosts` trong `commit.ts`.
  - `StockQuery.stockCard` thêm lọc `docTypes`, `reversals`; mới `StockQuery.movementsAfter`, `StockQuery.nonZeroInWarehouse`.
- test-kit: bất biến 12 `invariant12InventoryDocs` (giá trị dòng = sổ kho, tổng đầu phiếu = Σ dòng).
- API `apps/api/src/modules/inventory` (đăng ký trong `app.module.ts`):
  - `stocktake.handler.ts` (KK: lệch = thực tế − tồn lúc đếm; thừa IN_AT_CURRENT / đầu kỳ IN_PRICED; thiếu OUT;
    `checkStockAvailable`; saveDocument ghi tồn lúc cân bằng + cờ chứng từ xen ngang; kiểm `draft_rev` → VERSION_CONFLICT).
  - `issue.handler.ts` (XH, XD dùng chung; OUT theo giá vốn hiện tại; chi phí `disposal_value` / `internal_issue_value`).
  - `stocktakes.service.ts`: tạo (draft / complete), PUT dòng đếm (OVERWRITE / ADD / MATCH / null = xóa số), xóa dòng,
    thêm theo nhóm hàng, gộp phiếu, `interleaved`, hoàn thành (`countAll`, `blankLines` ZERO/DROP, `recountLineIds`),
    hủy, sao chép, sửa ghi chú, danh sách, chi tiết.
  - `issues.service.ts`: XH/XD tạo (draft / complete), sửa phiếu tạm, hoàn thành, hủy, sao chép, sửa thông tin chung,
    danh sách, chi tiết, danh mục lý do hủy / loại xuất, `branch-users`.
  - `stock.service.ts`: `GET /inventory/stock` (tồn CN/kho, khả dụng, toàn chuỗi, định mức, giá vốn theo quyền),
    `GET /inventory/stock/:productId` (chi nhánh → kho), `GET /inventory/stock-card` (lọc loại, dòng hủy, tên đối tác).
  - `inventory.controller.ts` — toàn bộ route dưới `/api/v1/inventory`.
- Test `apps/api/test/inventory.int.test.ts`: 17 test xanh (nghiệm thu 03 B4a 1–5, gộp, đếm nhiều lần, dòng trống,
  đầu kỳ, âm kho, xuất hủy / nội bộ, B5-8 hủy ngày khác, tồn kho / thẻ kho). Toàn bộ test:int xanh (166) sau khi sửa test migrate.
- openapi.json + api-client đã sinh lại.

## Còn lại

1. Web `apps/web/src/features/inventory`: đã có `types.ts`, `StockPage.tsx` (viết lại, CHƯA typecheck);
   cần: `StockCardPage.tsx` (dùng `/inventory/stock-card`, lọc loại, link chứng từ theo `DOC_TYPES`),
   `StocktakesPage.tsx` (danh sách + gộp + tạo), `StocktakeEditorPage.tsx` (/stocktakes/:id), `IssuesPage.tsx` (XH/XD danh sách +
   chi tiết + editor). Thêm route vào `features/routes.tsx` (menu đã có sẵn mục Kiểm kho / Xuất hủy / Xuất dùng nội bộ).
   Danh sách hóa đơn / trả hàng / nhập hàng / trả hàng nhập: nhận `?q=` từ URL (để thẻ kho mở chứng từ gốc).
2. e2e `tooling/e2e/inventory.e2e.ts` (kiểm kho → cân bằng; xuất hủy).
3. Tài liệu: `docs/yeu-cau-thay-doi/CR-010.md`, `docs/ban-giao/S14.md` (xóa file này), `docs/tien-do.md`,
   `01-csdl-gd1.md` (cột mới, bất biến 12), `02-api-gd1.md` §6 (route thực tế), hợp đồng nếu cần.
4. Chạy đủ: typecheck, lint, test, test:int, build web/pos, e2e → commit → push → PR base `s13-tra-hang`.

## Ghi chú khác biệt

- Xuất hủy / nội bộ có phiếu tạm như KiotViet. Kiểm kho: nhiều người đếm cùng phiếu → mỗi dòng cập nhật riêng,
  hoàn thành kiểm `draft_rev`.
- `recountLineIds` lúc hoàn thành = dòng vừa đếm lại → tồn lúc đếm lấy tồn hiện tại.
- Cân bằng làm âm kho (thiếu > tồn hiện tại do bán xen ngang) → chặn STOCK_INSUFFICIENT (đếm lại dòng đó).
- Phiếu đầu kỳ cần quyền xem giá vốn; giá vốn nhập theo đơn vị của hàng, lưu theo đơn vị cơ bản.
