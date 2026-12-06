# Bàn giao APP1 — App iOS / Android (CR-052)

- Cách làm (chủ dự án chọn 05/12/2026): đóng gói giao diện có sẵn bằng Capacitor 8 (`apps/mobile`), không viết lại.
  Capacitor 8 thay vì 9 vì 9 đòi Node 24 (repo dùng Node 22).
- Kiểm: `pnpm typecheck`, `pnpm lint`, `pnpm test` xanh; test mới `api-client/test/server.test.ts`, `web/src/native/app-shell.test.ts`,
  `pos/test/native-store.test.ts`, `api/test/cors-app.int.test.ts`; e2e `pos`, `offline`, `kv01` xanh.
- Chạy thử bản app bằng Chrome giả máy chủ nội bộ Capacitor (đường dẫn không đuôi → index.html gốc): nhập địa chỉ → đăng nhập
  → Bán hàng → mở lại app vào thẳng bán hàng → ☰ Trang quản lý. **Chưa chạy trên iPhone / Android thật** (cần Mac + Xcode,
  Android Studio của chủ dự án) — việc đầu tiên khi có máy: kiểm tai thỏ iPhone (`contentInset: 'always'`), in hóa đơn.
- Chưa làm (vòng sau nếu cần): in Bluetooth / máy in mạng, quét camera, bố cục điện thoại màn nhỏ, thông báo đẩy.
- PR #72 (TM1) cũng sửa `apps/pos/src/main.tsx`, `online.ts`, `Sell.tsx` và xin lưu bền — gộp sau thì giữ 1 chỗ gọi `storage.persist()`.
