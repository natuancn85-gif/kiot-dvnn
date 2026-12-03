# Chuyển dữ liệu từ KiotViet (S22)

Công cụ: `pnpm chuyen-du-lieu` (mã ở `tooling/chuyen-du-lieu/`). Chỉ **đọc** KiotViet, ghi vào app qua API thật
(đúng quyền, đúng bộ ghi sổ). Mặc định **chạy thử** (không ghi gì vào app); thêm `--ghi` để nhập thật.

## Chuyển những gì

| KiotViet                                         | App                                                                | Cách nhập                                               |
| ------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------- |
| Chi nhánh                                        | Chi nhánh (ghép theo tên; thiếu thì tạo mã `KV1`, `KV2`…)          | `POST /platform/branches`                               |
| Nhóm hàng, thương hiệu, hàng hóa, đơn vị quy đổi | Hàng hóa                                                           | chức năng Nhập Excel của app (`duplicate=REPLACE_NAME`) |
| Tồn kho + giá vốn từng chi nhánh                 | Phiếu **kiểm kho đầu kỳ** (giá vốn nhập tay), ≤ 1.000 dòng / phiếu | `POST /inventory/stocktakes`                            |
| Nhóm khách (cả nhóm chưa có khách — KV-050)      | Nhóm khách (dùng chung toàn chuỗi)                                 | `POST /partners/customer-groups`                        |
| Nhà cung cấp, khách hàng (theo chi nhánh tạo)    | NCC, khách hàng                                                    | Nhập Excel của app                                      |
| Nợ NCC, nợ khách                                 | Phiếu điều chỉnh công nợ (DCN)                                     | `POST /cashbook/debt-adjustments`                       |

Chưa chuyển: hàng combo (app chưa có — GĐ2), điểm tích lũy, bảng giá riêng, hóa đơn / phiếu cũ (lịch sử).

## Chạy

Thông tin KiotViet (Thiết lập → Kết nối API) và mật khẩu app chỉ đặt bằng biến môi trường, **không ghi vào file trong repo**.

```bash
export KV_GIAN_HANG=<tên gian hàng> KV_CLIENT_ID=<client id> KV_CLIENT_SECRET=<mã bảo mật> APP_MAT_KHAU=<mật khẩu admin>
pnpm chuyen-du-lieu --app http://localhost:3000            # chạy thử → tooling/chuyen-du-lieu/ket-qua/<giờ>/bao-cao.md
pnpm chuyen-du-lieu --app http://localhost:3000 --ghi      # nhập thật + đối chiếu
```

Không có API: xuất file Excel từ KiotViet vào một thư mục rồi `pnpm chuyen-du-lieu --excel <thư mục> [--chi-nhanh-ton "Tên CN"]`
(tồn kho của nhiều chi nhánh: đặt tên file `hang-hoa@<Tên chi nhánh>.xlsx`).

**Chi nhánh đã ngừng (KV-046).** Khách / NCC tạo ở chi nhánh KiotViet đã ngừng (không còn trong danh sách chi nhánh) không
còn bị dồn lặng lẽ vào chi nhánh đầu tiên. Báo cáo chạy thử có mục "Khách / NCC của chi nhánh KiotViet đã ngừng" (số lượng + nợ
theo mã chi nhánh cũ). Nhập thật phải chọn một trong hai, thiếu thì công cụ dừng trước khi ghi:

- `--chi-nhanh-cu "<tên hoặc mã chi nhánh app>"` — nhập hết vào chi nhánh đó (SĐT trùng với khách sẵn có ở đó → chuyển vào ghi chú);
- `--bo-chi-nhanh-cu` — bỏ qua (không nhập khách / NCC đó, kể cả nợ).

Tham số khác: `--ghep "Tên CN KiotViet=Tên hoặc mã CN app"` (ghép tay, lặp được), `--khong-tao-chi-nhanh`, `--tai-khoan`, `--ra <thư mục>`.

Xác thực 2 lớp: app bắt Chủ cửa hàng bật 2 lớp. Đã bật → đặt `APP_2FA_KHOA=<khóa base32>` (công cụ tự tính mã) hoặc `APP_OTP=<mã 6 số>`.
Chưa bật → thêm `--bat-2fa`: công cụ bật luôn và ghi khóa vào `<thư mục kết quả>/xac-thuc-2-lop.txt` để thêm vào ứng dụng xác thực trên điện thoại.

Chạy lại `--ghi` an toàn: hàng / khách / NCC cập nhật theo mã; phiếu tồn đầu dùng khóa sinh từ nội dung (gửi lại → kết quả cũ);
nợ đã đúng thì bỏ qua. Cuối mỗi lần chạy có bảng **đối chiếu** (số mã, tổng tồn từng chi nhánh, tổng nợ) KiotViet ↔ app.

Thử không cần KiotViet thật: `tsx tooling/chuyen-du-lieu/kiotviet-gia.ts 3999` rồi đặt `KV_URL_XAC_THUC=KV_URL_API=http://localhost:3999`.

## Hạn chế đã biết

- **Số ngày nợ** (báo cáo tuổi nợ): nợ đầu kỳ vào app bằng một phiếu điều chỉnh mang **ngày chuyển dữ liệu**, nên khách nợ lâu vẫn
  hiện "0 ngày" ở ngày đầu. Đổi ngày phiếu điều chỉnh về quá khứ cần thêm loại phiếu này vào danh sách được đổi giờ (QĐ-02) — chờ chủ
  dự án quyết (KV-048).
- **Tài khoản nhân viên** (KV-071) không chuyển tự động (mỗi người cần mật khẩu riêng): tạo tay ở Thiết lập → Người dùng theo danh sách
  bên dưới.

## Danh sách việc ngày chạy thật (KV-047)

Làm theo thứ tự; mỗi bước xong đánh dấu.

1. **Trước 1–2 ngày:** chạy thử trên bản sao (`--ra`), đọc `bao-cao.md`: mục chi nhánh ghép đúng chưa, mục "chi nhánh đã ngừng"
   chọn chi nhánh nhận (hỏi chủ cửa hàng), mục cảnh báo SĐT trùng / mã đổi đuôi `-KV`.
2. **Bản chạy thật không tạo dữ liệu demo** (không chạy `db:seed`) — dữ liệu demo chiếm mã `KH000001`, `NCC000001`… làm mã thật bị
   đổi đuôi `-KV`.
3. Tạo tài khoản nhân viên + vai trò + chi nhánh được làm (Thiết lập → Người dùng); Chủ cửa hàng bật xác thực 2 lớp.
4. **Chốt sổ KiotViet** cuối ngày (ngừng bán trên KiotViet từ giờ này), xuất báo cáo tồn kho + công nợ cuối ngày để đối chiếu.
5. Chạy `--ghi` (thêm `--chi-nhanh-cu` / `--ghep` như bước 1). Chạy lại được nếu đứt giữa chừng.
6. Đọc bảng **Đối chiếu** cuối báo cáo: số mã hàng, tổng tồn từng chi nhánh, tổng nợ khách / NCC phải ✅. Lệch → xem mục cảnh báo,
   sửa nguồn rồi chạy lại.
7. Kiểm tay 5 hàng + 3 khách nợ nhiều nhất trên cả hai bên.
8. Thiết lập máy in, mẫu in, bảng giá, khuyến mại đang chạy (không chuyển tự động).
9. Sáng hôm sau: mỗi chi nhánh mở máy bán bằng trang quản lý (nút "Bán hàng"), bán thử 1 hóa đơn rồi hủy.
10. Giữ KiotViet ở chế độ chỉ xem ít nhất 1 tháng để tra lịch sử (hóa đơn cũ không chuyển).
