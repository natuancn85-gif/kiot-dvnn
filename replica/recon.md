# Bản đồ phân tích: app bán hàng kiot-dvnn theo nghiệp vụ KiotViet (web + máy bán PWA)

Phạm vi: toàn bộ trang quản lý và màn hình bán hàng mà cửa hàng đang dùng trên KiotViet (59 mục trong sổ đối chiếu)
Cho: chuỗi cửa hàng của chủ dự án (50 chi nhánh), dùng nội bộ
Ngày: 2026-12-20

## Nguồn

| #   | nguồn                                                                         | URL                                                            | ghi chú                                                      |
| --- | ----------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| 1   | tài khoản KiotViet của chính chủ dự án, xem bằng tay trong trình duyệt của họ | https://congtydvnn.kiotviet.vn/man/                            | chỉ xem, không bấm Lưu / Thanh toán / Xóa; 13 vòng đối chiếu |
| 2   | màn hình bán hàng trong cùng tài khoản                                        | https://congtydvnn.kiotviet.vn/sale/                           | chỉ làm tới trước nút Thanh toán                             |
| 3   | sổ đối chiếu của dự án                                                        | docs/kiem-tra/doi-chieu-kiotviet/ (nhánh `doi-chieu-kiotviet`) | 59 mục, 74 điểm khác KV-001…KV-074                           |
| 4   | mã nguồn bản dựng (owner: own)                                                | repo natuancn85-gif/kiot-dvnn @ b417280                        | kiểm kê bằng lệnh ở `inventory.md`                           |

Phòng sạch: không lưu mã nguồn, không ghi request mạng, không chép logo / chữ / hình của app gốc.

## Vòng lõi

Thu ngân tìm hàng, lập hóa đơn, thu tiền và in; tồn kho, công nợ, sổ quỹ và doanh thu tự đúng theo từng chi nhánh.

## Màn hình

| Mã  | màn hình                                                                                  | đường dẫn / cách tới           | tính năng | thành phần chính         | trạng thái đã thấy                            |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------ | --------- | ------------------------ | --------------------------------------------- |
| S01 | Bố cục màn hình, các vùng, chế độ bán nhanh / bán thường                                  | trang bán hàng `/sale/` (P1)   | T001      | xem sổ đối chiếu mục P1  | đã so đủ 8 mặt                                |
| S02 | Tìm hàng: theo tên / mã / mã vạch, gõ không dấu, hiện tồn + giá trong gợi ý               | trang bán hàng `/sale/` (P2)   | T002      | xem sổ đối chiếu mục P2  | đã so đủ 8 mặt                                |
| S03 | Giỏ hàng: sửa SL, đổi đơn vị, sửa giá, giảm giá dòng (đ / %), ghi chú dòng                | trang bán hàng `/sale/` (P3)   | T003      | xem sổ đối chiếu mục P3  | đã so đủ 8 mặt                                |
| S04 | Tìm / thêm khách hàng tại quầy (F4)                                                       | trang bán hàng `/sale/` (P4)   | T004      | xem sổ đối chiếu mục P4  | so ở luồng khác                               |
| S05 | Thanh toán: nhiều phương thức, gợi ý mệnh giá, tiền thừa, ghi nợ, thu nợ cũ               | trang bán hàng `/sale/` (P5)   | T005      | xem sổ đối chiếu mục P5  | đã so đủ 8 mặt                                |
| S06 | Phím tắt (F1…F12, Enter, mũi tên)                                                         | trang bán hàng `/sale/` (P6)   | T006      | xem sổ đối chiếu mục P6  | đã so đủ 8 mặt                                |
| S07 | Nhiều hóa đơn cùng lúc (tab), giữ khi tải lại trang                                       | trang bán hàng `/sale/` (P7)   | T007      | xem sổ đối chiếu mục P7  | đã so đủ 8 mặt                                |
| S08 | Giảm giá cả hóa đơn, thu khác / phụ phí                                                   | trang bán hàng `/sale/` (P8)   | T008      | xem sổ đối chiếu mục P8  | đã so đủ 8 mặt                                |
| S09 | Chọn bảng giá, chọn người bán, kênh bán, ghi chú hóa đơn                                  | trang bán hàng `/sale/` (P9)   | T009      | xem sổ đối chiếu mục P9  | đã so đủ 8 mặt                                |
| S10 | In hóa đơn (mẫu K80, nội dung, in lại)                                                    | trang bán hàng `/sale/` (P10)  | T010      | xem sổ đối chiếu mục P10 | đã so đủ 8 mặt                                |
| S11 | Trả hàng / đổi hàng tại quầy                                                              | trang bán hàng `/sale/` (P11)  | T011      | xem sổ đối chiếu mục P11 | đã so đủ 8 mặt                                |
| S12 | Mở ca, kết ca, bàn giao ca                                                                | trang bán hàng `/sale/` (P12)  | T012      | xem sổ đối chiếu mục P12 | đã so đủ 8 mặt                                |
| S13 | Chuyển giữa trang quản lý ↔ bán hàng, đổi chi nhánh, khai báo máy                         | trang bán hàng `/sale/` (P13)  | T013      | xem sổ đối chiếu mục P13 | so ở luồng khác                               |
| S14 | Mất mạng (bán offline)                                                                    | trang bán hàng `/sale/` (P14)  | T014      | xem sổ đối chiếu mục P14 | bỏ qua (không thử mất mạng trên dữ liệu thật) |
| S15 | Bán giao hàng, đặt hàng (app chưa có — ghi phần thiếu)                                    | trang bán hàng `/sale/` (P15)  | T015      | xem sổ đối chiếu mục P15 | đã so đủ 8 mặt                                |
| S16 | Đăng nhập, quên mật khẩu, nhớ đăng nhập                                                   | trang quản lý `/man/` (A1)     | T016      | xem sổ đối chiếu mục A1  | đã so đủ 8 mặt                                |
| S17 | Thanh menu, tìm kiếm chung, thông báo, tài khoản                                          | trang quản lý `/man/` (A2)     | T017      | xem sổ đối chiếu mục A2  | đã so đủ 8 mặt                                |
| S18 | Kiểu bảng danh sách chung: phân trang, chọn cột, sắp xếp, chọn nhiều + thao tác hàng loạt | trang quản lý `/man/` (A3)     | T018      | xem sổ đối chiếu mục A3  | đã so đủ 8 mặt                                |
| S19 | Tổng quan (các ô số, biểu đồ, hoạt động gần đây)                                          | menu Tổng quan (B1)            | T019      | xem sổ đối chiếu mục B1  | đã so đủ 8 mặt                                |
| S20 | Danh sách hàng: cột, bộ lọc bên trái, tìm, tổng tồn / giá trị                             | menu Hàng hóa (C1)             | T020      | xem sổ đối chiếu mục C1  | đã so đủ 8 mặt                                |
| S21 | Thêm / sửa hàng: các trường, đơn vị, thuộc tính, ảnh, vị trí                              | menu Hàng hóa (C2)             | T021      | xem sổ đối chiếu mục C2  | đã so đủ 8 mặt                                |
| S22 | Chi tiết 1 hàng: thông tin, thẻ kho, tồn theo chi nhánh                                   | menu Hàng hóa (C3)             | T022      | xem sổ đối chiếu mục C3  | đã so đủ 8 mặt                                |
| S23 | Nhập / xuất Excel hàng hóa (file mẫu, cột, báo lỗi)                                       | menu Hàng hóa (C4)             | T023      | xem sổ đối chiếu mục C4  | đã so đủ 8 mặt                                |
| S24 | Thiết lập giá / bảng giá                                                                  | menu Hàng hóa (C5)             | T024      | xem sổ đối chiếu mục C5  | đã so đủ 8 mặt                                |
| S25 | In tem mã vạch                                                                            | menu Hàng hóa (C6)             | T025      | xem sổ đối chiếu mục C6  | đã so đủ 8 mặt                                |
| S26 | Nhóm hàng, thương hiệu, vị trí                                                            | menu Hàng hóa (C7)             | T026      | xem sổ đối chiếu mục C7  | đã so đủ 8 mặt                                |
| S27 | Kiểm kho (lập, đếm, cân bằng)                                                             | menu Hàng hóa (C8)             | T027      | xem sổ đối chiếu mục C8  | đã so đủ 8 mặt                                |
| S28 | Xuất hủy, xuất dùng nội bộ                                                                | menu Hàng hóa (C9)             | T028      | xem sổ đối chiếu mục C9  | đã so đủ 8 mặt                                |
| S29 | Combo, hàng sản xuất, lô – hạn dùng (ghi phần thiếu)                                      | menu Hàng hóa (C10)            | T029      | xem sổ đối chiếu mục C10 | đã so đủ 8 mặt                                |
| S30 | Danh sách hóa đơn: cột, lọc, chi tiết, in lại, hủy, sao chép, xuất Excel                  | menu Giao dịch / Mua hàng (D1) | T030      | xem sổ đối chiếu mục D1  | đã so đủ 8 mặt                                |
| S31 | Danh sách trả hàng                                                                        | menu Giao dịch / Mua hàng (D2) | T011      | xem sổ đối chiếu mục D2  | đã so đủ 8 mặt                                |
| S32 | Nhập hàng: danh sách + lập phiếu (thêm hàng, chi phí, trả NCC tiền)                       | menu Giao dịch / Mua hàng (D3) | T031      | xem sổ đối chiếu mục D3  | đã so đủ 8 mặt                                |
| S33 | Trả hàng nhập                                                                             | menu Giao dịch / Mua hàng (D4) | T032      | xem sổ đối chiếu mục D4  | đã so đủ 8 mặt                                |
| S34 | Chuyển hàng giữa chi nhánh                                                                | menu Giao dịch / Mua hàng (D5) | T033      | xem sổ đối chiếu mục D5  | đã so đủ 8 mặt                                |
| S35 | Đặt hàng, đặt hàng nhập (app chưa có — ghi phần thiếu)                                    | menu Giao dịch / Mua hàng (D6) | T015      | xem sổ đối chiếu mục D6  | đã so đủ 8 mặt                                |
| S36 | Danh sách khách hàng: cột, lọc, tìm                                                       | menu Khách hàng / Đối tác (E1) | T034      | xem sổ đối chiếu mục E1  | đã so đủ 8 mặt                                |
| S37 | Thêm / sửa khách hàng ở trang quản lý: các trường                                         | menu Khách hàng / Đối tác (E2) | T035      | xem sổ đối chiếu mục E2  | đã so đủ 8 mặt                                |
| S38 | Chi tiết khách: lịch sử mua, công nợ, thanh toán nợ                                       | menu Khách hàng / Đối tác (E3) | T036      | xem sổ đối chiếu mục E3  | đã so đủ 8 mặt                                |
| S39 | Nhóm khách hàng                                                                           | menu Khách hàng / Đối tác (E4) | T037      | xem sổ đối chiếu mục E4  | đã so đủ 8 mặt                                |
| S40 | Nhà cung cấp: danh sách, thêm / sửa, chi tiết, công nợ                                    | menu Khách hàng / Đối tác (E5) | T038      | xem sổ đối chiếu mục E5  | đã so đủ 8 mặt                                |
| S41 | Danh sách sổ quỹ, lọc, tổng đầu kỳ / thu / chi / tồn                                      | menu Sổ quỹ (F1)               | T039      | xem sổ đối chiếu mục F1  | đã so đủ 8 mặt                                |
| S42 | Lập phiếu thu / chi, loại thu chi, đối tượng                                              | menu Sổ quỹ (F2)               | T040      | xem sổ đối chiếu mục F2  | đã so đủ 8 mặt                                |
| S43 | Báo cáo cuối ngày                                                                         | menu Phân tích / Báo cáo (G1)  | T041      | xem sổ đối chiếu mục G1  | đã so đủ 8 mặt                                |
| S44 | Báo cáo bán hàng                                                                          | menu Phân tích / Báo cáo (G2)  | T042      | xem sổ đối chiếu mục G2  | đã so đủ 8 mặt                                |
| S45 | Báo cáo hàng hóa (xuất nhập tồn…)                                                         | menu Phân tích / Báo cáo (G3)  | T043      | xem sổ đối chiếu mục G3  | đã so đủ 8 mặt                                |
| S46 | Báo cáo khách hàng, nhà cung cấp                                                          | menu Phân tích / Báo cáo (G4)  | T044      | xem sổ đối chiếu mục G4  | đã so đủ 8 mặt                                |
| S47 | Báo cáo nhân viên, kênh bán, tài chính                                                    | menu Phân tích / Báo cáo (G5)  | T045      | xem sổ đối chiếu mục G5  | đã so đủ 8 mặt                                |
| S48 | Thiết lập cửa hàng (các tùy chọn bật / tắt)                                               | bánh răng Thiết lập (H1)       | T046      | xem sổ đối chiếu mục H1  | đã so đủ 8 mặt                                |
| S49 | Người dùng, vai trò, phân quyền                                                           | bánh răng Thiết lập (H2)       | T047      | xem sổ đối chiếu mục H2  | đã so đủ 8 mặt                                |
| S50 | Chi nhánh                                                                                 | bánh răng Thiết lập (H3)       | T048      | xem sổ đối chiếu mục H3  | đã so đủ 8 mặt                                |
| S51 | Mẫu in                                                                                    | bánh răng Thiết lập (H4)       | T049      | xem sổ đối chiếu mục H4  | đã so đủ 8 mặt                                |
| S52 | Lịch sử thao tác                                                                          | bánh răng Thiết lập (H5)       | T050      | xem sổ đối chiếu mục H5  | đã so đủ 8 mặt                                |

## Luồng

```
F01 Thu ngân bán một hóa đơn
    S01 -> S02 tìm hàng -> S03 giỏ hàng -> S05 thanh toán -> S10 in
    số cú bấm đường chính: 4 (F3 tìm hàng, Enter chọn, F9 thanh toán, Enter xác nhận)
    biên: hết tồn, đổi đơn vị, khách nợ một phần, mất mạng, mã không có, bấm hai lần
F02 Nhập hàng từ nhà cung cấp
    S31 danh sách -> lập phiếu -> thêm hàng, chi phí -> trả tiền NCC -> hoàn thành
    số cú bấm đường chính: 6
    biên: trả một phần (nợ NCC), giảm giá phiếu, đổi giờ về quá khứ, hủy khi đã có phiếu trả
F03 Khách trả hàng
    S11 chọn hóa đơn -> chọn dòng trả -> hoàn tiền / trừ nợ
    số cú bấm đường chính: 5
    biên: trả quá số đã mua, khách còn nợ, phần trả bằng điểm / voucher
F04 Chuyển hàng giữa hai chi nhánh
    S33 lập phiếu chuyển -> chi nhánh nhận xác nhận
    số cú bấm đường chính: 5
    biên: nhận lệch số, hủy khi đang chuyển, tồn không đủ
F05 Kiểm kho và cân bằng
    S27 lập phiếu -> đếm -> hoàn thành
    số cú bấm đường chính: 4
    biên: hàng không có trong phiếu, có giao dịch trong lúc đếm
F06 Thu nợ khách
    S36 chi tiết khách -> thanh toán nợ -> phiếu thu
    số cú bấm đường chính: 4
    biên: thu quá số nợ, chiết khấu thanh toán, hủy phiếu thu
F07 Kết ca
    S12 đếm tiền -> ghi lý do lệch -> in bàn giao ca
    số cú bấm đường chính: 4
    biên: lệch tiền, còn hóa đơn offline chưa gửi
F08 Xem báo cáo cuối ngày
    S41 chọn ngày, chi nhánh -> xem bán hàng, thu chi, hàng hóa
    số cú bấm đường chính: 2
    biên: chỉ xem của mình, chứng từ hủy ghi ngược ở ngày hủy
```

## Thành phần

| thành phần              | biến thể                                            | trạng thái                                     | dùng ở             |
| ----------------------- | --------------------------------------------------- | ---------------------------------------------- | ------------------ |
| Nút                     | chính, phụ, trong suốt, nguy hiểm                   | mặc định, rê chuột, focus, vô hiệu, đang xử lý | mọi nơi            |
| Bảng danh sách          | chia trang, chọn cột, sắp xếp, dòng tổng, xuất file | trống, đang tải, có dữ liệu, lỗi               | mọi danh sách      |
| Ô tiền / số lượng / giá | MoneyInput, QtyInput, PriceInput (giá trị chuỗi)    | mặc định, lỗi, vô hiệu                         | form chứng từ      |
| Ô chọn ngày             | 1 ngày, khoảng ngày, kỳ chọn nhanh                  | mặc định, mở                                   | báo cáo, danh sách |
| Chọn chi nhánh          | chi nhánh đang làm, nhiều chi nhánh, toàn chuỗi     | theo quyền                                     | báo cáo, danh sách |
| Hộp thoại               | thường, rộng, xác nhận có lý do                     | mở, đang lưu                                   | thêm / sửa / hủy   |
| Thẻ tổng                | chính, tốt, xấu, trung tính                         | số đếm chạy                                    | báo cáo            |

## Mô hình dữ liệu suy ra

```
ChiNhanh, Kho          bằng chứng: S48, bộ chọn chi nhánh ở mọi màn hình        độ tin cậy: cao
HangHoa, DonViTinh     bằng chứng: S20, S21, file Excel hàng hóa                 độ tin cậy: cao
TonKho, TheKho         bằng chứng: S22 (thẻ kho theo chứng từ)                   độ tin cậy: cao
HoaDon, DongHoaDon     bằng chứng: S05, S30, mẫu in hóa đơn                      độ tin cậy: cao
PhieuNhap, TraHangNhap bằng chứng: S31, S32                                      độ tin cậy: cao
KhachHang, NCC, CongNo bằng chứng: S34, S36, S38, báo cáo công nợ                độ tin cậy: cao
SoQuy, PhieuThuChi     bằng chứng: S39, S40                                      độ tin cậy: cao
GiaVon                 bằng chứng: báo cáo lợi nhuận, thẻ kho                    độ tin cậy: vừa (cách tính bình quân là INFERRED, đã chốt QĐ-01)
```

Quan hệ: ChiNhanh 1-n Kho, ChiNhanh 1-n HoaDon, HoaDon 1-n DongHoaDon, HangHoa 1-n DonViTinh, KhachHang 1-n HoaDon,
NCC 1-n PhieuNhap, mọi chứng từ 1-n dòng thẻ kho / sổ công nợ / sổ quỹ.

## Ma trận tính năng

Xem `features.csv`. must: 33, should: 18, could: 8, skip: 2.
Kiểm kê bản dựng: RT 53, API 361, TB 129, IO 13.

## Ngoài phạm vi (không thể hoặc không nên dựng lại)

- Bán online, kết nối sàn thương mại điện tử, giao vận: mạng lưới đối tác của app gốc.
- Hóa đơn đầu vào, mua dịch vụ, gửi tin Zalo chăm sóc khách: dịch vụ trả phí của app gốc.
- Logo, tên, hình ảnh, câu chữ của app gốc.
- Chuyển dữ liệu thật (lịch sử hóa đơn, số dư quỹ, ngày nợ gốc, tài khoản nhân viên): việc của giai đoạn deploy, cần chủ dự án đồng ý.

## Ước lượng

Màn hình 59, luồng 8, thực thể 129 bảng. Phần khó: giá vốn bình quân khi chứng từ chen quá khứ, bán offline rồi đồng bộ,
phân quyền theo chi nhánh. Cỡ: L (làm từng khu vực; bản dựng đã có, giai đoạn này là kiểm kê lại cho đủ).
