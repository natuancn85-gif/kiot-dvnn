# Bàn giao TM1 — Máy chủ ở cửa hàng: giữ hóa đơn chờ gửi, báo trạng thái, kiểm giờ máy chủ (CR-051)

- Nhánh `tm1-giu-hoa-don-offline` · không có migration · CR-051.
- Bối cảnh: thương mại hóa — trường hợp 2 (nhiều máy, nhiều nơi, máy chủ là máy tính ở cửa hàng chính, hay tắt bật).

## Đã làm

1. Máy bán xin trình duyệt giữ dữ liệu bền; bị từ chối mà còn hóa đơn chờ gửi → nhắc cài app + lưu file dự phòng.
2. Thanh trạng thái: "Mất mạng · 25 phút" / "Không tới được máy chủ · 2 giờ" (mốc nhớ qua lần tải lại trang).
3. Lưu hóa đơn chờ gửi ra file (máy bán) → nhập ở trang quản lý (Hóa đơn offline) → máy chủ nhận như máy tự gửi, không trùng.
4. Máy chủ kiểm giờ với Internet mỗi giờ; sai > 2 phút → máy bán hiện cảnh báo đỏ.
5. Chặn đăng xuất máy bán khi mất kết nối máy chủ.

## Test

- `apps/api/test/clock-check.test.ts`, `packages/domain-core/test/offline-backup.test.ts`, `apps/pos/test/online.test.ts` (mới);
  thêm ca "nhập file dự phòng" vào `s19-offline.int.test.ts`. Toàn bộ: unit 237 + tích hợp 401 xanh trước khi thêm docs.

## Còn mở (các PR sau của trường hợp 2)

- Bản chạy dạng dịch vụ Windows (không Docker), tự sao lưu ra USB / đám mây của khách, kiểm CSDL khi khởi động.
- Truy cập từ xa (Tailscale / Cloudflare của khách — chờ chủ dự án chốt).
- App bán hàng cài trên Windows (mạng nội bộ trước, Internet sau; hàng đợi lưu ra ổ cứng).
- Đăng nhập offline bằng PIN; trả hàng offline.
