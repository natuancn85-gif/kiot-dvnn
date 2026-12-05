# Bàn giao TM3 — Vào từ xa bằng Cloudflare của khách (CR-053)

- Bật: `ket-noi-tu-xa.ps1 -TenMien <tên miền> -ApiToken <token>` (tự động) hoặc `-TunnelToken <mã>` (đường hầm tạo tay). Ngắt: `-Ngat`.
- Tình trạng máy chủ: `trang-thai.ps1` (thoát mã 1 khi có mục ✖ — dùng được cho giám sát).
- Cấu hình lưu ở `C:\KiotDVNN-DuLieu\cau-hinh.json`: `tunnelToken`, `tenMien`, `hostQuanLy`, `hostBanHang`.
- API: `DomainExpiryService` (`apps/api/src/health/domain-expiry.ts`) — test `apps/api/test/domain-expiry.test.ts`.
- Script Windows mới nạp `chung.ps1`; dịch vụ mới → thêm hàm `CaiDichVu…` ở đó và gỡ trong `go-cai-dat.ps1`.
- Chưa thử với Cloudflare thật — cần 1 tên miền + tài khoản Cloudflare thử của chủ dự án.
