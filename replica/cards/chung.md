# Thẻ tính năng: chung

### T016 Đăng nhập, xác thực 2 bước, đổi mật khẩu

Ưu tiên: should · mục API003 API004 API008 API009 API010 API011 và 4 mục khác
Kích hoạt: trang đăng nhập; Tài khoản -> đổi mật khẩu, bật 2 bước
Đường đi: POST /auth/login -> sessions; refresh token xoay vòng; 2FA TOTP
Quy tắc: R01 mật khẩu mới ≥ 8 ký tự; R02 khóa tạm sau nhiều lần sai; R03 chỉ đăng nhập trong khung giờ được phép nếu có đặt
Trạng thái: chưa đăng nhập · sai mật khẩu · cần mã 2 bước · bị khóa · ngoài giờ
Tác động: sessions, nhật ký đăng nhập, thiết bị đăng nhập
Ví dụ: mật khẩu 7 ký tự bị từ chối, 8 ký tự được; mã 2 bước sai 1 số bị từ chối
Bằng chứng: OBSERVED sổ đối chiếu mục A1 · OBSERVED apps/api/test/platform-auth.int.test.ts

### T017 Thanh menu, thông báo, tài khoản

Ưu tiên: must · mục API052 API053 API054 TB051
Kích hoạt: mọi trang quản lý: thanh menu, chuông, tên tài khoản
Đường đi: lib/menu.ts lọc mục theo quyền; chuông đọc GET /platform/notifications
Quy tắc: R01 mục menu chỉ hiện khi có quyền; R02 cảnh báo cho Chủ cửa hàng chỉ hết khi bấm Đã xem
Trạng thái: không thông báo · có thông báo chưa đọc · dải cảnh báo đầu trang
Tác động: notifications (đánh dấu đã đọc)
Ví dụ: thu ngân không có quyền báo cáo -> menu không có mục Báo cáo; chuông hiện số 3 khi có 3 tin chưa đọc
Bằng chứng: OBSERVED sổ đối chiếu mục A2 · OBSERVED apps/web/src/lib/menu.ts · OBSERVED apps/api/test/platform-core.int.test.ts

### T018 Bảng danh sách chung: phân trang, chọn cột, sắp xếp, xuất file

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: mọi danh sách ở trang quản lý
Đường đi: DataTable (@kiot/ui): chia trang trên dòng đã tải, tự gọi tải thêm; xuất file từ cột đang hiện
Quy tắc: R01 15–100 dòng mỗi trang, nhớ ở `k.table.pageSize`; R02 dòng tổng lấy từ máy chủ ở trang đầu; R03 chọn cột nhớ theo bảng
Trạng thái: trống · đang tải · có dữ liệu · lỗi
Tác động: không ghi CSDL; tải file Excel
Ví dụ: danh sách 120 dòng, 50 dòng / trang -> 3 trang, dòng tổng không đổi khi lật trang
Bằng chứng: OBSERVED sổ đối chiếu mục A3 · OBSERVED packages/ui/test/ui.test.tsx

### T019 Tổng quan

Ưu tiên: must · mục API301
Kích hoạt: menu Tổng quan
Đường đi: DashboardPage -> GET /reports/dashboard (tham số from, to) -> bảng tổng hợp ngày
Quy tắc: R01 doanh thu thuần = doanh thu − trả hàng; R02 kỳ trước = cùng độ dài liền trước; R03 lợi nhuận chỉ hiện khi có `cost.view`
Trạng thái: trống · có số liệu · không có quyền giá vốn (ẩn lợi nhuận)
Tác động: không ghi CSDL
Ví dụ: hôm nay bán 500.000 trả 50.000 -> thuần 450.000; hôm qua 300.000 -> tăng 50%
Bằng chứng: OBSERVED sổ đối chiếu mục B1 · OBSERVED apps/api/test/reports.int.test.ts
