# Thẻ tính năng: giao dịch

### T030 Danh sách hóa đơn: lọc, chi tiết, in lại, hủy, sao chép

Ưu tiên: must · mục RT25
Kích hoạt: menu Hóa đơn `/invoices`
Đường đi: InvoicesPage -> GET /sales/invoices (lọc nhiều chi nhánh, tìm theo tham số q) -> chi tiết, In lại, Hủy, Sao chép, Trả hàng
Quy tắc: R01 hủy = ghi đảo tại ngày hủy; R02 hủy mặc định chỉ Chủ cửa hàng, người khác cần quyền theo ca / 7 ngày / mọi lúc; R03 còn phiếu trả thì không hủy; R04 không xem được hóa đơn của nhân viên khác nếu thiếu quyền
Trạng thái: trống · có dữ liệu · đã hủy · không quyền
Tác động: hủy: thẻ kho, sổ quỹ, công nợ ghi ngược ở ngày hủy; thông báo `doc.cancelled`
Ví dụ: hóa đơn 60.000 ngày 18 hủy ngày 20 -> báo cáo ngày 18 giữ 60.000, ngày 20 ghi −60.000
Bằng chứng: OBSERVED sổ đối chiếu mục D1 · OBSERVED apps/api/test/invoices-v5.int.test.ts · ASSUMED(D2) QĐ-11

### T031 Nhập hàng: lập phiếu, chi phí, trả tiền NCC

Ưu tiên: must · mục RT22 RT23 RT24 API178 API184 API185 và 23 mục khác
Kích hoạt: menu Nhập hàng -> + Nhập hàng
Đường đi: ReceiptEditorPage -> POST /purchasing/purchase-receipts (tạm / hoàn thành) -> bộ ghi sổ: tồn, giá vốn, nợ NCC, sổ quỹ
Quy tắc: R01 giá vốn bình quân di động sau mỗi lần nhập; R02 chi phí nhập phân bổ vào giá trị hàng; R03 trả thiếu thì ghi nợ NCC; R04 phiếu tối đa 1.000 dòng
Trạng thái: phiếu tạm · hoàn thành · đã hủy · còn phiếu trả (không hủy)
Tác động: tồn +SL · branch_costs · nợ NCC +còn thiếu · sổ quỹ −tiền trả · in phiếu nhập
Ví dụ: nhập 10 × 12.000 = 120.000, trả 0 -> nợ NCC 120.000; tồn cũ 10 giá vốn 10.000 -> giá vốn mới 11.000
Bằng chứng: OBSERVED sổ đối chiếu mục D3 · OBSERVED apps/api/test/purchasing.int.test.ts · ASSUMED(D2) QĐ-01

### T032 Trả hàng nhập

Ưu tiên: must · mục RT31 RT32 API179 API180 API181 API182 và 4 mục khác
Kích hoạt: menu Trả hàng nhập -> + Trả hàng nhập
Đường đi: form -> POST /purchasing/purchase-returns -> bộ ghi sổ: trừ tồn, giảm nợ NCC / thu tiền
Quy tắc: R01 SL trả ≤ SL còn của phiếu nhập; R02 giá trả không vượt trần giá nhập; R03 tồn không đủ bị chặn
Trạng thái: đang lập · hoàn thành · đã hủy
Tác động: tồn −SL · nợ NCC giảm · chênh lệch giá vào giá vốn
Ví dụ: trả 2 × 12.000 = 24.000 -> nợ NCC 120.000 còn 96.000, tồn 20 còn 18
Bằng chứng: OBSERVED sổ đối chiếu mục D4 · OBSERVED apps/api/test/purchasing.int.test.ts

### T033 Chuyển hàng giữa chi nhánh

Ưu tiên: must · mục RT43 RT44 RT45 API251 API252 API253 và 13 mục khác
Kích hoạt: menu Chuyển hàng `/transfers`
Đường đi: chi nhánh gửi lập phiếu -> xuất -> chi nhánh nhận xác nhận -> bộ ghi sổ hai đầu
Quy tắc: R01 nhận đúng số trên phiếu, lệch thì Báo lệch và xử lý bằng chứng từ (QĐ-04); R02 hàng chuyển theo giá vốn chi nhánh gửi; R03 tồn không đủ bị chặn
Trạng thái: phiếu tạm · đang chuyển · đã nhận · báo lệch · đã hủy
Tác động: tồn gửi −SL, tồn nhận +SL, giá vốn chi nhánh nhận tính lại
Ví dụ: chuyển 5 món giá vốn 11.000; nơi nhận tồn 5 giá 9.000 -> giá vốn mới 10.000
Bằng chứng: OBSERVED sổ đối chiếu mục D5 · OBSERVED apps/api/test/transfers.int.test.ts · ASSUMED(D2) QĐ-04
