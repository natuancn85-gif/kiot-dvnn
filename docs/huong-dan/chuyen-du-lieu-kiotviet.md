# Chuyển dữ liệu từ KiotViet (S22)

Công cụ: `pnpm chuyen-du-lieu` (mã ở `tooling/chuyen-du-lieu/`). Chỉ **đọc** KiotViet, ghi vào app qua API thật
(đúng quyền, đúng bộ ghi sổ). Mặc định **chạy thử** (không ghi gì vào app); thêm `--ghi` để nhập thật.

## Chuyển những gì

| KiotViet                                         | App                                                                  | Cách nhập                                               |
| ------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------- |
| Chi nhánh                                        | Chi nhánh (ghép theo tên; thiếu thì tạo mã `KV1`, `KV2`…)            | `POST /platform/branches`                               |
| Nhóm hàng, thương hiệu, hàng hóa, đơn vị quy đổi | Hàng hóa                                                             | chức năng Nhập Excel của app (`duplicate=REPLACE_NAME`) |
| Tồn kho + giá vốn từng chi nhánh                 | Phiếu **kiểm kho đầu kỳ** (giá vốn nhập tay), ≤ 1.000 dòng / phiếu   | `POST /inventory/stocktakes`                            |
| Nhóm khách (cả nhóm chưa có khách — KV-050)      | Nhóm khách (dùng chung toàn chuỗi)                                   | `POST /partners/customer-groups`                        |
| Nhà cung cấp, khách hàng (theo chi nhánh tạo)    | NCC, khách hàng                                                      | Nhập Excel của app                                      |
| Nợ NCC, nợ khách                                 | Phiếu điều chỉnh công nợ (DCN); khách nợ mang "nợ từ ngày" (KV-048)  | `POST /cashbook/debt-adjustments`                       |
| Người dùng (tên đăng nhập, tên, SĐT, email)      | Tài khoản **ngừng hoạt động**, chủ cửa hàng tự đặt mật khẩu (KV-071) | `POST /platform/users`                                  |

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

**Đã chuyển rồi, chỉ làm thêm một phần** — `--chi <bước,…>` (bước: `chi-nhanh`, `hang`, `ton`, `nhom-khach`, `doi-tac`, `no`,
`ngay-no`, `nguoi-dung`). Bỏ `--chi` = làm hết như cũ. Dữ liệu đang dùng thật thì **không** chạy lại toàn bộ (tồn KiotViet đã đổi sẽ
sinh phiếu tồn đầu mới, tên / giá hàng bị ghi đè): chỉ chọn bước cần. `ngay-no` chỉ lập lại phiếu nợ đầu với ngày gốc (số nợ không đổi;
nợ app đã khác KiotViet thì bỏ qua và báo). Có `--chi` thì không tạo chi nhánh mới — chi nhánh chưa ghép được thì dừng.

Trên Mac mini: `bash tooling/chuyen-du-lieu/chay-nguoi-dung-ngay-no.sh` — hỏi thông tin KiotViet + mật khẩu admin (gõ không hiện,
không lưu file), chạy thử `--chi nguoi-dung,ngay-no`, in tóm tắt, gõ `GHI` mới ghi thật.

Chạy lại `--ghi` an toàn: hàng / khách / NCC cập nhật theo mã; phiếu tồn đầu dùng khóa sinh từ nội dung (gửi lại → kết quả cũ);
nợ đã đúng thì bỏ qua. Cuối mỗi lần chạy có bảng **đối chiếu** (số mã, tổng tồn từng chi nhánh, tổng nợ) KiotViet ↔ app.

Thử không cần KiotViet thật: `tsx tooling/chuyen-du-lieu/kiotviet-gia.ts 3999` rồi đặt `KV_URL_XAC_THUC=KV_URL_API=http://localhost:3999`.

**Số ngày nợ (KV-048, CR-033).** Ngày phiếu điều chỉnh vẫn là ngày chuyển (không đổi ngày — chủ dự án chốt 03/12), nhưng phiếu mang
"nợ từ ngày": công cụ đọc hóa đơn KiotViet của từng khách đang nợ, cộng từ mới về cũ đến khi đủ số nợ → ngày hóa đơn đó (khách trả
thì trừ khoản cũ nhất trước — giống app). Số ngày nợ, cảnh báo quá hạn tính từ ngày này. Không muốn đọc hóa đơn (nhanh hơn): `KV_NO_TU_NGAY=0`.
Đã chuyển nợ từ trước bản này (số ngày nợ = 0): chạy thử sẽ báo "N khách … chạy thêm `--sua-ngay-no`"; thêm `--ghi --sua-ngay-no` để
hủy phiếu nợ đầu cũ (ghi đảo hôm nay) và lập lại với ngày nợ gốc — tổng nợ không đổi.

**Người dùng (KV-071, CR-034).** KiotViet Public API chỉ cho tên đăng nhập / tên / SĐT / email (không có vai trò, chi nhánh, mật khẩu).
Tài khoản chưa có trong app được tạo ở trạng thái **ngừng hoạt động** với mật khẩu ngẫu nhiên không ai biết, chi nhánh
`--chi-nhanh-nguoi-dung "<tên hoặc mã>"` (mặc định chi nhánh đầu) và vai trò `--vai-tro-nguoi-dung "<tên>"` (mặc định Thu ngân).
Chủ cửa hàng vào Thiết lập → Người dùng: gán chi nhánh + vai trò (như KiotViet), đặt mật khẩu, rồi bấm cho hoạt động.

## Hạn chế đã biết

- "Nợ từ ngày" chỉ tính cho khách (NCC vẫn tính từ ngày chuyển).

## Danh sách việc ngày chạy thật (KV-047)

Làm theo thứ tự; mỗi bước xong đánh dấu.

1. **Trước 1–2 ngày:** chạy thử trên bản sao (`--ra`), đọc `bao-cao.md`: mục chi nhánh ghép đúng chưa, mục "chi nhánh đã ngừng"
   chọn chi nhánh nhận (hỏi chủ cửa hàng), mục cảnh báo SĐT trùng / mã đổi đuôi `-KV`.
2. **Bản chạy thật không tạo dữ liệu demo** (không chạy `db:seed`) — dữ liệu demo chiếm mã `KH000001`, `NCC000001`… làm mã thật bị
   đổi đuôi `-KV`.
3. Chủ cửa hàng bật xác thực 2 lớp. Sau bước 5: mở từng tài khoản nhân viên vừa chuyển (Thiết lập → Người dùng), gán chi nhánh +
   vai trò, đặt mật khẩu, cho hoạt động.
4. **Chốt sổ KiotViet** cuối ngày (ngừng bán trên KiotViet từ giờ này), xuất báo cáo tồn kho + công nợ cuối ngày để đối chiếu.
5. Chạy `--ghi` (thêm `--chi-nhanh-cu` / `--ghep` như bước 1). Chạy lại được nếu đứt giữa chừng.
6. Đọc bảng **Đối chiếu** cuối báo cáo: số mã hàng, tổng tồn từng chi nhánh, tổng nợ khách / NCC phải ✅. Lệch → xem mục cảnh báo,
   sửa nguồn rồi chạy lại.
7. Kiểm tay 5 hàng + 3 khách nợ nhiều nhất trên cả hai bên.
8. Thiết lập máy in, mẫu in, bảng giá, khuyến mại đang chạy (không chuyển tự động).
9. Sáng hôm sau: mỗi chi nhánh mở máy bán bằng trang quản lý (nút "Bán hàng"), bán thử 1 hóa đơn rồi hủy.
10. Giữ KiotViet ở chế độ chỉ xem ít nhất 1 tháng để tra lịch sử (hóa đơn cũ không chuyển).
