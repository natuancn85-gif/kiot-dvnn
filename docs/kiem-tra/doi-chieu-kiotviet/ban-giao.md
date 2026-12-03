# Nhật ký bàn giao các vòng đối chiếu

Vòng mới **thêm lên đầu**. Mỗi vòng ghi: ngày, mục đã xong, mục dở (dừng ở bước nào), số khác biệt mới theo mức, vướng mắc, việc vòng sau.

## Vòng 7 — 03/12/2026 (sửa điểm còn lại, không đối chiếu mới)

- Làm ở PR #43 (nhánh `h9-con-lai`, CR-027): G8 / KV-025 (form hàng: trọng lượng, vị trí, chi nhánh kinh doanh, giá theo bảng giá khi
  thêm mới); phần còn thiếu của KV-021 (dòng tổng tồn ở danh sách hàng), KV-026 (hóa đơn nhiều chi nhánh), KV-033 (đổi ĐVT trên dòng phiếu nhập).
- Chủ dự án trả lời (03/12): **không** cho chọn ngày nhập / tự gõ mã phiếu nhập; **không** chuyển lịch sử hóa đơn cũ (KV-029) — bắt đầu sổ mới.
- Vòng sau: mở lại các màn đã sửa ở #41 → #43 trên cả hai bên sau khi chủ dự án gộp PR và cập nhật Mac mini, xác nhận đã giống.

## Thông tin dùng chung

- KiotViet: `https://congtydvnn.kiotviet.vn` (trang quản lý `/man/`, bán hàng `/sale/`). Chủ dự án tự đăng nhập trong trình duyệt của Claude.
- App: chạy trên Mac mini, địa chỉ `*.trycloudflare.com` **đổi mỗi lần khởi động lại** — hỏi chủ dự án nếu địa chỉ cũ không mở được.
  Địa chỉ gần nhất (03/12): quản lý `https://extension-driving-temp-evans.trycloudflare.com/`, bán hàng `https://extension-talented-convicted-gourmet.trycloudflare.com/`.
- App đã có dữ liệu thật chuyển từ KiotViet → hai bên có cùng hàng, khách, NCC để so.

## Vòng 6 — 03/12/2026 — chi tiết hàng, nhập hàng, khách hàng, sổ quỹ

- App trên Mac vẫn chạy main (PR #32 → #41 chưa gộp) → chưa xác nhận lại KV-001 → KV-028; vòng này làm mục mới.
- **Đã xong:** C3 chi tiết hàng (thẻ kho, tồn theo chi nhánh), D3 nhập hàng (danh sách + mở form, thêm 1 dòng rồi xóa — **không lưu**),
  E1 danh sách khách hàng, F1 sổ quỹ (chỉ xem).
- **Con số:** tồn hàng mẫu ở chi nhánh Dược khớp (1.500). **Tồn quỹ tiền mặt KiotViet 19.259.000, app 0** (KV-036, mức A — dữ liệu chưa chuyển).
  Tổng bán của khách: KiotViet 14.024.500, app 0 (do chưa chuyển hóa đơn cũ — gộp vào KV-029).
- **Khác biệt mới:** 8 điểm (KV-030 → KV-037) — A: 1 (KV-036) · B: 7.
- **Gói sửa mới:** G9 (thẻ kho, tồn), G10 (nhập hàng), G11 (khách hàng, sổ quỹ) — **đã làm ở PR #42**.
- **Cần chủ dự án:** (1) gộp PR #32 → #41 và cập nhật Mac; (2) KV-036: tự lập phiếu thu "Số dư đầu kỳ" (không hạch toán) ở từng chi nhánh — đã chọn 03/12; (3) quyết KV-029.
- **Vòng sau:** xác nhận các gói đã gộp; D1 ⑥ ⑦; E2 – E3 khách hàng; D5 chuyển hàng; G1 báo cáo cuối ngày.

## Vòng 5 — 03/12/2026 — trang quản lý: hàng hóa + hóa đơn

- **Bản app đang chạy trên Mac là nhánh main** — chưa có 8 PR sửa (#33 → #40, chưa gộp). Vì vậy 18 điểm khu bán hàng (KV-001 → KV-018)
  chỉ đổi trạng thái sang 🔵 (có PR), **chưa xác nhận lại trên app thật**. Xác nhận sau khi chủ dự án gộp PR và cập nhật Mac mini.
- **Đã xong:** C1 danh sách hàng, C2 form thêm hàng (KiotViet chỉ mở form rồi Bỏ qua, không lưu → mặt ⑤ báo lỗi khi lưu chưa xem).
- **Dở:** C3 chi tiết hàng (đã xem tab Thông tin; chưa so Thẻ kho, Tồn theo chi nhánh). D1 hóa đơn (đã xem cột, lọc, chi tiết, nút;
  chưa so ⑥ con số vì app chưa có hóa đơn cũ, chưa so ⑦ xuất Excel / in).
- **Con số:** tồn chi nhánh Dược khớp (nhóm mã SP0000…: KiotViet 27.570, app 27.570); giá vốn hai bên 0.
- **Khác biệt mới:** 11 điểm (KV-019 → KV-029) — A: 1 (KV-027 không sửa / sao chép được hóa đơn) · B: 8 · C: 2.
- **Gói sửa mới:** G5 (sửa hóa đơn — làm trước), G6 (thêm / chi tiết hàng), G7 (lọc, sắp xếp, dòng tổng), G8 (form hàng đầy đủ).
- **Cần chủ dự án:** (1) gộp PR #32 → #40 rồi cập nhật app trên Mac để vòng sau xác nhận; (2) quyết KV-029 có chuyển lịch sử hóa đơn không.
- **Ghi chú:** đã đổi chi nhánh đang xem trên app sang KV7 Dược để so cùng chi nhánh với KiotViet.
- **Vòng sau:** xác nhận KV-001 → KV-018 sau khi gộp; làm tiếp C3, D1 (⑥ ⑦), D3 nhập hàng, E1 khách hàng.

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
