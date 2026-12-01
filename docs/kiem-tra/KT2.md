# KT2 — Kiểm tích hợp lát 2 (bản gọn)

- Ngày 01/12/2026 · nhánh `kt2-kiem-tich-hop` (nối tiếp `s17-bao-cao`) · chủ dự án chọn "làm KT2 gọn sau S17".
- Không viết tính năng mới. Test mới: `apps/api/test/kt2.int.test.ts` (2 kịch bản). Hàm `invoiceAt` (hóa đơn với giờ quá khứ)
  chuyển từ test báo cáo sang `apps/api/test/helpers.ts` để dùng chung.

## 1. Toàn bộ test + bất biến

| Bộ                                                                           | Kết quả             |
| ---------------------------------------------------------------------------- | ------------------- |
| `pnpm test` (đơn vị)                                                         | 136 ✔               |
| `pnpm test:int` (tích hợp, có bất biến sau mỗi kịch bản, gồm 7c mới của S17) | 186 ✔ (184 + 2 KT2) |
| `pnpm e2e` (giao diện)                                                       | 15 ✔                |
| typecheck · lint · dependency-cruiser                                        | ✔                   |

## 2. Kịch bản xuyên module (2 chi nhánh, 2 ngày giả lập)

"Hôm qua" = hóa đơn ghi qua bộ ghi sổ với giờ bán hôm qua (API online luôn lấy giờ máy chủ). Các bước ở CN1, tồn ban đầu
A 100 × 12.000, B 50 × 30.000; CN2 A 20 × 13.000:

1. Hôm qua: Y1 = A × 5 (100.000 tiền mặt).
2. Hôm nay: H1 khách lẻ A×3 + B×1 = 110.000 (tiền mặt 60.000 + chuyển khoản 50.000); H2 khách Lan B×2 = 100.000, trả 40.000 → nợ 60.000.
3. Trả 1 phần H1 (A×1, hoàn 20.000); đổi hàng trên H1 (trả A×1, lấy B×1, khách trả thêm 30.000).
4. Hủy Y1 hôm nay; sửa H3 (A×1 → A×2, mã `.01`).
5. Chuyển A×4 sang CN2 (nhận đủ); chuyển A×2 bị CN2 báo lệch (đang chuyển, chặn nhận).
6. Kiểm kho B đếm 44 (tồn lúc đếm 46), bán xen ngang B×1, hoàn thành → tồn 43.
7. Máy bán: mở ca 200.000, bán A×1 tiền mặt, kết ca 220.000 → lệch 0.

So với số tính tay — **tất cả khớp**:

| Đối chiếu                                          | Tính tay                                                 | Hệ thống           |
| -------------------------------------------------- | -------------------------------------------------------- | ------------------ |
| Cuối ngày hôm qua (trước / sau khi hủy Y1 hôm nay) | không đổi                                                | không đổi ✔        |
| Doanh thu hôm nay                                  | 110+100+50+20−20+40+50+20−100 = 270.000                  | 270.000 ✔          |
| Số hóa đơn (7 lập − 2 hủy) · trả hàng              | 5 · 40.000 / 2 phiếu                                     | ✔                  |
| Doanh thu thuần · khách nợ thêm                    | 230.000 · 60.000                                         | ✔                  |
| Giá vốn hàng bán                                   | A thuần −1 × 12.000 + B 5 × 30.000 = 138.000             | ✔                  |
| Thu bán hàng theo phương thức                      | tiền mặt 160.000 · chuyển khoản 50.000                   | ✔                  |
| Sổ quỹ hôm nay (thu / chi / còn)                   | 210.000 / 40.000 / 170.000                               | ✔                  |
| Danh sách chứng từ trong ngày                      | Σ dòng = tổng hợp; Y1 = 1 dòng hủy −100.000              | ✔                  |
| Theo hàng: A bán / trả · B bán                     | 1 / 2 · 5                                                | ✔                  |
| Tồn CN1 A · B · CN2 A                              | 90 · 43 · 24                                             | ✔ (thẻ kho Σ = 90) |
| Giá vốn CN1 A · B                                  | 12.000 (giá trị 1.080.000) · 30.000 (1.290.000)          | ✔                  |
| Giá vốn CN2 A                                      | (20 × 13.000 + 4 × 12.000) / 24 = 12.833,333333          | ✔                  |
| Công nợ khách Lan                                  | 60.000                                                   | ✔                  |
| Chứng từ đã hủy                                    | Y1 (ngày gốc hôm qua, hủy hôm nay), H3 (thay bằng H3.01) | ✔                  |
| Tổng quan                                          | hôm nay = cuối ngày; cảnh báo phiếu chuyển báo lệch      | ✔                  |
| Kết ca                                             | dự kiến 220.000, lệch 0                                  | ✔                  |

## 3. Đồng thời

5 máy bán (mỗi máy 4 cái) + 1 phiếu kiểm kho (thừa 1) + 1 phiếu chuyển (3 cái) **cùng lúc** trên 1 hàng tồn 20:
không có lỗi máy chủ, không treo; lệnh thiếu hàng bị chặn bằng `STOCK_INSUFFICIENT`; kiểm kho luôn qua; tồn cuối = 20 + 1 − Σ đã xuất
thành công, không âm; bất biến xanh. Chạy lại 5 lần liên tiếp — đều xanh.

## 4. Đối chiếu hợp đồng / API

So danh sách route thật (`openapi.json`) với `02-api-gd1.md`:

- Route có trong tài liệu nhưng **chưa có** — đều đúng kế hoạch: `sync/offline-invoices`, `sync/offline-issues`,
  `inventory/negative-alerts` (S19); `reports/inventory-movement` (GĐ2).
- **Chưa làm, cần lưu ý:**
  1. `POST /price-books/:id/items/import` và `GET /price-books/export` (nhập / xuất Excel bảng giá) — tài liệu ghi "S17 cùng xuất Excel
     báo cáo" nhưng S17 chỉ làm xuất Excel trên bảng báo cáo. → Đề xuất làm kèm S22 (chuyển dữ liệu từ KiotViet cần nhập bảng giá).
  2. `GET /admin/invariants/last-run`, `POST /admin/invariants/run` (chạy bộ kiểm bất biến trên dữ liệu thật) — đề xuất làm ở S18
     (bất biến 9 chạy mỗi đêm) / S21 (giám sát).
- Route có trong code nhưng tài liệu ghi gộp (ví dụ `GET · PUT · DELETE /brands, /:id`) — không lệch.

## 5. Ghi nhận (không phải lỗi)

- Ô "Chứng từ hủy hôm nay" ở Tổng quan / Cuối ngày **chỉ đếm hủy thật**; sửa chứng từ (hủy + lập mới) không đếm (bộ ghi sổ
  `countCancelled: false`), nhưng báo cáo "Chứng từ đã hủy" vẫn liệt kê bản cũ kèm cột "Thay bằng". Giữ như vậy; nếu chủ dự án muốn đếm
  cả sửa thì đổi 1 dòng.
- Đổi hàng ghi **2 phiếu**: phiếu chi hoàn tiền trả hàng + phiếu thu đủ tiền hóa đơn mới (không bù trừ thành 1 phiếu). Sổ quỹ và kết ca
  vẫn đúng (thu − chi = số khách trả thêm).
- Giá vốn lưu 6 số lẻ (`12.833,333333`), giá trị kho 4 số lẻ — đúng quy chuẩn.

## 6. Lỗi tìm thấy

- Không có lỗi trong phạm vi kịch bản. KT1 đã bỏ qua (chủ dự án cho làm tiếp lát 2) nên không có lỗi cũ cần kiểm lại.

## 7. Chưa kiểm trong bản gọn

- Nhiều ngày liên tiếp có đóng sổ kỳ (khóa sổ) — để KT3 cùng tính lại giá vốn.
- Máy bán offline — S19 / KT3.
