# Thẻ tính năng: bán hàng

### T001 Màn hình bán hàng: bố cục, bán nhanh / bán thường

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: máy bán mở `/` sau khi vào bằng vé từ trang quản lý hoặc đăng nhập
Đường đi: apps/pos Sell.tsx -> tải danh mục đồng bộ -> giỏ hàng trong IndexedDB
Quy tắc: R01 hai chế độ bán nhanh / bán thường nhớ theo máy; R02 con trỏ đứng ở ô tìm hàng khi mở
Trạng thái: trống · có giỏ · đang đồng bộ · mất mạng (bán offline) · chưa mở ca khi chi nhánh bắt buộc ca
Tác động: không ghi CSDL cho tới khi thanh toán; nhớ chế độ ở localStorage
Ví dụ: mở máy bán lúc 08:00 với 0 hóa đơn -> 1 tab trống, ô tìm hàng đang focus
Bằng chứng: OBSERVED sổ đối chiếu mục P1 (KV-001…KV-005) · OBSERVED apps/pos/src/Sell.tsx

### T002 Tìm hàng theo tên / mã / mã vạch, không dấu, hiện tồn và giá

Ưu tiên: must · mục API094
Kích hoạt: gõ ở ô tìm hàng (F3) hoặc máy quét mã vạch
Đường đi: ô tìm -> `hangKhop` trên danh mục đã đồng bộ (máy bán) / GET /catalog/lookup (trang quản lý) -> thêm dòng
Quy tắc: R01 khớp không dấu, nhiều từ, theo tên / mã / mã vạch; R02 mã vạch khớp đúng thì thêm thẳng vào giỏ; R03 gợi ý hiện tồn và giá bán
Trạng thái: trống · có gợi ý · không thấy hàng · hết tồn (báo theo thiết lập bán âm)
Tác động: không ghi CSDL
Ví dụ: gõ `nuoc suoi 500` khớp 'Nước suối 500ml'; quét 8931111111111 thêm 1 dòng SL 1
Bằng chứng: OBSERVED sổ đối chiếu mục P2 · OBSERVED packages/domain-core/test/search.test.ts · OBSERVED apps/api/src/modules/catalog/search-sql.ts

### T003 Giỏ hàng: sửa SL, đổi đơn vị, sửa giá, giảm giá dòng, ghi chú

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: bấm vào dòng trong giỏ, phím mũi tên, +/-
Đường đi: CartLine -> `computeInvoice` (domain-core) tính lại ngay trên máy
Quy tắc: R01 thành tiền dòng = làm tròn(đơn giá × SL) rồi mới trừ giảm giá dòng; R02 giảm giá tay cần quyền `sales.discount.limit`; R03 đổi đơn vị lấy giá của đơn vị đó
Trạng thái: trống · có dòng · vượt hạn mức giảm giá (chặn) · không có quyền sửa giá
Tác động: không ghi CSDL; hóa đơn có giảm giá tay báo Chủ cửa hàng khi lưu
Ví dụ: 3 × 12.500 = 37.500; giảm 5% dòng = 1.875 -> còn 35.625; SL 0,5 × 7.300 = 3.650
Bằng chứng: OBSERVED sổ đối chiếu mục P3 · OBSERVED packages/domain-core/test/invoice.test.ts · OBSERVED CLAUDE.md mục 3 (làm tròn dòng trước)

### T004 Tìm / thêm khách hàng tại quầy

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: F4 ở màn bán hoặc bấm ô khách hàng
Đường đi: CustomerDialog -> GET /partners/customers (tìm) / POST /partners/customers (thêm) -> gắn vào hóa đơn
Quy tắc: R01 khách riêng từng chi nhánh, SĐT không trùng trong chi nhánh (QĐ-09); R02 khách lẻ không ghi nợ, không điểm (QĐ-13)
Trạng thái: trống · có gợi ý · SĐT trùng (báo lỗi) · mất mạng (chỉ khách đã đồng bộ)
Tác động: bảng customers thêm 1 dòng khi tạo mới; nhật ký thao tác
Ví dụ: SĐT 0901234567 đã có ở chi nhánh 1 -> thêm lần 2 bị chặn; cùng số ở chi nhánh 2 thêm được
Bằng chứng: OBSERVED sổ đối chiếu mục P4 · OBSERVED apps/api/test/customers.int.test.ts · ASSUMED(D2) QĐ-09

### T005 Thanh toán: nhiều phương thức, tiền thừa, ghi nợ

Ưu tiên: must · mục API214 API215 API216 API217 API218 API219 và 7 mục khác
Kích hoạt: F9 hoặc nút Thanh toán ở màn bán
Đường đi: PayDialog -> POST /sales/invoices (Idempotency-Key = id hóa đơn) -> bộ ghi sổ: invoices, invoice_lines, invoice_payments, thẻ kho, sổ quỹ, công nợ (một giao dịch)
Quy tắc: R01 tổng = Σ thành tiền dòng − giảm giá HĐ + thu khác, VNĐ nguyên đồng; R02 online cấm bán âm kho trừ khi bật `allow_negative_stock`; R03 khách lẻ phải trả đủ; R04 gửi lại cùng khóa trả kết quả cũ
Trạng thái: đang xử lý · thành công -> in · thiếu tồn · vượt hạn mức nợ · không có quyền bán nợ · mất mạng -> hóa đơn offline
Tác động: tồn −SL theo đơn vị cơ bản · sổ quỹ +tiền thu · nợ khách +còn nợ · doanh thu ngày · in hóa đơn
Ví dụ: 3×12.500 + 1×7.300 − 5% HĐ (2.240) = 42.560; khách đưa 50.000 -> thừa 7.440; bấm 2 lần chỉ có 1 hóa đơn
Bằng chứng: OBSERVED sổ đối chiếu mục P5 · OBSERVED apps/api/test/sales.int.test.ts · ASSUMED(D2) QĐ-03, QĐ-13

### T006 Phím tắt màn bán hàng

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: phím F1…F12, Enter, mũi tên ở màn bán
Đường đi: Sell.tsx bắt phím toàn màn -> lệnh tương ứng
Quy tắc: R01 F3 tìm hàng, F4 khách, F9 thanh toán, F1 hóa đơn mới; R02 Enter ở ô khách đưa = xác nhận
Trạng thái: mặc định · hộp thoại đang mở (phím thuộc hộp thoại)
Tác động: không ghi CSDL
Ví dụ: bán 1 hóa đơn 3 món bằng bàn phím: F3, gõ, Enter × 3, F9, Enter = 9 lần phím
Bằng chứng: OBSERVED sổ đối chiếu mục P6 · OBSERVED apps/pos/src/Sell.tsx

### T007 Nhiều hóa đơn cùng lúc, giữ khi tải lại

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: nút + tab hóa đơn hoặc F1
Đường đi: cart.ts lưu mọi tab vào IndexedDB của máy
Quy tắc: R01 tối đa nhiều tab, mỗi tab 1 giỏ riêng; R02 tải lại trang giữ nguyên các tab
Trạng thái: 1 tab trống · nhiều tab · sau tải lại
Tác động: không ghi CSDL máy chủ
Ví dụ: mở 3 tab, tab 2 có 2 món, tải lại trang -> vẫn 3 tab, tab 2 còn 2 món
Bằng chứng: OBSERVED sổ đối chiếu mục P7 · OBSERVED apps/pos/src/cart.ts

### T008 Giảm giá cả hóa đơn, thu khác

Ưu tiên: must · mục API229 API230 API231 TB046 TB110
Kích hoạt: ô Giảm giá và Thu khác trong hộp thanh toán
Đường đi: PayDialog -> `computeInvoice` phân bổ giảm giá HĐ xuống dòng -> lưu invoice_surcharges
Quy tắc: R01 giảm giá HĐ theo đ hoặc %, phân bổ xuống dòng, phần dư dồn vào dòng cuối có giá trị > 0; R02 thu khác cộng vào tổng, không vào doanh thu hàng
Trạng thái: không giảm · giảm đ · giảm % · vượt hạn mức (chặn) · không quyền
Tác động: invoices.discount, invoice_lines.allocated_doc_discount, invoice_surcharges; báo Chủ cửa hàng khi giảm tay
Ví dụ: tổng hàng 100.000 (3 dòng 33.333 / 33.333 / 33.334), giảm 10.000 -> phân bổ 3.333 / 3.333 / 3.334
Bằng chứng: OBSERVED sổ đối chiếu mục P8 · OBSERVED apps/api/test/cr057-ban-hang.int.test.ts · OBSERVED CLAUDE.md mục 3 (phân bổ)

### T009 Chọn bảng giá, người bán, kênh bán, ghi chú hóa đơn

Ưu tiên: must · mục API105 API232 API233 API240 TB092 TB123
Kích hoạt: ô chọn bảng giá, người bán, kênh bán, ghi chú trên hóa đơn
Đường đi: Sell.tsx -> gửi kèm lệnh hóa đơn; sửa sau bằng PUT /sales/invoices/:id/info
Quy tắc: R01 ưu tiên bảng giá vừa dùng theo người dùng + máy (QĐ-07); R02 đổi bảng giá cần quyền `sales.price_book.change`; R03 sửa người bán / kênh / ghi chú không ghi sổ, có nhật ký
Trạng thái: mặc định bảng giá chung · bảng giá hết hạn (ẩn) · không quyền đổi
Tác động: invoices.price_book_id, sold_by, sale_channel_id, note; user_device_prefs
Ví dụ: bảng giá Sỉ: hàng A 11.000 thay 12.500 -> 3 × 11.000 = 33.000
Bằng chứng: OBSERVED sổ đối chiếu mục P9 · OBSERVED apps/api/test/invoices-v5.int.test.ts · ASSUMED(D2) QĐ-07

### T010 In hóa đơn K80 / K57 / A4, in lại

Ưu tiên: must · mục IO01
Kích hoạt: tự in sau thanh toán; nút In lại ở chi tiết hóa đơn
Đường đi: `invoicePrintData` -> mẫu in đang dùng của chi nhánh (GET /platform/print-templates/resolve) -> khung in sandbox
Quy tắc: R01 mẫu K80 mặc định, có K57, A4; R02 in lại ghi chữ (IN LẠI), cần quyền `sales.invoice.reprint`; R03 mất mạng dùng mẫu gốc
Trạng thái: in lần đầu · in lại · phiếu tạm tính · mất mạng
Tác động: không ghi CSDL
Ví dụ: hóa đơn 42.560 đ in dòng 'Bằng chữ: Bốn mươi hai nghìn năm trăm sáu mươi đồng'
Bằng chứng: OBSERVED sổ đối chiếu mục P10 · OBSERVED packages/ui/test/print.test.ts

### T011 Trả hàng / đổi hàng

Ưu tiên: must · mục RT27 RT29 API224 API225 API226 API227 và 6 mục khác
Kích hoạt: nút Trả hàng ở hóa đơn, `/returns/new`, hoặc màn trả ở máy bán
Đường đi: form trả -> POST /sales/returns -> bộ ghi sổ: sales_returns, thẻ kho nhập lại, sổ quỹ chi, giảm nợ (một giao dịch)
Quy tắc: R01 SL trả ≤ SL đã mua − đã trả; R02 khách còn nợ thì trừ nợ trước, phần còn lại mới chi tiền; R03 phần trả bằng điểm / voucher không hoàn ra tiền; R04 trả không theo hóa đơn cần quyền riêng
Trạng thái: trống · chọn dòng · vượt số được trả (chặn) · thành công · hóa đơn còn phiếu trả không hủy được
Tác động: tồn +SL · sổ quỹ −tiền hoàn · nợ khách giảm · điểm bị trừ theo dòng
Ví dụ: mua 3 × 20.000 đã trả 20.000 (nợ 40.000); trả 1 món 20.000 -> nợ còn 20.000, chi tiền 0
Bằng chứng: OBSERVED sổ đối chiếu mục P11, D2 · OBSERVED apps/api/test/returns.int.test.ts

### T012 Mở ca, kết ca, bàn giao ca

Ưu tiên: must · mục RT28 API234 API235 API236 API237 API238 và 5 mục khác
Kích hoạt: nút ca ở máy bán (chỉ hiện khi chi nhánh bật ca hoặc đang có ca mở)
Đường đi: ShiftPanel -> POST /sales/shifts (mở) / kết ca -> shifts, shift_cash_counts, shift_totals
Quy tắc: R01 `shift_required` mặc định tắt; R02 kết ca lệch tiền khác 0 bắt buộc lý do đủ dài; R03 lệch vượt ngưỡng đánh dấu cần quản lý xác nhận
Trạng thái: chưa mở ca · đang mở · đã kết · lệch tiền
Tác động: in phiếu bàn giao ca K80; thông báo quản lý khi lệch
Ví dụ: đầu ca 500.000, bán tiền mặt 1.200.000, đếm 1.690.000 -> lệch −10.000, phải ghi lý do
Bằng chứng: OBSERVED sổ đối chiếu mục P12 · OBSERVED apps/api/test/shifts.int.test.ts

### T013 Chuyển trang quản lý sang bán hàng, đổi chi nhánh, máy bán

Ưu tiên: must · mục API005 API006 API007 API046 API047 API048 và 2 mục khác
Kích hoạt: nút Bán hàng ở trang quản lý; đổi chi nhánh ở máy bán
Đường đi: POST /auth/handoff (vé 60 giây) -> máy bán POST /auth/handoff/exchange -> phiên máy bán; máy tìm theo installId
Quy tắc: R01 vé dùng 1 lần, hết hạn sau 60 giây, không dùng làm token; R02 đổi chi nhánh = phiên mới, còn hóa đơn offline chờ gửi thì gửi xong mới đổi
Trạng thái: đang chuyển · vé hết hạn · vé đã dùng · còn hóa đơn chờ gửi
Tác động: sessions, devices, used_handoff_tickets
Ví dụ: vé tạo 10:00:00 đổi lúc 10:00:59 được, 10:01:01 bị từ chối; đổi vé lần 2 bị từ chối
Bằng chứng: OBSERVED sổ đối chiếu mục P13 · OBSERVED apps/api/test/kv01-pos-session.int.test.ts

### T014 Bán khi mất mạng, đồng bộ sau

Ưu tiên: should · mục RT19 RT20 API302 API303 API304 API305 và 7 mục khác
Kích hoạt: máy bán mất mạng khi đang bán
Đường đi: hóa đơn vào hàng đợi `db.queue` -> có mạng: POST /sync/offline-invoices theo deviceSeq -> bộ ghi sổ
Quy tắc: R01 mã `HDO-<mã máy>-<số>` (QĐ-08); R02 máy chủ không tính lại tiền, chỉ kiểm và gắn cờ; R03 được làm âm kho + cảnh báo; R04 hóa đơn hỏng vào danh sách lỗi, không chặn hóa đơn sau
Trạng thái: đang offline · đang gửi · đã gửi · cần xem · lỗi
Tác động: offline_invoice_issues, cảnh báo bán âm kho, thông báo Chủ cửa hàng khi vượt quyền
Ví dụ: bán 5 hóa đơn offline, hóa đơn 3 sai giá gốc -> 4 hóa đơn ghi sổ, 1 vào 'cần xem' lý do BASE_PRICE_UNKNOWN
Bằng chứng: OBSERVED sổ đối chiếu mục P14 (bỏ qua thử trên dữ liệu thật) · OBSERVED apps/api/test/s19-offline.int.test.ts · ASSUMED(D2) QĐ-03, QĐ-08

### T015 Đặt hàng và đặt cọc

Ưu tiên: should · mục RT26 API241 API242 API243 API244 API245 và 4 mục khác
Kích hoạt: `/orders` nút + Đặt hàng; máy bán mở phiếu đặt để giao
Đường đi: form -> POST /sales/orders -> orders, order_lines + phiếu thu cọc; hóa đơn có orderId trừ cọc bằng thanh toán DEPOSIT
Quy tắc: R01 cọc tự trừ vào hóa đơn đầu tiên tạo từ đơn (QĐ-06); R02 giao vượt số còn lại bị chặn; R03 hủy = đảo phiếu thu cọc tại ngày hủy, chặn khi đã giao; R04 khách lẻ không đặt cọc
Trạng thái: đang xử lý · đang giao · hoàn thành · đã hủy
Tác động: sổ quỹ +cọc · order_lines.delivered_qty · in phiếu đặt hàng (mẫu DH)
Ví dụ: đặt 10 món tổng 90.000 cọc 30.000; giao 4 món: hóa đơn 36.000 trừ cọc 30.000, khách trả 6.000
Bằng chứng: OBSERVED sổ đối chiếu mục P15, D6 · OBSERVED apps/api/test/orders.int.test.ts · ASSUMED(D2) QĐ-06

### T051 Khuyến mại, voucher

Ưu tiên: should · mục RT06 RT07 API202 API203 API204 API205 và 11 mục khác
Kích hoạt: menu Khuyến mại, Voucher
Đường đi: PromotionsPage -> /promotions; máy bán và máy chủ cùng tính bằng `applyPromotions`
Quy tắc: R01 khuyến mại = giảm giá dòng / hóa đơn / dòng tặng giảm 100%; R02 máy chủ bỏ khuyến mại gửi lên và áp lại (online); R03 voucher dùng 1 lần, không qua quỹ
Trạng thái: đang chạy · hết hạn · voucher đã dùng
Tác động: promotions, vouchers (đánh dấu đã dùng trong giao dịch ghi sổ)
Ví dụ: mua 2 tặng 1: 3 × 10.000, dòng tặng giảm 100% -> tổng 20.000
Bằng chứng: OBSERVED sổ đối chiếu mục P8 · OBSERVED packages/domain-core/test/promotions.test.ts

### T052 Tích điểm

Ưu tiên: should · mục TB061
Kích hoạt: thanh toán bằng điểm ở hộp thanh toán; tự cộng điểm khi bán
Đường đi: `earnPoints` (domain-core) -> bộ ghi sổ ghi point_ledger
Quy tắc: R01 khách lẻ không có điểm; R02 đủ điểm kiểm sau khi khóa; R03 trả hàng trừ điểm theo dòng
Trạng thái: chưa có điểm · có điểm · không đủ điểm (chặn)
Tác động: point_ledger; thanh toán POINTS không qua quỹ
Ví dụ: tỷ lệ 10.000 đ = 1 điểm: hóa đơn 42.560 -> 4 điểm; trả 1 dòng 12.500 -> trừ 1 điểm
Bằng chứng: OBSERVED sổ đối chiếu mục P5 · OBSERVED packages/domain-core/test/loyalty.test.ts
