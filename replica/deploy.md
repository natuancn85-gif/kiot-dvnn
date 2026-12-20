# Danh sách phát hành: kiot-dvnn

Ngày: 2026-12-20 Commit: nhánh `kv067-bao-cao-khach-ncc` (PR #81, nháp) Người dùng đồng ý: **chưa**

**Dừng ở đây.** Không đưa lên máy chạy thật khi chủ dự án chưa nói "làm". Việc đưa lên theo `docs/trien-khai/README.md`
(`bash infra/scripts/trien-khai.sh thu`), do chủ dự án bấm gộp PR rồi chạy.

## Kiểm tra trước (phải qua hết)

- [x] bộ e2e xanh: 50 / 50 (48 qua ở lần chạy cả bộ, 2 qua khi chạy lại riêng file — xem BUG-005)
- [x] không còn lỗi S1 hoặc S2 (`bugs.md`: 4 lỗi S3: 3 đã sửa, 1 theo dõi; 1 lỗi S4 mở)
- [x] tương đương: đủ must (32/32), điểm tính năng 98,6
- [ ] số liệu đối chiếu khớp (tồn, công nợ, sổ quỹ, doanh thu) — **chưa làm được**: lịch sử hóa đơn, số dư quỹ chưa chuyển sang; cần chủ dự án
- [ ] quét thương hiệu sạch (`sweep.py` mã thoát 0) — **chưa qua theo máy**: giao diện 0 chỗ, còn tên app gốc trong chú thích và tài liệu (xem `brand.md`)
- [x] mô tả kho — không áp dụng (không lên kho ứng dụng)
- [x] bản build thật chạy được (`pnpm --filter @kiot/web build`, `@kiot/pos build` xong)
- [x] chính sách quyền riêng tư và điều khoản — không áp dụng (app nội bộ công ty)
- [x] xóa tài khoản — không áp dụng (không đăng ký công khai; chủ cửa hàng ngừng tài khoản nhân viên)
- [ ] in hóa đơn trên máy in thật — cần chủ dự án in thử ở quầy
- [x] favicon, tiêu đề, mẫu in, icon app là của mình

## Môi trường thật

- [x] cơ sở dữ liệu riêng, sao lưu, khôi phục (`infra/scripts/khoi-phuc.sh`), migration trong quy trình cập nhật — có từ S21
- [x] biến môi trường: vòng này không thêm biến mới
- [x] cổng thanh toán, hóa đơn điện tử, OAuth, email — không áp dụng (GĐ2)

## Chuyển từ app cũ

- [ ] dữ liệu đã nhập: hàng hóa, khách, NCC đã chuyển; **còn thiếu** lịch sử hóa đơn, số dư quỹ, ngày nợ gốc, tài khoản nhân viên (cần chủ dự án)
- [ ] chạy song song và so số liệu — chưa
- [x] đường lùi: migration 0034, 0035 chỉ thêm, bản API cũ vẫn chạy; lùi bằng cách chạy lại bản trước

## Tên miền, theo dõi

- [x] không đổi trong vòng này (đường hầm Cloudflare + kiểm tra đêm `NIGHTLY_CHECK` đã có)
