# Chuyển dữ liệu từ KiotViet (S22)

Công cụ: `pnpm chuyen-du-lieu` (mã ở `tooling/chuyen-du-lieu/`). Chỉ **đọc** KiotViet, ghi vào app qua API thật
(đúng quyền, đúng bộ ghi sổ). Mặc định **chạy thử** (không ghi gì vào app); thêm `--ghi` để nhập thật.

## Chuyển những gì

| KiotViet                                         | App                                                                | Cách nhập                                               |
| ------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------- |
| Chi nhánh                                        | Chi nhánh (ghép theo tên; thiếu thì tạo mã `KV1`, `KV2`…)          | `POST /platform/branches`                               |
| Nhóm hàng, thương hiệu, hàng hóa, đơn vị quy đổi | Hàng hóa                                                           | chức năng Nhập Excel của app (`duplicate=REPLACE_NAME`) |
| Tồn kho + giá vốn từng chi nhánh                 | Phiếu **kiểm kho đầu kỳ** (giá vốn nhập tay), ≤ 1.000 dòng / phiếu | `POST /inventory/stocktakes`                            |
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

Tham số khác: `--ghep "Tên CN KiotViet=Tên hoặc mã CN app"` (ghép tay, lặp được), `--khong-tao-chi-nhanh`, `--tai-khoan`, `--ra <thư mục>`.

Xác thực 2 lớp: app bắt Chủ cửa hàng bật 2 lớp. Đã bật → đặt `APP_2FA_KHOA=<khóa base32>` (công cụ tự tính mã) hoặc `APP_OTP=<mã 6 số>`.
Chưa bật → thêm `--bat-2fa`: công cụ bật luôn và ghi khóa vào `<thư mục kết quả>/xac-thuc-2-lop.txt` để thêm vào ứng dụng xác thực trên điện thoại.

Chạy lại `--ghi` an toàn: hàng / khách / NCC cập nhật theo mã; phiếu tồn đầu dùng khóa sinh từ nội dung (gửi lại → kết quả cũ);
nợ đã đúng thì bỏ qua. Cuối mỗi lần chạy có bảng **đối chiếu** (số mã, tổng tồn từng chi nhánh, tổng nợ) KiotViet ↔ app.

Thử không cần KiotViet thật: `tsx tooling/chuyen-du-lieu/kiotviet-gia.ts 3999` rồi đặt `KV_URL_XAC_THUC=KV_URL_API=http://localhost:3999`.
