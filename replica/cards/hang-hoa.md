# Thẻ tính năng: hàng hóa

### T020 Danh sách hàng hóa: cột, bộ lọc, tìm, tổng tồn

Ưu tiên: must · mục RT01 API077 API078 API079 API080 API081 và 15 mục khác
Kích hoạt: menu Hàng hóa -> `/products`
Đường đi: ProductsPage -> GET /catalog/products (lọc, tìm `productMatchSql`, tổng tồn `StockQuery.sumOnHand`)
Quy tắc: R01 mặc định chỉ hiện hàng đang kinh doanh ở chi nhánh đang xem; R02 tìm không dấu nhiều từ; R03 giá vốn chỉ trả khi có `cost.view`
Trạng thái: trống · có dữ liệu · đang lọc · không quyền giá vốn
Tác động: không ghi CSDL
Ví dụ: 1.596 hàng toàn chuỗi, chi nhánh A kinh doanh 1.533 -> danh sách mặc định 1.533 dòng
Bằng chứng: OBSERVED sổ đối chiếu mục C1 (KV-057) · OBSERVED apps/api/test/kv057-hang-theo-chi-nhanh.int.test.ts

### T021 Thêm / sửa hàng: đơn vị, thuộc tính, ảnh, vị trí

Ưu tiên: must · mục API090 TB074
Kích hoạt: nút + Thêm hàng, hoặc bấm 1 hàng -> Sửa
Đường đi: form -> POST / PUT /catalog/products -> products, product_barcodes, product_attributes, product_images (một giao dịch, khóa `lockFamily`)
Quy tắc: R01 mã hàng không trùng, trống thì tự sinh; R02 đơn vị quy đổi có hệ số > 0; R03 hàng đang trong combo không xóa được
Trạng thái: trống · đang lưu · trùng mã / mã vạch (báo lỗi) · không quyền
Tác động: nhật ký thao tác có trước / sau; đồng bộ xuống máy bán (txid)
Ví dụ: hàng Lon giá 12.000, thêm đơn vị Thùng hệ số 24 giá 280.000 -> bán 1 thùng trừ 24 lon
Bằng chứng: OBSERVED sổ đối chiếu mục C2 · OBSERVED apps/api/test/catalog.int.test.ts

### T022 Chi tiết hàng: tồn theo chi nhánh, thẻ kho

Ưu tiên: must · mục RT31 RT32 API256 API257 API258 API259 và 3 mục khác
Kích hoạt: bấm 1 hàng -> tab Tồn kho / Thẻ kho; menu Tồn kho
Đường đi: GET /inventory/stock, /inventory/stock-card -> đọc sổ kho qua StockQuery
Quy tắc: R01 tồn theo kho, giá vốn bình quân theo hàng × chi nhánh (QĐ-01); R02 thẻ kho cần `inventory.stock.view` ở chi nhánh của kho; R03 giá giao dịch phiếu nhập theo quyền xem giá nhập
Trạng thái: trống · có phát sinh · không quyền
Tác động: không ghi CSDL
Ví dụ: tồn 10 giá vốn 10.000, nhập 10 giá 12.000 -> giá vốn 11.000; bán 3 -> tồn 17
Bằng chứng: OBSERVED sổ đối chiếu mục C3 · OBSERVED apps/api/test/inventory.int.test.ts · ASSUMED(D2) QĐ-01

### T023 Nhập / xuất Excel hàng hóa

Ưu tiên: should · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: nút Nhập file / Xuất file ở danh sách hàng
Đường đi: POST /catalog/products/import (file .xlsx, kiểm `assertXlsxSafe`) -> tạo / sửa hàng trong 1 giao dịch
Quy tắc: R01 file có lỗi thì không ghi dòng nào; R02 trùng mã khác tên: dừng hoặc thay tên; R03 chọn không cập nhật mô tả thì giữ mô tả cũ; R04 tồn đầu nhập bằng phiếu kiểm kho, không qua file
Trạng thái: chưa chọn file · đang nhập · có lỗi theo dòng · thành công
Tác động: products và bảng con; nhật ký `product_import`
Ví dụ: file 5.000 dòng có 3 dòng trùng mã khác tên + chế độ dừng -> 0 dòng được ghi, báo 3 lỗi
Bằng chứng: OBSERVED sổ đối chiếu mục C4 (KV-054) · OBSERVED apps/api/test/catalog.int.test.ts · ASSUMED(D2) tồn chỉ đổi qua chứng từ

### T024 Thiết lập giá, bảng giá

Ưu tiên: should · mục RT02 API095 API096 API097 API098 API099 và 9 mục khác
Kích hoạt: menu Thiết lập giá `/price-books`
Đường đi: GET / PUT /catalog/price-books -> price_books, price_book_items, price_history
Quy tắc: R01 bảng giá có phạm vi chi nhánh, thời hạn; R02 giá theo công thức từ giá chung hoặc bảng khác, có làm tròn; R03 đổi giá bán chung cần quyền ở mọi chi nhánh trong phạm vi
Trạng thái: trống · đang sửa · bảng giá hết hạn · không quyền
Tác động: price_history ghi mỗi lần đổi; đồng bộ xuống máy bán
Ví dụ: giá chung 12.500, bảng Sỉ = giảm 10% làm tròn 100 đ -> 11.300 (11.250 làm tròn lên)
Bằng chứng: OBSERVED sổ đối chiếu mục C5 · OBSERVED packages/domain-core/test/lots-prices.test.ts

### T025 In tem mã vạch

Ưu tiên: should · mục IO13
Kích hoạt: chọn hàng ở danh sách -> In tem
Đường đi: LabelPrintDialog -> `labelSheetHtml` theo khổ giấy -> khung in sandbox
Quy tắc: R01 6 khổ: mẫu của cửa hàng, cuộn 1 / 2 / 3 tem, A4 65, A4 12; R02 chọn in mã vạch, giá, đơn vị, tên cửa hàng; R03 nhớ khổ lần trước
Trạng thái: chưa chọn hàng · xem trước · in
Tác động: không ghi CSDL; nhớ `k.label.paper`
Ví dụ: 2 hàng × 3 tem trên cuộn 2 tem -> 6 tem thành 3 hàng tem
Bằng chứng: OBSERVED sổ đối chiếu mục C6 (KV-056) · OBSERVED apps/web/src/features/catalog/label-sheet.test.ts

### T026 Nhóm hàng, thương hiệu, vị trí

Ưu tiên: should · mục API066 API067 API068 API069 API070 API071 và 9 mục khác
Kích hoạt: khung lọc bên trái danh sách hàng; form hàng
Đường đi: GET / POST / PUT / DELETE /catalog/categories, brands, shelves
Quy tắc: R01 nhóm hàng nhiều cấp; R02 xóa nhóm / thương hiệu đang có hàng bị chặn; R03 vị trí theo chi nhánh đang làm
Trạng thái: trống · có cây nhóm · đang dùng (không xóa được)
Tác động: categories, brands, shelves, product_shelves; nhật ký
Ví dụ: nhóm Đồ uống > Bia có 12 hàng -> xóa bị chặn, báo còn 12 hàng
Bằng chứng: OBSERVED sổ đối chiếu mục C7 · OBSERVED apps/api/test/ma-danh-muc.int.test.ts

### T027 Kiểm kho

Ưu tiên: must · mục RT33 RT34 API260 API261 API262 API263 và 11 mục khác
Kích hoạt: menu Kiểm kho `/stocktakes`
Đường đi: lập phiếu tạm -> đếm -> hoàn thành -> bộ ghi sổ ghi lệch vào thẻ kho
Quy tắc: R01 lệch = thực tế − tồn lúc đếm (QĐ-05); R02 hàng không có trong phiếu giữ nguyên tồn; R03 hoàn thành cần `inventory.stocktake.complete`
Trạng thái: phiếu tạm · đã cân bằng · đã hủy
Tác động: tồn đổi theo lệch · giá trị lệch theo giá vốn · báo Chủ cửa hàng khi người khác hoàn thành
Ví dụ: tồn 17 đếm 15 -> lệch −2, giá vốn 11.000 -> giá trị lệch −22.000
Bằng chứng: OBSERVED sổ đối chiếu mục C8 · OBSERVED apps/api/test/inventory.int.test.ts · ASSUMED(D2) QĐ-05

### T028 Xuất hủy, xuất dùng nội bộ

Ưu tiên: must · mục RT35 RT36 RT37 RT38 RT39 RT40 và 30 mục khác
Kích hoạt: menu Xuất hủy `/disposals`, Xuất dùng nội bộ `/internal-issues`
Đường đi: phiếu tạm -> hoàn thành -> bộ ghi sổ trừ tồn theo giá vốn
Quy tắc: R01 hoàn thành cần quyền duyệt; R02 tồn không đủ bị chặn trừ khi bật bán âm; R03 hủy ghi đảo tại ngày hủy (QĐ-11)
Trạng thái: phiếu tạm · hoàn thành · đã hủy
Tác động: tồn −SL · giá trị hủy = SL × giá vốn · cảnh báo Chủ cửa hàng
Ví dụ: hủy 2 món giá vốn 11.000 -> giá trị xuất hủy 22.000, tồn 15 còn 13
Bằng chứng: OBSERVED sổ đối chiếu mục C9 · OBSERVED apps/api/test/inventory.int.test.ts · ASSUMED(D2) QĐ-11
