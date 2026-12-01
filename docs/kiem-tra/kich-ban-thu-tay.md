# Kịch bản thử tay (cho nhân viên)

Những việc máy tự động không thử được: thiết bị thật (máy in, ngăn kéo tiền, máy quét, cân), mạng thật, Excel thật, điện thoại thật.
Làm trên **bản thử nghiệm** (không phải bản chính thức). Mỗi bước: làm theo cột "Làm", so với cột "Phải thấy", đánh ✔ hoặc ghi lỗi
(chụp màn hình, ghi giờ, mã hóa đơn) vào cột cuối.

Chuẩn bị: 1 máy bán đã cài app bán hàng (mở trang bán hàng → "Cài đặt ứng dụng"), máy in hóa đơn K80 (hoặc K57) nối với ngăn kéo
tiền, máy quét mã vạch, 5 mặt hàng có mã vạch thật, tài khoản thu ngân + quản lý + chủ (mật khẩu thử).

## A. Máy bán + thiết bị

| #   | Làm                                                                                | Phải thấy                                                   | ✔ / lỗi |
| --- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------- |
| A1  | Thu ngân đăng nhập máy bán, mở ca với 500.000                                      | Màn hình bán hàng, góc trên có tên ca                       |         |
| A2  | Quét mã vạch 1 món 3 lần liên tiếp                                                 | 1 dòng, số lượng 3 (không ra 3 dòng)                        |         |
| A3  | Quét mã vạch của thùng (nếu hàng có đơn vị thùng)                                  | Dòng ghi đơn vị "Thùng", giá thùng                          |         |
| A4  | Hàng cân: đặt lên cân, nhập số cân (vd 0,335)                                      | Thành tiền = giá × số cân, làm tròn đồng                    |         |
| A5  | Thanh toán tiền mặt, khách đưa tiền chẵn                                           | Tiền thừa đúng; máy in in hóa đơn; **ngăn kéo tiền bật ra** |         |
| A6  | Cầm hóa đơn giấy: đọc tên cửa hàng, giờ, từng món, tổng, tiền khách đưa, tiền thừa | Đủ chữ, không mất dấu tiếng Việt, giấy cắt gọn              |         |
| A7  | Lấy máy quét quét mã vạch in trên hóa đơn                                          | Quét được (ra đúng mã hóa đơn)                              |         |
| A8  | Bán cho khách có tên + SĐT, trả thiếu 20.000                                       | Hóa đơn ghi khách, "còn nợ 20.000"                          |         |
| A9  | In lại hóa đơn cũ                                                                  | Có chữ "In lại"                                             |         |
| A10 | Đổi khổ giấy sang K57 trong Thiết lập → in 1 hóa đơn                               | Chữ không tràn lề                                           |         |

## B. Mất mạng thật

| #   | Làm                                                                      | Phải thấy                                                                       | ✔ / lỗi |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ------- |
| B1  | Đang bán thì **rút dây mạng / tắt Wi-Fi** của máy bán                    | Máy tự chuyển sang bán offline (có báo trên màn hình); vẫn bán được             |         |
| B2  | Bán 5 hóa đơn, trong đó 1 món bán nhiều hơn tồn                          | Vẫn in được; mã hóa đơn dạng `HDO-…`                                            |         |
| B3  | Tắt hẳn trình duyệt / app, mở lại (vẫn mất mạng)                         | 5 hóa đơn vẫn còn trong danh sách hóa đơn chờ gửi                               |         |
| B4  | Cắm lại mạng                                                             | Trong 1 phút hàng đợi về 0; web quản lý thấy đủ 5 hóa đơn, đúng giờ bán         |         |
| B5  | Trên web: Báo cáo → **Bán âm kho khi đồng bộ**                           | Có cảnh báo cho món bán quá tồn                                                 |         |
| B6  | Mất mạng **hơn 24 giờ** (để máy qua đêm không mạng), sáng hôm sau mở máy | Có nhắc màu đỏ về hóa đơn chờ gửi quá 24 giờ, nhưng vẫn bán được                |         |
| B7  | Wi-Fi chập chờn: đứng xa bộ phát, bán 10 hóa đơn liên tục                | Không hóa đơn nào bị trùng trên web; không mất hóa đơn                          |         |
| B8  | Chỉnh giờ máy bán sai 2 tiếng khi đang mất mạng, bán 1 hóa đơn, cắm mạng | Hóa đơn hiện ở web: Báo cáo → **Hóa đơn offline cần xem** (lý do: giờ máy lệch) |         |

## C. Hai người cùng lúc

| #   | Làm                                                                               | Phải thấy                                                                      | ✔ / lỗi |
| --- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------- |
| C1  | 2 người mở **cùng 1 hóa đơn** trên 2 máy, cùng bấm "Sửa" rồi lưu gần như cùng lúc | 1 người lưu được (mã `.01`), người kia thấy thông báo lỗi bằng tiếng Việt      |         |
| C2  | 2 người cùng mở 1 phiếu kiểm kho, mỗi người đếm 1 nửa kho (chế độ cộng thêm)      | Số đếm cộng đủ của cả 2 người                                                  |         |
| C3  | 2 người cùng mở **1 phiếu nhập tạm**, cùng sửa số lượng rồi lưu                   | Hiện tại: người lưu sau ghi đè người trước (đã ghi trong S20.md) — chỉ để biết |         |

## D. Excel, điện thoại, quyền

| #   | Làm                                                                                                          | Phải thấy                                                         | ✔ / lỗi |
| --- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------- |
| D1  | Hàng hóa → Xuất Excel → mở bằng Excel / Google Sheets                                                        | Mở được, đủ cột, tiếng Việt đúng, số tiền không bị đổi thành ngày |         |
| D2  | Sửa vài dòng trong file đó → Nhập Excel lại                                                                  | Báo số dòng thêm / sửa đúng                                       |         |
| D3  | Báo cáo cuối ngày → Xuất Excel                                                                               | Tổng trong file = tổng trên màn hình                              |         |
| D4  | Tài khoản chủ: bật xác thực 2 lớp bằng app trên điện thoại (Google Authenticator…), đăng xuất, đăng nhập lại | Phải nhập mã 6 số mới vào được                                    |         |
| D5  | Thu ngân thử mở đường dẫn trang Thiết lập                                                                    | "Không có quyền"                                                  |         |
| D6  | Thu ngân xem báo cáo                                                                                         | Không thấy cột giá vốn / lợi nhuận                                |         |
| D7  | Mở web quản lý trên điện thoại                                                                               | Xem được Tổng quan, số liệu không vỡ khung                        |         |

## E. Cuối ngày

| #   | Làm                                                                   | Phải thấy                                                              | ✔ / lỗi |
| --- | --------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------- |
| E1  | Thu ngân bấm Kết ca, đếm tiền thật trong ngăn kéo, nhập từng mệnh giá | "Dự kiến" = tiền đầu ca + tiền mặt thu − tiền mặt chi; chênh lệch đúng |         |
| E2  | In phiếu kết ca                                                       | Phiếu có đủ số liệu, chữ ký                                            |         |
| E3  | Quản lý xem Báo cáo cuối ngày                                         | Doanh thu = tổng các hóa đơn trong ngày (đếm tay so với giấy)          |         |
| E4  | Quản lý hủy 1 hóa đơn **hôm qua**                                     | Báo cáo hôm qua không đổi; hôm nay có dòng hủy âm                      |         |
