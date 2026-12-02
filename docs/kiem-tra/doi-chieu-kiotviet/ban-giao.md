# Nhật ký bàn giao các vòng đối chiếu

Vòng mới **thêm lên đầu**. Mỗi vòng ghi: ngày, mục đã xong, mục dở (dừng ở bước nào), số khác biệt mới theo mức, vướng mắc, việc vòng sau.

## Thông tin dùng chung

- KiotViet: `https://congtydvnn.kiotviet.vn` (trang quản lý `/man/`, bán hàng `/sale/`). Chủ dự án tự đăng nhập trong trình duyệt của Claude.
- App: chạy trên Mac mini, địa chỉ `*.trycloudflare.com` **đổi mỗi lần khởi động lại** — hỏi chủ dự án nếu địa chỉ cũ không mở được.
  Địa chỉ gần nhất: quản lý `https://extension-driving-temp-evans.trycloudflare.com/` (02/12), bán hàng: _chưa có_.
- App đã có dữ liệu thật chuyển từ KiotViet → hai bên có cùng hàng, khách, NCC để so.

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
