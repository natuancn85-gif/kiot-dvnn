# Thẻ tính năng: báo cáo

### T041 Báo cáo cuối ngày

Ưu tiên: must · mục RT11 API302
Kích hoạt: menu Báo cáo -> Cuối ngày
Đường đi: EndOfDayPage -> GET /reports/end-of-day (view = summary, sales, products, cash)
Quy tắc: R01 4 góc nhìn: tổng hợp, bán hàng, hàng hóa, thu chi; R02 thiếu quyền xem của người khác thì chỉ thấy của mình; R03 chứng từ hủy ghi âm ở ngày hủy
Trạng thái: trống · có số liệu · chỉ của tôi
Tác động: không ghi CSDL; có nút In
Ví dụ: ngày 20: 3 hóa đơn 80.000, hủy 1 hóa đơn 20.000 -> doanh thu 60.000, 2 hóa đơn
Bằng chứng: OBSERVED sổ đối chiếu mục G1 (KV-064) · OBSERVED apps/api/test/reports.int.test.ts

### T042 Báo cáo bán hàng, lợi nhuận

Ưu tiên: must · mục RT12 RT14 API304 API306 TB023 TB024 và 1 mục khác
Kích hoạt: menu Báo cáo -> Bán hàng, Lợi nhuận
Đường đi: SalesReportPage -> GET /reports/sales (groupBy = day, branch, product, category, staff, channel), /reports/profit
Quy tắc: R01 doanh thu thuần = doanh thu − giá trị trả; R02 lợi nhuận gộp = thuần − giá vốn, chỉ khi có `cost.view` ở mọi chi nhánh trong phạm vi; R03 tối đa 1 năm mỗi lần xem
Trạng thái: trống · có số liệu · đang tính lại giá vốn · không quyền giá vốn
Tác động: không ghi CSDL; xuất Excel
Ví dụ: doanh thu 80.000, trả 20.000, giá vốn 33.000 -> thuần 60.000, lợi nhuận gộp 27.000
Bằng chứng: OBSERVED sổ đối chiếu mục G2 (KV-065) · OBSERVED apps/api/test/reports.int.test.ts

### T043 Báo cáo hàng hóa: xuất nhập tồn, giá trị kho, xuất hủy

Ưu tiên: should · mục RT13 RT17 API242 API243 API305 TB050
Kích hoạt: menu Báo cáo -> Hàng hóa
Đường đi: StockMovementReportPage -> GET /reports/stock-movement; góc nhìn theo đối tác GET /reports/partner-products
Quy tắc: R01 tồn cuối = tồn đầu + nhập − xuất; R02 giá trị chỉ khi có `cost.view`; R03 xuất hủy tách theo loại chứng từ
Trạng thái: trống · có số liệu · không quyền giá trị
Tác động: không ghi CSDL; xuất Excel
Ví dụ: tồn đầu 10, nhập 10, xuất 5 -> tồn cuối 15; xuất hủy 2 × 11.000 = 22.000
Bằng chứng: OBSERVED sổ đối chiếu mục G3 (KV-066) · OBSERVED apps/api/test/kv067-bao-cao-khach-ncc.int.test.ts

### T044 Báo cáo khách hàng, nhà cung cấp

Ưu tiên: should · mục RT09 RT10 API308 API309 API310 API311
Kích hoạt: menu Báo cáo -> Khách hàng, Nhà cung cấp
Đường đi: PartnerReportPage -> GET /reports/customer-sales, supplier-purchases, partner-debt, partner-products
Quy tắc: R01 nợ cuối kỳ = nợ đầu kỳ + ghi nợ − ghi có; R02 tổng tiền hàng − giảm giá HĐ = doanh thu; R03 giá nhập chỉ hiện khi có quyền xem giá nhập ở mọi chi nhánh trong phạm vi
Trạng thái: trống · có số liệu · ẩn giá nhập · chỉ của tôi
Tác động: không ghi CSDL; xuất Excel
Ví dụ: khách mua 60.000 trả 20.000 -> nợ đầu 0, ghi nợ 60.000, ghi có 20.000, nợ cuối 40.000
Bằng chứng: OBSERVED sổ đối chiếu mục G4 (KV-067), xem trực tiếp 20/12/2026 · OBSERVED apps/api/test/kv067-bao-cao-khach-ncc.int.test.ts
