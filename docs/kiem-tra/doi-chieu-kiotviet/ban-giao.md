# Nhật ký bàn giao các vòng đối chiếu

Vòng mới **thêm lên đầu**. Mỗi vòng ghi: ngày, mục đã xong, mục dở (dừng ở bước nào), số khác biệt mới theo mức, vướng mắc, việc vòng sau.

## Thông tin dùng chung

- KiotViet: `https://congtydvnn.kiotviet.vn` (trang quản lý `/man/`, bán hàng `/sale/`). Chủ dự án tự đăng nhập trong trình duyệt của Claude.
- App: chạy trên Mac mini, địa chỉ `*.trycloudflare.com` **đổi mỗi lần khởi động lại** — hỏi chủ dự án nếu địa chỉ cũ không mở được.
  Địa chỉ gần nhất: quản lý `https://extension-driving-temp-evans.trycloudflare.com/` (02/12), bán hàng: _chưa có_.
- App đã có dữ liệu thật chuyển từ KiotViet → hai bên có cùng hàng, khách, NCC để so.

## Vòng 2 → 4 — 02/12/2026 (23:40 giờ VN) — **bàn giao để sửa khu bán hàng**

- **Cách kiểm phía app:** chưa có địa chỉ trang bán hàng trên Mac → chạy bản app nhánh main **trên máy của Claude** với dữ liệu demo
  (thungan / M001), xem bằng trình duyệt tự động + chụp màn hình. Giao diện giống bản trên Mac (cùng mã nguồn), chỉ khác dữ liệu.
- **Phía KiotViet:** chỉ thêm hàng vào giỏ nháp, mở các hộp (nhiều phương thức, giảm giá hóa đơn, chọn hóa đơn trả, phím tắt) rồi đóng.
  Không thanh toán, không lưu. Giỏ nháp KiotViet còn 1 dòng chưa lưu — không ảnh hưởng dữ liệu.
- **Vòng 2:** xác nhận P1, P2, P3, P6 trên app chạy thật; P5 thanh toán; P7 nhiều tab (giống nhau, không ghi khác biệt).
  ⑧ Hóa đơn 3 hàng trả tiền mặt đủ: cả hai bên ~ 3 lần gõ + Enter rồi F9 — **ngang nhau**.
- **Vòng 3:** P8 giảm giá hóa đơn, P9 người bán / kênh bán / bảng giá, P10 in, P11 trả hàng tại quầy.
- **Vòng 4:** P12 mở / kết ca, P15 đặt hàng. P14 bán offline ⏭: không thể ngắt mạng KiotViet an toàn để so.
- **Khác biệt mới vòng 2–4:** 7 điểm (KV-012 → KV-018) — A: 2 (KV-014, KV-018 — đều là tính năng lớn đã biết) · B: 3 · C: 2. Bổ sung KV-004.
- **Tổng khu bán hàng:** 18 điểm. Đã gom thành gói G1 → G4 trong `khac-biet.md`. **Nên giao G1 trước.**
- **Cần chủ dự án:** quyết KV-017 (có dùng mở / kết ca không); gửi địa chỉ trang bán hàng app trên Mac để vòng xác nhận sau khi sửa
  làm trên app thật.
- **Vòng sau:** khu A + C (khung trang quản lý, Tổng quan, Hàng hóa C1 → C3), song song với phiên sửa G1.

## Vòng 1 — 02/12/2026 (23:30 giờ VN)

- **Đã đối chiếu:** P1 bố cục, P2 tìm hàng, P3 giỏ hàng; xem thêm bảng phím tắt (P6).
  - Phía KiotViet: xem trực tiếp trên `/sale/` (bán nhanh + bán thường), chỉ thêm 1 hàng vào giỏ nháp rồi xóa, **không thanh toán**.
  - Phía app: app trên Mac đã đăng nhập trang quản lý, nhưng **chưa có địa chỉ trang bán hàng** → so qua mã nguồn
    `apps/pos/src/Sell.tsx`, `ProductBox.tsx`, `catalog.ts` (nhánh main).
- **Dở:** P1, P2, P3, P6 để 🔄 — còn thiếu mặt ⑧ (đếm số lần bấm, tốc độ) và nhìn tận mắt trên app thật. Vòng sau mở trang bán hàng app,
  làm 1 hóa đơn tưởng tượng 3 hàng trên cả 2 bên, đếm bấm, xác nhận lại KV-001 → KV-011.
- **Khác biệt mới:** 11 điểm — A: 0 · B: 9 (KV-001, 002, 004, 005, 006, 007, 008, 009, 011) · C: 2 (KV-003, 010).
- **Cần chủ dự án:** gửi địa chỉ trang bán hàng của app (địa chỉ trycloudflare thứ 2) và đăng nhập nó trong trình duyệt của Claude;
  KV-003 đã quyết: chủ dự án chọn "đổi" (cho sửa giờ hóa đơn trên máy bán theo quyền).
- **Địa chỉ app:** quản lý `https://extension-driving-temp-evans.trycloudflare.com/` · bán hàng: _chưa có_.
- **Vòng sau:** xác nhận P1–P3, P6 trên app thật → P5 thanh toán → P7 nhiều tab → P8 giảm giá hóa đơn / thu khác.

## Vòng 0 — 02/12/2026 (chuẩn bị)

- Tạo sổ theo dõi + danh sách 52 mục. Chưa đối chiếu mục nào.
- Vòng sau: bắt đầu P1 → P2 → P3 (màn hình bán hàng, ưu tiên 1).
