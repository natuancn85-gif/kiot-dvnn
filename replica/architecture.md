# Kiến trúc: kiot-dvnn (dựng lại các tính năng lõi theo nghiệp vụ KiotViet)

Bản dựng đã có sẵn; file này ghi lại kiến trúc đang dùng để mọi bảng, route, quy tắc truy được về một thẻ T.
Tài liệu gốc: `CLAUDE.md`, `docs/thiet-ke/` (lớp trên thắng khi mâu thuẫn).

## Công nghệ

| tầng          | chọn                                                                                               | lý do                                  |
| ------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------- |
| web           | React + Vite (trang quản lý `apps/web`), POS PWA (`apps/pos`)                                      | QĐ-14; máy bán chạy được khi mất mạng  |
| máy chủ       | NestJS + TypeScript (`apps/api`), monorepo pnpm                                                    | QĐ-14                                  |
| cơ sở dữ liệu | PostgreSQL + Drizzle, migration SQL ở `packages/db-schema/migrations`                              | khóa dòng, NUMERIC cho tiền            |
| đăng nhập     | phiên + refresh token tự viết, 2FA TOTP, vé chuyển sang máy bán 60 giây                            | không phụ thuộc dịch vụ ngoài          |
| thanh toán    | tiền mặt, chuyển khoản, thẻ, điểm, voucher, cọc (không gọi cổng thanh toán trong giao dịch ghi sổ) | luật cứng: dịch vụ ngoài qua outbox    |
| in ấn         | mẫu in HTML theo chi nhánh (`packages/contracts/src/print`), khung in sandbox                      | 13 loại mẫu, K57 / K80 / A5 / A4 / tem |
| tác vụ nền    | Redis + BullMQ: tính lại giá vốn, sự kiện outbox, kiểm bất biến hằng đêm                           | chỉ bật ở dịch vụ `viec-nen`           |
| hosting       | Docker Compose trên máy của chủ dự án + đường hầm Cloudflare (`infra/`)                            | 2 bản API thay phiên khi cập nhật      |

## Schema

Số bảng: 136 (xem `replica/inventory.md` mục TB). Nguồn gốc là migration `packages/db-schema/migrations/0001…0034`.
Quy tắc truy cập: kiểm ở tầng ứng dụng (`@RequirePermission`, `@BranchScope`, `PermissionService.branchAccess`), vai trò CSDL
của app bị giới hạn quyền (`infra/scripts/quyen.sql`). Chỉ `packages/posting-engine` ghi bảng sổ.

## API

361 endpoint, liệt kê đủ ở `apps/api/openapi.json` và `replica/inventory.md` mục API. Nhóm chính:

| method path                               | làm gì                            | ai                | đầu vào                                | đầu ra               | luồng             |
| ----------------------------------------- | --------------------------------- | ----------------- | -------------------------------------- | -------------------- | ----------------- |
| POST /api/v1/sales/invoices               | lập hóa đơn, ghi sổ một giao dịch | quyền bán hàng    | dòng hàng, thanh toán, Idempotency-Key | docId, mã, tổng tiền | F01               |
| POST /api/v1/purchasing/purchase-receipts | nhập hàng                         | quyền nhập hàng   | kho, NCC, dòng, chi phí                | docId                | F02               |
| POST /api/v1/sales/returns                | trả hàng                          | quyền trả hàng    | hóa đơn gốc, dòng trả, hoàn tiền       | docId                | F03               |
| POST /api/v1/inventory/transfers          | chuyển hàng                       | quyền chuyển hàng | kho gửi, kho nhận, dòng                | docId                | F04               |
| POST /api/v1/inventory/stocktakes         | kiểm kho                          | quyền kiểm kho    | kho, dòng đếm                          | docId                | F05               |
| POST /api/v1/cashbook/debt-payments       | thu nợ                            | quyền thu nợ      | khách, số tiền, tài khoản quỹ          | phiếu thu            | F06               |
| POST /api/v1/sales/shifts                 | mở / kết ca                       | thu ngân          | tiền đầu ca, đếm tiền                  | ca                   | F07               |
| GET /api/v1/reports/end-of-day            | báo cáo cuối ngày                 | quyền báo cáo     | ngày, chi nhánh, góc nhìn              | số liệu              | F08               |
| POST /api/v1/sync/offline-invoices        | nhận hóa đơn bán offline          | máy bán           | hóa đơn theo deviceSeq                 | kết quả từng hóa đơn | F01 biên mất mạng |

Webhook vào: không có. Webhook ra: không có (hóa đơn điện tử gọi nhà cung cấp ngoài giao dịch, qua lớp `EInvoiceProvider`).
Tác vụ nền: `CostRecalcWorker` (tính lại giá vốn khi chứng từ chen quá khứ), `OUTBOX_WORKER` (sự kiện, cảnh báo bán âm kho),
`NIGHTLY_CHECK` (kiểm bất biến sổ sách hằng đêm).

## Những phần dễ cắn

- múi giờ và ngày báo cáo: ngày kinh doanh theo Asia/Ho_Chi_Minh; hủy ghi âm ở ngày hủy, ngày gốc giữ nguyên (QĐ-11).
- lũy đẳng: mọi lệnh tạo / hủy / sửa chứng từ mang `Idempotency-Key`, id chứng từ = khóa đó; gửi lại trả kết quả cũ.
- tranh chấp tồn kho: thứ tự khóa cố định (số dư kho -> giá vốn chi nhánh -> lô -> serial -> số dư đối tác -> tổng hợp ngày), kiểm tồn sau khóa.
- offline và đồng bộ: máy chủ không tính lại tiền hóa đơn offline, chỉ kiểm và gắn cờ; hóa đơn hỏng không chặn hóa đơn sau.
- tiền và số lượng: không dùng `number`; làm tròn thành tiền dòng trước, phân bổ dồn phần dư vào dòng cuối có giá trị > 0.
- giá vốn: bình quân di động theo hàng × chi nhánh, chỉ qua `applyStockStep`; chứng từ chen quá khứ thì tính lại.

## Thứ tự xây

Bản dựng đã xây theo thứ tự này (S01…S21, rồi các vòng H, KV, CR); ghi lại để truy vết:

1. Lát cắt dọc: thêm một món hàng, bán một hóa đơn, thấy tồn giảm và doanh thu trên CSDL thật — T002 Tìm hàng theo tên / mã / mã vạch, không dấu, hiện tồn và giá, T003 Giỏ hàng, T005 Thanh toán, T010 In hóa đơn K80 / K57 / A4, in lại, T019 Tổng quan, T021 Thêm / sửa hàng, T022 Chi tiết hàng
2. must:
   - bán hàng: T001 Màn hình bán hàng, T004 Tìm / thêm khách hàng tại quầy, T006 Phím tắt màn bán hàng, T007 Nhiều hóa đơn cùng lúc, giữ khi tải lại, T008 Giảm giá cả hóa đơn, thu khác, T009 Chọn bảng giá, người bán, kênh bán, ghi chú hóa đơn, T011 Trả hàng / đổi hàng, T012 Mở ca, kết ca, bàn giao ca, T013 Chuyển trang quản lý sang bán hàng, đổi chi nhánh, máy bán
   - chung: T017 Thanh menu, thông báo, tài khoản, T018 Bảng danh sách chung
   - hàng hóa và kho: T020 Danh sách hàng hóa, T027 Kiểm kho, T028 Xuất hủy, xuất dùng nội bộ
   - giao dịch: T030 Danh sách hóa đơn, T031 Nhập hàng, T032 Trả hàng nhập, T033 Chuyển hàng giữa chi nhánh
   - đối tác và sổ quỹ: T034 Danh sách khách hàng, T035 Thêm / sửa khách hàng, T036 Chi tiết khách, T039 Sổ quỹ, T040 Lập phiếu thu / chi, loại thu chi
   - báo cáo: T041 Báo cáo cuối ngày, T042 Báo cáo bán hàng, lợi nhuận
   - lõi riêng của app: T055 bộ ghi sổ, tính lại giá vốn, kiểm bất biến
3. should: T014, T015, T016, T023, T024, T025, T026, T037, T038, T043, T044, T046, T047, T049, T051, T052, T053, T054
4. Bản sửa từ replica-entrepreneur: bỏ qua (app dùng nội bộ, D4)

## Sửa

| điểm                                          | nguồn  | quyết định (fix / keep / later)                             |
| --------------------------------------------- | ------ | ----------------------------------------------------------- |
| T020 lọc Thuộc tính, Vị trí, Dự kiến hết hàng | KV-057 | later                                                       |
| T023 cập nhật tồn / giá vốn bằng file Excel   | KV-054 | keep (tồn chỉ đổi qua chứng từ) cho tới khi chủ dự án quyết |
| T035 Facebook, ảnh, chọn tỉnh / phường        | KV-044 | later (cần danh mục hành chính)                             |
| T042 lọc bảng giá, bản in A4 báo cáo          | KV-065 | later                                                       |
| T044 kiểu Biểu đồ top 10                      | KV-067 | fix (đã làm 20/12)                                          |
| khách dùng chung cả chuỗi                     | KV-049 | keep (QĐ-09) cho tới khi chủ dự án quyết                    |
