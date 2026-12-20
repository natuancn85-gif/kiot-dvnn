# Nhật ký bàn giao các vòng đối chiếu

Vòng mới **thêm lên đầu**. Mỗi vòng ghi: ngày, mục đã xong, mục dở (dừng ở bước nào), số khác biệt mới theo mức, vướng mắc, việc vòng sau.

## Vòng 13 — 20/12/2026

- Chủ dự án giao: làm hết phần còn khác, tự quyết, ghi quyết định ở `/mnt/project-files/kiotviet-app/quyet-dinh.md` (D1–D26).
- KiotViet đang đăng nhập ở Chrome thứ 2 trên máy Windows của chủ dự án. So lại G4 (báo cáo khách hàng / NCC) — mới so cột và bộ lọc,
  **chưa so con số** (tuần 14–20/12 chi nhánh Dược không có giao dịch). Chưa mở app cạnh KiotViet (chỉ chạy test).
- Đã sửa trong PR #81 (nhánh `kv067-bao-cao-khach-ncc`, CR-064): KV-056, KV-057 (phần lọc chi nhánh), KV-065 (cột giảm giá), KV-066, KV-067.
- Đánh dấu đã có từ trước: KV-039, KV-069, KV-070.
- Còn lại: KV-044, KV-054, KV-064, KV-072; phần dở của KV-057 / 065 / 067.
- Cần chủ dự án: KV-029, 036, 048, 071 (chuyển dữ liệu thật), KV-049 (trái QĐ-09).
- Vòng sau: mở app cạnh KiotViet so lại C1, C6, G2, G3, G4 trên kỳ có dữ liệu; làm KV-072, KV-064.

## Vòng 13 — 03/12/2026 — thiết lập, người dùng, chi nhánh, mẫu in, lịch sử thao tác, đăng nhập

- Chỉ mở các trang Thiết lập của KiotViet để đọc (không bật / tắt, không lưu). App xem trong code + CSDL (chỉ đọc).
- **Đã xong:** H1 → H5, A1. **Danh sách đối chiếu đã hết mục ⬜.**
- **H3 Chi nhánh:** 11 chi nhánh đang hoạt động khớp tên với app; KiotViet có thêm cột số người dùng, múi giờ — không ghi khác biệt. Chi nhánh cũ đã ngừng: xem KV-046.
- **Phát hiện quan trọng:** (1) KiotViet **đang bật Serial/IMEI** và hàng xe VinFast theo serial — app chưa có (KV-069, A, trái QĐ-16 → hỏi chủ dự án);
  (2) KiotViet có **21 người dùng**, app mới có 3 (KV-071, A); (3) KiotViet **cho bán khi hết tồn**, app chặn (QĐ-03) → hỏi (KV-070);
  (4) KiotViet vẫn có thao tác trong ngày 03/12 (phiếu nhập lưu tạm 11:46) → phải chuyển dữ liệu lần cuối (KV-047).
- **Khác biệt mới:** 6 điểm (KV-069 → KV-074) — A: 2 (KV-069, KV-071) · B: 3 · C: 1.
- **Vòng sau:** xác nhận các gói sửa sau khi làm (mở lại màn hình cả hai bên); KV-027 (sửa hóa đơn) và KV-001 → KV-018 (máy bán) xác nhận từng điểm.

## Vòng 12 — 03/12/2026 — báo cáo

- Mở 8 báo cáo KiotViet (cuối ngày, bán hàng, hàng hóa, khách hàng, NCC, nhân viên, kênh bán, tài chính), xem các "Mối quan tâm" và bộ lọc; app xem trong code
  (app chưa có hóa đơn nên không so được con số báo cáo — so lại sau khi dùng thật 1 ngày song song).
- **Đã xong:** G1 → G5.
- **Phát hiện cho KV-046:** KiotViet có 11 chi nhánh đang hoạt động + khoảng 15 chi nhánh cũ (có "CÔNG TY", "CÔNG TY MỚI"…). App chỉ có 11 chi nhánh thật
  - CN1 / CN2 mẫu → nghi khách / NCC tạo ở chi nhánh cũ bị dồn vào CN1. Câu hỏi cho chủ dự án đổi thành: khách / NCC của chi nhánh cũ đã ngừng nên gán về chi nhánh nào.
- **Khác biệt mới:** 5 điểm (KV-064 → KV-068) — B: 5.
- **Vòng sau:** H1 → H5 thiết lập, A1 đăng nhập.

## Vòng 11 — 03/12/2026 — xuất hủy, nội bộ, combo / lô, trả hàng, trả hàng nhập, chuyển hàng, đặt hàng

- Chi nhánh **CÔNG TY 10.5**. Chỉ mở danh sách và form mới (xuất hủy, xuất dùng nội bộ) rồi rời trang, không lưu. App xem trong code
  (cả hai bên chưa có phiếu tháng này ở các màn này, trừ chuyển hàng trên KiotViet).
- **Đã xong:** C9, C10, D2, D4, D5, D6.
- **C10:** app đã có loại Dịch vụ, Combo – đóng gói và cột lô / serial (lô–HSD để GĐ2 theo QĐ-10, QĐ-16). Dữ liệu chuyển: 1.809 hàng + 6 dịch vụ,
  không có combo, không hàng theo lô → không ghi khác biệt mới. KiotViet có lọc "Loại hàng" (hàng hóa / dịch vụ / combo) và "Bán trực tiếp".
- **Con số:** KiotViet có **phiếu chuyển hàng lúc 08:36 ngày 03/12** (sau lúc chuyển dữ liệu 02/12 22:50) → KiotViet vẫn đang dùng; bổ sung KV-047.
  App chưa có phiếu chuyển nào (không chuyển lịch sử — KV-029).
- **Khác biệt mới:** 5 điểm (KV-059 → KV-063) — B: 5. Đặt hàng nhập app chưa có — đã nằm trong KV-039.
- **Vòng sau:** G1 → G5 báo cáo.

## Vòng 10 — 03/12/2026 — thiết lập giá, in tem, lọc hàng, kiểm kho

- Hai bên xem chi nhánh **CÔNG TY 10.5**. Chỉ mở màn hình / form, không lưu (phiếu kiểm kho mới trên KiotViet mở xem rồi rời trang, không Lưu tạm).
- **Đã xong:** C5 thiết lập giá, C6 in tem (KiotViet tới bước chọn mẫu giấy, không in), C7 lọc nhóm / thương hiệu / vị trí, C8 kiểm kho (danh sách + form phiếu).
- **Con số:** giá trị tồn CÔNG TY 10.5 KiotViet 135.443.118 / app 135.446.966 (lệch 3.848) — bổ sung KV-047. Danh sách hàng KiotViet chỉ hiện hàng
  kinh doanh ở chi nhánh đang xem (1.533 hàng ở CÔNG TY 10.5), app luôn 1.596 dòng (KV-057).
- **Khác biệt mới:** 4 điểm (KV-055 → KV-058) — B: 4.
- **Vòng sau:** C9 xuất hủy / xuất dùng nội bộ, C10 combo / lô, D2 trả hàng, D4 trả hàng nhập, D5 chuyển hàng, D6 đặt hàng.

## Vòng 9 — 03/12/2026 — nhóm khách, nhà cung cấp, phiếu thu chi, nhập Excel hàng hóa

- Hai bên chuyển sang xem chi nhánh **CÔNG TY 10.5** (KV4) để có NCC và quỹ (chi nhánh Dược không có NCC).
- **Đã xong:** E4 nhóm khách, E5 nhà cung cấp (danh sách, chi tiết, công nợ), F2 lập phiếu thu (mở form rồi Bỏ qua, không lưu), C4 nhập Excel hàng hóa
  (chỉ mở hộp Import, không chọn file). ⑦ cột file xuất Excel chưa so vì không tải file.
- **Con số:** NCC chi nhánh CÔNG TY 10.5: nợ phải trả khớp 16.148.718.126. **47 NCC (nợ 20,99 tỷ) nằm ở chi nhánh mẫu CN1** — bổ sung vào KV-046.
- **Khác biệt mới:** 5 điểm (KV-050 → KV-054) — B: 5. Bổ sung KV-046, KV-047.
- **Vòng sau:** C5 thiết lập giá, C6 in tem, C7 nhóm hàng / thương hiệu, C8 kiểm kho.

## Vòng 8 — 03/12/2026 — khung trang quản lý, tổng quan, hóa đơn, khách hàng + xác nhận các màn đã sửa

- App trên Mac mini đã cập nhật lên main `6e176f7` (gồm PR #32 → #43). Phiên này chạy trong trình duyệt của Claude trên Mac mini;
  chủ dự án đăng nhập KiotViet + app. App đang xem chi nhánh **KV7 DƯỢC** cho cùng chi nhánh với KiotViet.
- **Xác nhận đã giống (✅):** KV-019 → KV-026, KV-028, KV-030, KV-031, KV-034, KV-035, KV-037 (xem trên app thật);
  KV-032, KV-033 xem trong code. KV-027 (sửa hóa đơn) chưa xem được vì chi nhánh Dược chưa có hóa đơn nào. KV-036 chủ dự án chưa lập phiếu.
  KV-001 → KV-018 (máy bán): đã thấy menu ☰ máy bán có Báo cáo cuối ngày, Lập phiếu thu, Đặt hàng, Import giỏ — chưa xác nhận từng điểm.
- **Đã xong:** A2 menu, A3 bảng chung, B1 Tổng quan, D1 hóa đơn (⑥ cả hai 0 hóa đơn tháng này ở Dược; ⑦ xuất file), E2 form khách, E3 chi tiết khách.
- **Con số:** tổng nợ khách KiotViet 14.901.876.968, app 14.887.753.268 (lệch 14,1 triệu); tồn Dược 27.312 / 27.570 — nghi do
  KiotViet vẫn dùng sau lúc chuyển (KV-047). Kiểm mẫu khách nợ lớn nhất: nợ khớp. **93 khách (9,85 tỷ nợ) nằm ở chi nhánh mẫu CN1** → chi nhánh thật không thu nợ được (KV-046, mức A).
- **Khác biệt mới:** 12 điểm (KV-038 → KV-049) — A: 2 (KV-046, KV-047) · B: 10.
- **Cần chủ dự án:** (1) chi nhánh "CÔNG TY" cũ trên KiotViet ứng với chi nhánh nào (KV-046); (2) KV-049 — khách dùng chung chuỗi hay riêng từng chi nhánh (QĐ-09);
  (3) KV-039 — phần nào trong Nhân viên / Phân tích / Đặt hàng nhập cần ở GĐ1; (4) KV-036 lập phiếu thu số dư đầu kỳ.
- **Vòng sau:** E4 nhóm khách, E5 nhà cung cấp, F2 phiếu thu chi, C4 nhập / xuất Excel hàng hóa.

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
