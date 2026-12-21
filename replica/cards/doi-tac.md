# Thẻ tính năng: đối tác

### T034 Danh sách khách hàng: cột, lọc, tìm

Ưu tiên: must · mục RT04 API121 API122 API123 API124 API125 và 13 mục khác
Kích hoạt: menu Khách hàng `/customers`
Đường đi: CustomersPage -> GET /partners/customers (lọc nợ, tổng bán qua `PartnerQuery.customerStats`)
Quy tắc: R01 mới tạo lên đầu; R02 SĐT che theo quyền ở danh sách; R03 chỉ thấy khách mình phụ trách nếu bị giới hạn
Trạng thái: trống · có dữ liệu · đang lọc · SĐT bị che
Tác động: không ghi CSDL
Ví dụ: khách nợ 40.000 tổng bán 60.000 hiện đúng 2 cột; SĐT 0901234567 hiện 090****567 khi thiếu quyền
Bằng chứng: OBSERVED sổ đối chiếu mục E1 · OBSERVED apps/api/test/customers.int.test.ts

### T035 Thêm / sửa khách hàng

Ưu tiên: must · mục không có mục kiểm kê riêng (dùng chung màn hình bán)
Kích hoạt: nút + Khách hàng; bấm khách -> Sửa
Đường đi: form 3 tab -> POST / PUT /partners/customers
Quy tắc: R01 tên bắt buộc; R02 SĐT không trùng trong chi nhánh; R03 hạn mức nợ và số ngày nợ tối đa; R04 xóa bị chặn khi còn nợ hoặc có chứng từ
Trạng thái: trống · đang lưu · trùng SĐT · không quyền
Tác động: customers; nhật ký có trước / sau; đồng bộ xuống máy bán
Ví dụ: hạn mức nợ 500.000, đang nợ 480.000, bán nợ thêm 30.000 -> chặn (vượt 10.000)
Bằng chứng: OBSERVED sổ đối chiếu mục E2 (KV-044) · OBSERVED apps/api/test/customers.int.test.ts

### T036 Chi tiết khách: lịch sử mua, công nợ, thu nợ

Ưu tiên: must · mục RT08 API135 API166 API167 API168 API169 và 6 mục khác
Kích hoạt: chi tiết khách -> tab Công nợ -> Thanh toán / Điều chỉnh
Đường đi: DebtActions -> POST /cashbook/debt-payments -> phiếu thu + phân bổ vào khoản nợ cũ nhất trước
Quy tắc: R01 thu không vượt số nợ; R02 chiết khấu thanh toán giảm nợ không qua quỹ; R03 số ngày nợ tính từ khoản nợ mở cũ nhất; R04 hủy phiếu thu ghi đảo tại ngày hủy
Trạng thái: không nợ · còn nợ · quá hạn · đang thu
Tác động: partner_ledger, open_debt_items, debt_allocations, sổ quỹ +tiền thu
Ví dụ: nợ 40.000, thu 25.000 -> còn 15.000; thu 50.000 bị chặn
Bằng chứng: OBSERVED sổ đối chiếu mục E3 · OBSERVED apps/api/test/cashbook.int.test.ts

### T037 Nhóm khách hàng

Ưu tiên: should · mục RT05 API136 API137 API138 API139 API140 và 6 mục khác
Kích hoạt: Thiết lập -> Nhóm khách hàng `/customer-groups`
Đường đi: GET / POST / PUT /partners/customer-groups -> customer_groups, customer_group_members
Quy tắc: R01 nhóm có giảm giá theo đ hoặc %; R02 nhóm tự cập nhật theo điều kiện; R03 nhóm có phạm vi chi nhánh, sửa cần quyền ở mọi chi nhánh trong phạm vi
Trạng thái: trống · có nhóm · đang xem trước số khách khớp
Tác động: customer_groups, members; nhật ký
Ví dụ: nhóm VIP điều kiện tổng bán ≥ 5.000.000 -> xem trước khớp 12 khách
Bằng chứng: OBSERVED sổ đối chiếu mục E4 · OBSERVED apps/api/test/customers.int.test.ts

### T038 Nhà cung cấp: danh sách, thêm sửa, công nợ

Ưu tiên: should · mục RT03 API106 API107 API108 API109 API110 và 13 mục khác
Kích hoạt: menu Nhà cung cấp `/suppliers`
Đường đi: SuppliersPage -> /partners/suppliers, supplier-groups; công nợ qua sổ quỹ
Quy tắc: R01 NCC riêng từng chi nhánh (QĐ-09); R02 nợ NCC dương = mình nợ; R03 xóa bị chặn khi còn nợ / có chứng từ
Trạng thái: trống · có dữ liệu · còn nợ
Tác động: suppliers, supplier_stats; nhật ký
Ví dụ: nhập 120.000 chưa trả -> nợ NCC 120.000; trả 100.000 -> còn 20.000
Bằng chứng: OBSERVED sổ đối chiếu mục E5 · OBSERVED apps/api/test/purchasing.int.test.ts · ASSUMED(D2) QĐ-09
