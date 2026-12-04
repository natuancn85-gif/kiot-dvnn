# Bàn giao — Lọc nhiều điều kiện toàn app (CR-039)

- Nhánh `loc-nhieu-dieu-kien` (từ main `bd92483`). Không chạm file của PR 59 (giao diện theo clip): ô chọn nhiều dùng lại lớp CSS
  `k-branch-multi` sẵn có nên tự theo giao diện mới khi PR 59 gộp.
- Chuẩn so: KiotViet (đã đọc cột bộ lọc 19 danh sách). Bảng so ở PR.
- Test: `apps/api/test/loc-nhieu-dieu-kien.int.test.ts` (5 kịch bản); toàn bộ test đơn vị + tích hợp xanh trên máy phiên.
  e2e `h10`, `h12` sửa theo ô chọn nhiều (Loại trả hàng, Tính năng ở Lịch sử thao tác).

## Quy ước mới

- Ô lọc chọn nhiều ở danh sách: `MultiSelect` (`@kiot/ui`) — `[]` = tất cả; gửi API `v.join(',')` (hoặc `multiParam`).
- API: tham số lọc nhiều giá trị khai `@IsUuidList()` / `@IsInList([...])`, đọc bằng `idList()`, SQL `col = ANY($n)`. Một giá trị đơn vẫn hợp lệ.
