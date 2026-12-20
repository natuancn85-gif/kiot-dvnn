# Sổ lỗi (replica-test)

### BUG-001: màu chữ cảnh báo không đủ tương phản trên nền trắng

- Mức độ: S3
- Luồng / trường hợp: mọi màn hình có nhãn cảnh báo
- Màn hình: chung
- Bản dựng: 8529445 Trình duyệt / thiết bị: Chrome, 1440px

Các bước

1. Chạy `python3 -I replica-design/contrast.py replica/design/tokens.json`.

Mong đợi: chữ đạt tối thiểu 4,5:1.
Thực tế: `--k-warning` chỉ đạt 3,99:1.
Bằng chứng: kết quả contrast.py trước khi sửa.
Trạng thái: đã sửa (`--k-warning: #9a5c00`, `packages/ui/src/styles.css`)

### BUG-002: viền ô nhập quá nhạt

- Mức độ: S3
- Luồng / trường hợp: mọi form
- Màn hình: chung
- Bản dựng: 8529445 Trình duyệt / thiết bị: Chrome, 1440px

Các bước

1. Chạy `python3 -I replica-design/contrast.py replica/design/tokens.json`.

Mong đợi: viền ô nhập đạt tối thiểu 3:1 so với nền.
Thực tế: 1,28:1.
Bằng chứng: kết quả contrast.py trước khi sửa.
Trạng thái: đã sửa (thêm `--k-border-input: #8f9199` cho ô nhập, ô chọn, ô văn bản)

### BUG-003: thư viện phụ thuộc có cảnh báo bảo mật

- Mức độ: S3
- Luồng / trường hợp: nhập / xuất Excel; công cụ test
- Màn hình: không
- Bản dựng: nhánh kv067-bao-cao-khach-ncc Trình duyệt / thiết bị: máy chủ

Các bước

1. Chạy `pnpm audit --prod` (2026-12-20).

Mong đợi: không có cảnh báo.
Thực tế: 9 cảnh báo. 1 mức cao: `unzipper` (Zip Slip) đi theo `exceljs`. 8 mức vừa: `uuid`, `glob` (theo `exceljs`), `semver` (theo
`bullmq`), `minimatch` / `glob` (theo `@testcontainers`, chỉ dùng khi test).
Bằng chứng: kết quả `pnpm audit --prod`.
Nguyên nhân nghi ngờ: `exceljs` bản mới nhất vẫn kéo `unzipper` cũ. App chỉ đọc Excel bằng `wb.xlsx.load(buffer)` (không dùng bộ đọc dạng luồng
có `unzipper`, không giải nén ra đĩa) và đã gọi `assertXlsxSafe(buf)` trước khi đọc, nên đường tấn công không chạm tới.
Trạng thái: không sửa: chưa có bản `exceljs` vá; ép phiên bản `unzipper` mới có thể làm hỏng xuất Excel. Theo dõi, nâng khi `exceljs` ra bản vá.

### BUG-004: báo cáo bán hàng không xem được theo bảng giá, không có bản in

- Mức độ: S3
- Luồng / trường hợp: F08
- Màn hình: S44
- Bản dựng: b417280 Trình duyệt / thiết bị: Chrome, 1440px

Các bước

1. Mở Báo cáo → Bán hàng, mở ô "Xem theo".

Mong đợi: có lựa chọn theo bảng giá và nút In (thẻ T042).
Thực tế: không có.
Bằng chứng: thẻ `replica/cards/T042.md`.
Trạng thái: đã sửa (xem theo bảng giá + nút In khổ A4; test `reports-g6.int.test.ts`, `report-print.test.ts`)

### BUG-005: in xong (tạm tính, hóa đơn) thì phím tắt F9 có lúc không chạy

- Mức độ: S3
- Luồng / trường hợp: F01 / F01-H1
- Màn hình: S01
- Bản dựng: nhánh kv067-bao-cao-khach-ncc Trình duyệt / thiết bị: Chromium không đầu, máy làm việc 4 nhân

Các bước

1. Ở máy bán, bấm "In tạm tính".
2. Chọn Chuyển khoản, bấm F9 ngay.

Mong đợi: lập hóa đơn.
Thực tế: có lúc không có gì xảy ra — khung in ẩn giữ con trỏ nên phím F9 rơi vào khung in. Lộ ra khi chạy cả bộ `pnpm e2e` (test
`pos.e2e.ts:261` hỏng 3 lần chạy cả bộ, chạy riêng thì qua); vết ghi cho thấy không có lệnh lập hóa đơn nào được gửi sau F9.
Bằng chứng: `/tmp/e2e.log`, trace của test (không có `POST /sales/invoices` sau F9).
Nguyên nhân: `printHtml` chuyển con trỏ vào khung in rồi không trả lại.
Trạng thái: đã sửa (`packages/ui/src/print/printer.ts`: in xong trả con trỏ về trang; lần đầu em đoán nhầm là do máy chậm)
