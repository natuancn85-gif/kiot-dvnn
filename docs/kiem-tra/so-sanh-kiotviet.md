# So sánh tính năng với KiotViet (bản bán lẻ) — 02/12/2026

Cách đọc: ✅ đã có và bộ kiểm tra tự động đã chạy qua · 🟡 có một phần · ❌ chưa có.
Cột "Bộ kiểm" = bước tương ứng trong `pnpm kiem-tra` (xem cuối trang). Chỉ so **nghiệp vụ**, không so giao diện.

## 1. Bảng so sánh

| Nhóm             | Tính năng (như KiotViet)                                     | App mình | Ghi chú                                                         | Bộ kiểm |
| ---------------- | ------------------------------------------------------------ | -------- | --------------------------------------------------------------- | ------- |
| **Hàng hóa**     | Thêm / sửa / ngừng bán / xóa hàng, nhóm hàng, thương hiệu    | ✅       |                                                                 | ✅      |
|                  | Nhiều đơn vị tính (chai / lốc / thùng), nhiều mã vạch        | ✅       |                                                                 | ✅      |
|                  | Thuộc tính (màu, size…), hàng dịch vụ                        | ✅       |                                                                 |         |
|                  | Nhập / xuất Excel danh sách hàng                             | ✅       |                                                                 | ✅      |
|                  | Bảng giá (giá sỉ, theo nhóm khách, công thức)                | ✅       | chưa nhập / xuất Excel bảng giá                                 | ✅      |
|                  | In tem mã vạch                                               | ✅       |                                                                 |         |
|                  | Hàng combo / đóng gói                                        | 🟡       | CSDL có sẵn, **chưa có màn hình tạo combo**                     |         |
|                  | Hàng sản xuất (định lượng nguyên liệu)                       | ❌       |                                                                 |         |
|                  | Lô – hạn sử dụng, serial / IMEI                              | ❌       | để GĐ2 (QĐ-10, QĐ-16)                                           |         |
| **Bán hàng**     | Màn hình bán hàng, quét mã vạch, phím tắt, nhiều tab         | ✅       |                                                                 | ✅      |
|                  | Bán khi mất mạng, tự gửi lại khi có mạng                     | ✅       |                                                                 |         |
|                  | Nhiều cách thanh toán (tiền mặt, chuyển khoản, thẻ, ví)      | ✅       |                                                                 | ✅      |
|                  | Ghi nợ khách, hạn mức nợ, thu nợ cũ khi bán                  | ✅       |                                                                 | ✅      |
|                  | Chặn bán âm kho, chặn khách lẻ nợ, chống bấm 2 lần           | ✅       |                                                                 | ✅      |
|                  | Hủy / sửa hóa đơn, trả hàng, đổi hàng                        | ✅       |                                                                 | ✅      |
|                  | Mở ca / kết ca, bàn giao tiền                                | ✅       |                                                                 | ✅      |
|                  | In hóa đơn K80 / K57 / A4, sửa mẫu in                        | ✅       | cần thử với máy in thật                                         | ✅      |
|                  | Thanh toán QR tự xác nhận (VietQR)                           | ❌       | hiện chỉ chọn "QR" bằng tay                                     |         |
|                  | **Đặt hàng** (khách đặt trước, tiền cọc)                     | ❌       | GĐ2 (QĐ-06)                                                     |         |
|                  | **Khuyến mại** (giảm giá theo hàng / hóa đơn, mua X tặng Y)  | ❌       | hiện chỉ giảm giá tay trên dòng / hóa đơn và giảm theo nhóm KH  |         |
|                  | Voucher, coupon                                              | ❌       |                                                                 |         |
|                  | Tích điểm, đổi điểm                                          | ❌       |                                                                 |         |
|                  | Giao hàng (đối tác giao hàng, phí ship, COD)                 | ❌       |                                                                 |         |
|                  | Hóa đơn điện tử                                              | ❌       | GĐ2 (QĐ-18)                                                     |         |
| **Khách hàng**   | Hồ sơ khách, nhóm khách (tự cập nhật theo điều kiện)         | ✅       |                                                                 | ✅      |
|                  | Lịch sử mua, công nợ, tuổi nợ, nhập / xuất Excel             | ✅       |                                                                 | ✅      |
| **Nhà cung cấp** | Hồ sơ NCC, nhóm NCC, công nợ NCC, nhập / xuất Excel          | ✅       |                                                                 | ✅      |
| **Nhập hàng**    | Phiếu nhập, lưu tạm, chi phí nhập, trả tiền một phần         | ✅       |                                                                 | ✅      |
|                  | Trả hàng nhập                                                | ✅       |                                                                 | ✅      |
|                  | Đặt hàng nhập (đơn mua gửi NCC)                              | ❌       |                                                                 |         |
| **Kho**          | Tồn kho, thẻ kho                                             | ✅       |                                                                 | ✅      |
|                  | Kiểm kho (nhiều người đếm, gộp phiếu)                        | ✅       |                                                                 | ✅      |
|                  | Xuất hủy, xuất dùng nội bộ                                   | ✅       |                                                                 | ✅      |
|                  | Chuyển hàng giữa chi nhánh, báo lệch                         | ✅       |                                                                 | ✅      |
| **Sổ quỹ**       | Phiếu thu / chi, nhiều quỹ (tiền mặt, ngân hàng), chuyển quỹ | ✅       | **1 lỗi** — xem mục 2                                           | ✅      |
|                  | Thu / trả nợ phân bổ nhiều chứng từ, điều chỉnh công nợ      | ✅       |                                                                 | ✅      |
| **Báo cáo**      | Tổng quan, cuối ngày, bán hàng, lợi nhuận, công nợ           | ✅       |                                                                 | ✅      |
|                  | Báo cáo hàng hóa (xuất nhập tồn)                             | 🟡       | có tồn + thẻ kho; **chưa có báo cáo xuất – nhập – tồn theo kỳ** |         |
|                  | Báo cáo nhân viên, kênh bán, tài chính (lãi lỗ tháng)        | ❌       |                                                                 |         |
|                  | Xuất Excel báo cáo                                           | ✅       |                                                                 |         |
| **Nhân viên**    | Người dùng, vai trò, phân quyền chi tiết, giờ làm, 2 lớp     | ✅       |                                                                 | ✅      |
|                  | Lịch sử thao tác                                             | ✅       |                                                                 |         |
|                  | Chấm công, tính lương, hoa hồng                              | ❌       |                                                                 |         |
| **Chuỗi**        | Nhiều chi nhánh, nhiều kho, khóa sổ                          | ✅       |                                                                 | ✅      |
| **Bán online**   | Website bán hàng, Shopee / Lazada / TikTok, Facebook         | ❌       |                                                                 |         |
| **Ứng dụng**     | App điện thoại cho chủ xem báo cáo                           | 🟡       | web xem được trên điện thoại, chưa có app riêng                 |         |

**Tóm lại:** phần lõi của một cửa hàng tạp hóa (hàng hóa, nhập, bán, trả, kho, quỹ, công nợ, báo cáo cơ bản, phân quyền, nhiều chi nhánh,
bán offline) **đã đủ và chạy đúng**. Phần còn thiếu so với KiotViet chủ yếu là **bán hàng nâng cao** (khuyến mại, tích điểm, đặt hàng,
QR, giao hàng) và **báo cáo / nhân sự mở rộng**.

## 2. Lỗi bộ kiểm tra tìm thấy

| #   | Lỗi                                                                                                                                                                                                                                                                                                                    | Mức |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 1   | Khi quỹ tiền mặt đã hết (âm) mà thiết lập "chặn chi vượt quỹ" đang **tắt**, khách trả hàng hoàn tiền mặt vẫn bị chặn (`CASH_OVERDRAFT`). Phiếu chi và phiếu nhập thì không bị chặn. Chỗ sửa: `apps/api/src/modules/sales/return.handler.ts` — chỉ khai `cashLimitFunds` khi bật `block_cash_overdraft`, như phiếu chi. | Vừa |

## 3. Đề xuất thứ tự làm tiếp

Xếp theo: cửa hàng tạp hóa dùng hằng ngày nhất → ít đụng phần ghi sổ nhất.

1. **Sửa lỗi #1** (nhỏ, nửa buổi).
2. **Chuyển dữ liệu từ KiotViet** (S22 — đang làm ở luồng riêng) + nhập / xuất Excel bảng giá.
3. **Khuyến mại** cơ bản: giảm giá theo hàng / nhóm hàng / tổng hóa đơn, mua X tặng Y, có thời hạn và chi nhánh áp dụng.
4. **Thanh toán QR tự xác nhận** (VietQR + báo có ngân hàng) — thu ngân đỡ phải xem điện thoại khách.
5. **Tích điểm / đổi điểm** cho khách quen (cột điểm đã có sẵn trong nhóm khách).
6. **Báo cáo xuất – nhập – tồn theo kỳ**, báo cáo nhân viên bán hàng.
7. **Hàng combo** (CSDL đã có, chỉ cần màn hình + bán).
8. **Đặt hàng + tiền cọc**, đặt hàng nhập gửi NCC (GĐ2).
9. Lô – hạn sử dụng (nếu bán sữa, thực phẩm có hạn) · hóa đơn điện tử (khi cần xuất hóa đơn) — GĐ2.
10. Để sau cùng / có thể không cần: giao hàng, bán online đa sàn, chấm công – tính lương.

## 4. Bộ kiểm tra tự động `pnpm kiem-tra`

- Chạy như một nhân viên: tạo thu ngân + máy bán → tạo hàng (chai / lốc) → NCC, khách → nộp quỹ → nhập 120 chai → trả NCC 5 →
  mở ca → bán lẻ, bán nợ, thử các lỗi phải bị chặn, bấm 2 lần, hủy, trả hàng → đồng bộ máy bán → xuất hủy, kiểm kho, chuyển chi nhánh
  → thu nợ, phiếu chi → kết ca → 6 báo cáo → kiểm bất biến sổ sách.
- **Sau mỗi bước so con số** (tồn kho từng chi nhánh, nợ khách, nợ NCC), không chỉ xem "có chạy không".
- Mặc định tự tạo CSDL riêng `kiot_kiemtra` → không đụng dữ liệu thật. Kiểm app đang chạy: `pnpm kiem-tra --url http://... --user admin --mat-khau ... --dong-y`
  (sẽ tạo dữ liệu thử có chữ `[KIỂM TRA …]`, nên dùng trên bản chạy thử).
- Kết quả ghi ở `tooling/kiem-tra/ket-qua/<giờ>.md`. Lần chạy 02/12/2026: **43 đạt · 1 hỏng** (lỗi #1).
- Agent `kiem-tra-app` (`.claude/agents/kiem-tra-app.md`): bảo Claude "kiểm tra app" → tự chạy bộ kiểm, đọc kết quả, tìm nguyên nhân lỗi
  và cập nhật bảng này.
