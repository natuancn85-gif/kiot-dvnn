# Chạy app thật trên Mac mini (S21)

Tài liệu cho người vận hành. Mỗi lệnh chạy trong Terminal, ở thư mục code (`cd ~/kiot-dvnn`).
Có 2 môi trường chạy song song trên cùng máy: **chinh** (chính thức) và **thu** (thử nghiệm — thử bản mới trước khi đưa vào chính thức).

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
                              redis                    └── len-mang ── Backblaze B2 (mã hóa)
                              canh-bao — nhắn Telegram khi có chuyện
```

| Mục tiêu (chủ dự án chốt) | Đo được khi thử (02/12/2026, máy thử 4 nhân)                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Mất dữ liệu tối đa 5 phút | ổ ngoài: ≤ 1 phút (WAL đẩy mỗi phút); B2: ≤ 2 phút                                                                 |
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
- **Chép `infra/.env.chinh` cất riêng** (USB / trình quản lý mật khẩu). Trong đó có `SAO_LUU_MAT_KHAU` — mất file này thì bản sao lưu trên mạng **không giải mã được**.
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
   - `quanly.<tên miền>` → Service `http://web:80`
   - `banhang.<tên miền>` → Service `http://web:81`
4. Điền `CF_TUNNEL_TOKEN=<token>` và `COMPOSE_PROFILES=cloudflare` trong `infra/.env.chinh` → `bash infra/scripts/trien-khai.sh chinh`.
5. Máy bán ở chi nhánh mở `https://banhang.<tên miền>` → "Cài đặt app" (PWA). Môi trường thử: tạo tunnel thứ 2 (`thu-quanly…`, `thu-banhang…`)
   với token riêng trong `infra/.env.thu`.

Nên bật thêm Cloudflare › Security › WAF "Bot Fight Mode"; không cần mở cổng nào trên router.

## 6. Sao lưu lên mạng (Backblaze B2)

1. Tạo tài khoản backblaze.com › B2 Cloud Storage › **Create a Bucket** (Private, tên vd. `kiot-sao-luu-<tên cửa hàng>`).
2. Application Keys › **Add a New Application Key**: chỉ cho bucket trên, quyền Read and Write → chép `keyID` + `applicationKey`.
3. Điền `B2_BUCKET`, `B2_KEY_ID`, `B2_KEY`; `COMPOSE_PROFILES=cloudflare,b2` → `bash infra/scripts/trien-khai.sh chinh`.
4. Dữ liệu được **mã hóa trên máy trước khi gửi** (Backblaze không đọc được). Chi phí ~ 6 USD/TB/tháng — vài chục GB đầu gần như 0đ.

Đẩy lên: WAL mỗi phút, bản nền + pg_dump mỗi giờ; WAL trên mạng giữ 35 ngày, bản nền giữ bằng số bản trên ổ ngoài (`GIU_BAN_NEN`, mặc định 7).

## 7. Việc thường ngày

| Việc                                     | Lệnh                                                                 | Ghi chú                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Xem tình trạng                           | `bash infra/scripts/trang-thai.sh chinh`                             | dịch vụ, bản đang chạy, sao lưu, ổ đĩa, hóa đơn hôm nay                          |
| **Cập nhật bản mới**                     | `git pull && bash infra/scripts/trien-khai.sh thu` → thử → `… chinh` | không gián đoạn: thay API từng bản, giao diện chép đè, CSDL không khởi động lại  |
| Quay lại bản trước                       | `git checkout <mã bản cũ> && bash infra/scripts/trien-khai.sh chinh` | chỉ khi bản mới không thêm bảng / cột mà bản cũ không hiểu                       |
| Diễn tập khôi phục (**mỗi tháng 1 lần**) | `bash infra/scripts/dien-tap-khoi-phuc.sh chinh`                     | dựng bản tạm từ ổ sao lưu, kiểm bất biến, so số liệu — không đụng CSDL đang chạy |
| Khởi động lại CSDL                       | `bash infra/scripts/khoi-dong-lai-csdl.sh chinh`                     | chỉ khi cập nhật báo "⚠ Ảnh CSDL có bản mới"; làm lúc vắng khách (~7 giây)       |
| Đặt lại mật khẩu / 2 lớp                 | `bash infra/scripts/dat-lai-dang-nhap.sh chinh <tên đăng nhập>`      | thêm `--giu-2-lop` nếu chỉ quên mật khẩu                                         |
| Xem nhật ký 1 dịch vụ                    | `docker compose -p kiot logs --tail 100 api-a`                       | dịch vụ: api-a, api-b, viec-nen, web, db, sao-luu, len-mang, canh-bao            |

## 8. Khi có sự cố

| Chuyện                                | Làm gì                                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mất điện / mất mạng                   | Máy bán tự bán offline. Có điện / mạng lại: Mac mini tự bật, Docker tự chạy app, máy bán tự gửi hóa đơn. Xem Telegram.                                                                                                    |
| Nhập nhầm hàng loạt / dữ liệu hỏng    | `bash infra/scripts/khoi-phuc.sh chinh "2026-12-02 15:30"` — quay CSDL về thời điểm đó (giờ VN). Dữ liệu trước khi quay được giữ trong volume `kiot_pgdata_truoc_<giờ>`. Máy bán đang offline vẫn gửi hóa đơn lên sau đó. |
| Ổ trong Mac mini hỏng, ổ sao lưu còn  | Cài lại Mac mini (mục 2) → chép lại `infra/.env.chinh` đã cất → `bash infra/scripts/cai-dat.sh chinh` → `bash infra/scripts/khoi-phuc.sh chinh moi-nhat`                                                                  |
| Mất cả Mac mini và ổ sao lưu          | Máy mới (mục 2) → chép `infra/.env.chinh` đã cất → `bash infra/scripts/cai-dat.sh chinh` → `bash infra/scripts/lay-sao-luu-tu-mang.sh chinh` → `bash infra/scripts/khoi-phuc.sh chinh moi-nhat`                           |
| Telegram "API không trả lời" cả 2 bản | `bash infra/scripts/trang-thai.sh chinh`, xem nhật ký api-a; thử `bash infra/scripts/trien-khai.sh chinh`                                                                                                                 |
| Quên mật khẩu / mất điện thoại 2 lớp  | `bash infra/scripts/dat-lai-dang-nhap.sh chinh <tên đăng nhập>` → in mật khẩu mới, tắt 2 lớp, đăng xuất mọi máy; đăng nhập rồi đổi mật khẩu, bật lại 2 lớp                                                                |
| Đăng nhập báo "tạm khóa"              | Sai mật khẩu 5 lần trong 15 phút → chờ hết thời gian ghi trên màn hình                                                                                                                                                    |

## 9. Bảo mật đã bật

- Chỉ vào từ Internet qua Cloudflare Tunnel (HTTPS); router không mở cổng.
- Chủ cửa hàng bắt buộc xác thực 2 lớp (`OWNER_2FA_REQUIRED=1`); sai mật khẩu 5 lần / 15 phút → tạm khóa tên đăng nhập.
- App dùng tài khoản CSDL riêng `kiot_app` (không phải quản trị): không sửa / xóa được nhật ký thao tác, không xóa được sổ kho / công nợ / quỹ.
- Mật khẩu, khóa bí mật nằm trong `infra/.env.<môi trường>` (không đưa lên GitHub). Bản sao lưu trên mạng mã hóa.
