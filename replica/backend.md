# Máy chủ và bảo mật (replica-backend)

Máy chủ đã có sẵn trong repo (NestJS + PostgreSQL). Vòng này chỉ thêm: migration `0034` (2 quyền báo cáo), `0035` (cột `customers.facebook`),
các route báo cáo mới. Cả hai migration chỉ THÊM → bản API cũ vẫn chạy (quy tắc chạy thật S21).

Không tạo tài khoản dịch vụ, không dùng khóa thật, không gọi dịch vụ ngoài trong vòng này.

## Danh sách kiểm tra bảo mật

- [x] bí mật chỉ trong biến môi trường, `.env*` trong `.gitignore`, không có trong bundle client — bằng chứng: `.gitignore` dòng 4, 12–13;
      bí mật cấu hình lưu bằng `sealSecret` / `openSecret` (CR-046).
- [x] kiểm tra đầu vào phía máy chủ ở mọi route — DTO `class-validator` + `ValidationPipe` toàn cục; route mới (`reports/partner-products`,
      `groupBy=priceBook`, `attribute`, `facebook`) đều có DTO giới hạn độ dài / kiểu.
- [x] kiểm tra quyền ở mọi đọc và ghi, thử bằng chi nhánh thứ hai — test `apps/api/test/customers.int.test.ts` (BRANCH_SCOPE_DENIED),
      `bao-mat-*.int.test.ts`, `cr058-kiem-toan.int.test.ts`, `cr059-phan-quyen.int.test.ts`, `kv067-bao-cao-khach-ncc.int.test.ts`
      (người không có quyền giá nhập không thấy tiền; `mine` chỉ thấy hóa đơn mình bán).
- [x] giới hạn tần suất cho đăng nhập — `apps/api/src/modules/platform/auth/auth.service.ts` (sai nhiều lần → lỗi `LOGIN_LOCKED` 429; `LOGIN_SLOTS` giới hạn lượt đăng nhập cùng lúc);
      app không gửi SMS / email.
- [x] webhook kiểm tra chữ ký — không áp dụng: app chưa nhận webhook nào (chuyển khoản / HĐĐT ở GĐ2, QĐ-18).
- [x] tải file lên: giới hạn cỡ và loại — `FileInterceptor` giới hạn 2–20 MB, `assertXlsxSafe(buf)` trước khi đọc Excel (CR-046).
- [x] không có dữ liệu khách hàng trong URL hay log — SĐT che qua `maskPage` / `maskPartner`; tham số tìm kiếm chỉ là từ khóa người dùng gõ.
- [x] đã kiểm tra thư viện phụ thuộc — `pnpm audit --prod` ngày 2026-12-20: 9 cảnh báo (1 cao, 8 vừa), ghi ở `bugs.md` BUG-003.
- [x] chính sách quyền riêng tư — không áp dụng cho app nội bộ của công ty (không đăng ký công khai); ghi lại ở `deploy.md`.

## Phần của vòng này

- HTML bản in báo cáo (`report-print.ts`) thoát mọi chữ do người dùng nhập; có test.
- Lọc thuộc tính, nhóm khách, bảng giá: tham số truyền qua `$n`, không ghép chuỗi vào SQL.
