# Chạy app thật trên Mac mini (S21)

Tài liệu cho người vận hành. Mỗi lệnh chạy trong Terminal, ở thư mục code (`cd ~/kiot-dvnn`).
Có 2 môi trường chạy song song trên cùng máy: **chinh** (chính thức) và **thu** (thử nghiệm — thử bản mới trước khi đưa vào chính thức).

## 0. Thử nhanh trên Mac (chưa có tên miền) — khoảng 20 phút

1. Tải **Docker Desktop** cho Mac chip Apple: https://www.docker.com/products/docker-desktop/ → mở file `.dmg`, kéo vào Applications, mở Docker,
   bấm đồng ý tới khi thấy biểu tượng cá voi đứng yên trên thanh menu. (Settings › Resources › Memory: 8 GB nếu máy 16 GB.)
2. Mở **Terminal** (Cmd + Space, gõ Terminal), dán từng dòng rồi Enter:

   ```bash
   cd ~ && curl -L https://github.com/natuancn85-gif/kiot-dvnn/archive/refs/heads/main.tar.gz | tar xz && mv kiot-dvnn-main kiot-dvnn
   cd ~/kiot-dvnn && DU_LIEU_DEMO=1 bash infra/scripts/cai-dat.sh thu
   bash infra/scripts/mo-internet.sh thu
   ```

   Dòng 2 lần đầu mất 5–10 phút (tải và đóng gói). Dòng 3 in ra **2 địa chỉ** dạng `https://….trycloudflare.com`:
   trang quản lý và màn hình bán hàng — mở được từ **điện thoại, máy tính ở bất cứ đâu** (có HTTPS, không cần tên miền, không mở cổng router).

3. Đăng nhập dữ liệu mẫu: `admin` / `123456` (Chủ cửa hàng — app bắt bật xác thực 2 lớp trước: cài **Google Authenticator** trên điện thoại,
   Tài khoản › Bật xác thực 2 lớp › nhập khóa hiện ra vào app › nhập mã 6 số). Tài khoản `quanly`, `thungan` cùng mật khẩu `123456`.
   **Đổi mật khẩu cả 3 tài khoản ngay** (Tài khoản › Đổi mật khẩu) vì địa chỉ đã mở ra Internet.
4. Máy bán: mở địa chỉ màn hình bán hàng trên máy tính / máy tính bảng ở quầy → đăng nhập `thungan` (không cần mã máy; hoặc bấm "Bán hàng" ở trang quản lý là vào thẳng) → trình duyệt hỏi
   "Cài đặt app" thì bấm đồng ý (bán được cả khi mất mạng).

Lưu ý khi thử:

- Địa chỉ `trycloudflare.com` **đổi mỗi lần Mac / Docker khởi động lại** → chạy lại `bash infra/scripts/mo-internet.sh thu` để lấy địa chỉ mới
  (điền Telegram trong `infra/.env.thu` thì địa chỉ tự nhắn về điện thoại). Dùng thật lâu dài → mua tên miền (mục 5), địa chỉ cố định.
- Tắt địa chỉ Internet: `bash infra/scripts/mo-internet.sh thu tat`. Trong mạng nội bộ luôn vào được `http://<tên máy>.local:8090` (quản lý),
  `:8091` (bán hàng) — tên máy xem ở Cài đặt › Chung › Chia sẻ.
- Cài bằng file tải về (không qua git) thì cập nhật bản mới bằng cách tải lại (dòng 1, xóa thư mục cũ trước, **giữ lại** `infra/.env.thu`) rồi
  `bash infra/scripts/trien-khai.sh thu`. Khi dùng thật nên cài git (`xcode-select --install`) và `git clone` như mục 2.

## 1. Gồm những gì

```
Internet ──(HTTPS, Cloudflare Tunnel)──┐
Mạng nội bộ cửa hàng ── :8080 / :8081 ─┤
                                        ▼
                              web (Caddy) — trang quản lý :80, màn hình bán hàng :81, nén, chia tải
                                ├── api-a ┐ 2 bản API thay phiên: cập nhật bản này thì bản kia phục vụ
                                ├── api-b ┘
                              viec-nen — tính lại giá vốn, kiểm bất biến đêm, gửi thông báo / sự kiện
                              db (PostgreSQL 16) ── sao-luu ── ổ ngoài (WAL mỗi ≤ 1 phút + bản nền hằng đêm + pg_dump)
                              redis                    └── ổ dự phòng thứ 2 (chép mỗi tuần, cất nơi khác)
                              canh-bao — nhắn Telegram khi có chuyện
```

| Mục tiêu (chủ dự án chốt) | Đo được khi thử (02/12/2026, máy thử 4 nhân)                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Mất dữ liệu tối đa 5 phút | ổ ngoài: ≤ 1 phút (WAL đẩy mỗi phút)                                                                               |
| Khôi phục ≤ 1 giờ         | 70.000 hóa đơn: dựng lại + chạy WAL 15–20 giây; quay về đúng 1 thời điểm: 37 giây (cả tắt/bật app)                 |
| Cập nhật không gián đoạn  | 6 máy bán liên tục trong lúc cập nhật: 19.121 hóa đơn, **0 lỗi**; khởi động lại riêng CSDL (hiếm khi cần): ~7 giây |

## 2. Chuẩn bị Mac mini (1 lần)

1. **Không cho máy ngủ**: Cài đặt hệ thống › Năng lượng: bật "Ngăn tự động ngủ khi màn hình tắt", bật "Khởi động lại tự động sau khi mất điện".
   Nên có **UPS** (bộ lưu điện) — mất điện đột ngột vẫn không mất dữ liệu đã ghi, nhưng tránh được việc máy tắt giữa giờ bán.
2. **Tự đăng nhập** sau khi khởi động (Docker Desktop chỉ chạy khi có người đăng nhập): Cài đặt › Người dùng & Nhóm › Tự động đăng nhập.
   (macOS chỉ cho bật khi FileVault tắt — nếu muốn giữ FileVault, sau mỗi lần mất điện phải ra máy nhập mật khẩu.)
3. **Docker Desktop** (bản cho chip Apple): Settings › General: bật "Start Docker Desktop when you sign in";
   Resources: Memory **8 GB**, CPU 6, Disk 100 GB; Resources › File sharing: thêm `/Volumes` (để dùng ổ sao lưu ngoài).
4. **Ổ sao lưu ngoài** (SSD USB, ≥ 500 GB, định dạng APFS, tên `SaoLuu`) — luôn cắm. Ổ hỏng / rút → Telegram báo "sao lưu lỗi".
5. Lấy code: `git clone https://github.com/natuancn85-gif/kiot-dvnn.git ~/kiot-dvnn`.

## 3. Cài lần đầu

```bash
cd ~/kiot-dvnn
THU_MUC_SAO_LUU=/Volumes/SaoLuu/kiot-chinh bash infra/scripts/cai-dat.sh chinh
THU_MUC_SAO_LUU=/Volumes/SaoLuu/kiot-thu DU_LIEU_DEMO=1 bash infra/scripts/cai-dat.sh thu    # môi trường thử, có dữ liệu mẫu
```

- Lệnh tự tạo `infra/.env.chinh` (mật khẩu ngẫu nhiên), build, tạo bảng, bật app. Mất ~5 phút lần đầu.
- **Chép `infra/.env.chinh` cất riêng** (USB / trình quản lý mật khẩu) — cần khi phải cài lại máy (trong đó có khóa giải mã mã 2 lớp đã cài).
- Mở thử trong mạng nội bộ: `http://<tên máy>.local:8080` (quản lý), `:8081` (bán hàng). Môi trường thử: `:8090`, `:8091`.
- Môi trường thử có dữ liệu mẫu (admin / quanly / thungan — mật khẩu `123456`, **đổi ngay**). Môi trường chính: chi nhánh, tài khoản, hàng hóa
  được tạo khi chuyển dữ liệu từ KiotViet (S22) — trước đó môi trường chính để trống.
- Đăng nhập Chủ cửa hàng lần đầu → app **bắt bật xác thực 2 lớp** (Tài khoản › Bật xác thực 2 lớp: thêm khóa vào Google Authenticator,
  nhập mã 6 số) rồi mới dùng được.

## 4. Telegram (cảnh báo vào điện thoại)

1. Trong Telegram nhắn `@BotFather` → `/newbot` → đặt tên → nhận **token** (dạng `123456:ABC…`).
2. Nhắn 1 tin bất kỳ cho bot vừa tạo (hoặc thêm bot vào nhóm quản lý rồi nhắn trong nhóm).
3. Mở `https://api.telegram.org/bot<token>/getUpdates` trong trình duyệt → tìm `"chat":{"id": …}` → đó là **chat id** (nhóm thì số âm).
4. Điền `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` trong `infra/.env.chinh` → `bash infra/scripts/trien-khai.sh chinh`. Bot nhắn "🟢 Dịch vụ cảnh báo đã bật".

Bot nhắn khi: API không trả lời; chậm (95% yêu cầu trong 1 phút > 1,5 giây — đổi bằng `NGUONG_P95_GIAY`) hoặc lỗi máy chủ > 5%; chờ khóa CSDL lâu / deadlock; hàng đợi kẹt; máy bán mất kết nối > 20 phút
trong giờ bán (7h–22h); hóa đơn offline lỗi; sao lưu lỗi / trễ; ổ sao lưu còn < 10%. Hết lỗi → nhắn "✅ đã ổn". **7 giờ sáng**: tóm tắt ngày
(kiểm bất biến đêm qua, sao lưu, máy bán, Chủ cửa hàng đã bật 2 lớp chưa). Môi trường thử ghi "[THỬ NGHIỆM]" ở đầu tin.

## 5. Tên miền + HTTPS (Cloudflare Tunnel — không mở cổng trên router)

1. Mua tên miền (vd. ở Cloudflare Registrar, ~250 nghìn/năm) hoặc chuyển DNS tên miền sẵn có về Cloudflare (gói Free).
2. Cloudflare › Zero Trust › Networks › Tunnels › **Create tunnel** (Cloudflared) → đặt tên `kiot-chinh` → chép **token** (chuỗi dài sau `--token`).
3. Trong tunnel › Public hostnames, thêm:
   - `quanly.<tên miền>` → Service `http://web:8180`
   - `banhang.<tên miền>` → Service `http://web:8181`
4. Điền `CF_TUNNEL_TOKEN=<token>` và `COMPOSE_PROFILES=cloudflare` trong `infra/.env.chinh` → `bash infra/scripts/trien-khai.sh chinh`
   → `bash infra/scripts/ghi-dia-chi-ban-hang.sh chinh https://banhang.<tên miền>` (nút "Bán hàng" trên trang quản lý mở đúng địa chỉ).
5. Máy bán ở chi nhánh mở `https://banhang.<tên miền>` → "Cài đặt app" (PWA). Môi trường thử: tạo tunnel thứ 2 (`thu-quanly…`, `thu-banhang…`)
   với token riêng trong `infra/.env.thu`.

Nên bật thêm Cloudflare › Security › WAF "Bot Fight Mode"; không cần mở cổng nào trên router.

## 6. Ổ dự phòng (chủ dự án chọn **không** sao lưu lên mạng)

Ổ sao lưu luôn cắm cạnh Mac mini bảo vệ khi **ổ trong Mac mini** hỏng. Để phòng mất / cháy / trộm **cả máy lẫn ổ**, dùng thêm **ổ dự phòng thứ 2**
(SSD USB, cùng dung lượng) cất ở nơi khác:

1. Mỗi tuần 1 lần cắm ổ dự phòng (tên `DuPhong`) vào Mac mini, chạy: `bash infra/scripts/chep-o-du-phong.sh chinh /Volumes/DuPhong`
   (lần đầu vài phút, các lần sau chỉ chép tệp mới — vài chục giây). Xong rút ổ, mang cất.
2. Quá 8 ngày chưa chép → tóm tắt Telegram 7 giờ sáng nhắc.
3. Mất cả máy lẫn ổ sao lưu → dữ liệu khôi phục được tới **lần chép ổ dự phòng gần nhất** (tối đa ~1 tuần), không phải 1 phút.

Muốn an toàn hơn về sau: bật sao lưu lên Backblaze B2 (mã hóa, ~ vài chục nghìn đồng/tháng) — điền `B2_BUCKET`, `B2_KEY_ID`, `B2_KEY` và thêm `b2`
vào `COMPOSE_PROFILES` trong `infra/.env.chinh`, chạy `trien-khai.sh`. Phần này đã làm sẵn, đang tắt.

## 7. Việc thường ngày

| Việc                                     | Lệnh                                                                 | Ghi chú                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Mở ra Internet bằng địa chỉ tạm (thử)    | `bash infra/scripts/mo-internet.sh thu` (tắt: thêm `tat`)            | địa chỉ đổi khi khởi động lại; dùng thật → tên miền (mục 5)                      |
| Xem tình trạng                           | `bash infra/scripts/trang-thai.sh chinh`                             | dịch vụ, bản đang chạy, sao lưu, ổ đĩa, hóa đơn hôm nay                          |
| **Cập nhật bản mới**                     | `git pull && bash infra/scripts/trien-khai.sh thu` → thử → `… chinh` | không gián đoạn: thay API từng bản, giao diện chép đè, CSDL không khởi động lại  |
| Quay lại bản trước                       | `git checkout <mã bản cũ> && bash infra/scripts/trien-khai.sh chinh` | chỉ khi bản mới không thêm bảng / cột mà bản cũ không hiểu                       |
| Chép ổ dự phòng (**mỗi tuần**)           | `bash infra/scripts/chep-o-du-phong.sh chinh /Volumes/DuPhong`       | rút ổ, cất nơi khác (mục 6)                                                      |
| Diễn tập khôi phục (**mỗi tháng 1 lần**) | `bash infra/scripts/dien-tap-khoi-phuc.sh chinh`                     | dựng bản tạm từ ổ sao lưu, kiểm bất biến, so số liệu — không đụng CSDL đang chạy |
| Khởi động lại CSDL                       | `bash infra/scripts/khoi-dong-lai-csdl.sh chinh`                     | chỉ khi cập nhật báo "⚠ Ảnh CSDL có bản mới"; làm lúc vắng khách (~7 giây)       |
| Đặt lại mật khẩu / 2 lớp                 | `bash infra/scripts/dat-lai-dang-nhap.sh chinh <tên đăng nhập>`      | thêm `--giu-2-lop` nếu chỉ quên mật khẩu                                         |
| Xem nhật ký 1 dịch vụ                    | `docker compose -p kiot logs --tail 100 api-a`                       | dịch vụ: api-a, api-b, viec-nen, web, db, sao-luu, len-mang, canh-bao            |

## 8. Khi có sự cố

| Chuyện                                | Làm gì                                                                                                                                                                                                                                                           |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mất điện / mất mạng                   | Máy bán tự bán offline. Có điện / mạng lại: Mac mini tự bật, Docker tự chạy app, máy bán tự gửi hóa đơn. Xem Telegram.                                                                                                                                           |
| Nhập nhầm hàng loạt / dữ liệu hỏng    | `bash infra/scripts/khoi-phuc.sh chinh "2026-12-02 15:30"` — quay CSDL về thời điểm đó (giờ VN). Dữ liệu trước khi quay được giữ trong volume `kiot_pgdata_truoc_<giờ>`. Máy bán đang offline vẫn gửi hóa đơn lên sau đó.                                        |
| Ổ trong Mac mini hỏng, ổ sao lưu còn  | Cài lại Mac mini (mục 2) → chép lại `infra/.env.chinh` đã cất → `bash infra/scripts/cai-dat.sh chinh` → `bash infra/scripts/khoi-phuc.sh chinh moi-nhat`                                                                                                         |
| Mất cả Mac mini và ổ sao lưu          | Máy mới (mục 2) → chép `infra/.env.chinh` đã cất, sửa `THU_MUC_SAO_LUU` trỏ tới ổ dự phòng (`/Volumes/DuPhong/kiot-chinh`) → `bash infra/scripts/cai-dat.sh chinh` → `bash infra/scripts/khoi-phuc.sh chinh moi-nhat` (mất dữ liệu sau lần chép ổ dự phòng cuối) |
| Telegram "API không trả lời" cả 2 bản | `bash infra/scripts/trang-thai.sh chinh`, xem nhật ký api-a; thử `bash infra/scripts/trien-khai.sh chinh`                                                                                                                                                        |
| Quên mật khẩu / mất điện thoại 2 lớp  | `bash infra/scripts/dat-lai-dang-nhap.sh chinh <tên đăng nhập>` → in mật khẩu mới, tắt 2 lớp, đăng xuất mọi máy; đăng nhập rồi đổi mật khẩu, bật lại 2 lớp                                                                                                       |
| Đăng nhập báo "tạm khóa"              | Sai mật khẩu 5 lần trong 15 phút → chờ hết thời gian ghi trên màn hình                                                                                                                                                                                           |

## 9. Bảo mật đã bật

- Chỉ vào từ Internet qua Cloudflare Tunnel (HTTPS); router không mở cổng.
- Chủ cửa hàng bắt buộc xác thực 2 lớp (`OWNER_2FA_REQUIRED=1`); sai mật khẩu 5 lần / 15 phút → tạm khóa tên đăng nhập.
- App dùng tài khoản CSDL riêng `kiot_app` (không phải quản trị): không sửa / xóa được nhật ký thao tác, không xóa được sổ kho / công nợ / quỹ.
- Mật khẩu, khóa bí mật nằm trong `infra/.env.<môi trường>` (không đưa lên GitHub). Ổ sao lưu / ổ dự phòng chứa toàn bộ dữ liệu — cất nơi có khóa.
