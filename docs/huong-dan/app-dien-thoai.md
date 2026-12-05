# App điện thoại / máy tính bảng (iOS, Android) — CR-052

App gồm **Bán hàng** và **Quản lý**, dùng chung dữ liệu với bản web: cùng 1 máy chủ cửa hàng (Mac mini), bán trên app hiện ngay
trên web và ngược lại. Mất mạng vẫn bán được (như máy bán trên trình duyệt), có mạng lại tự gửi.

## 0. Cần có trước

| Việc                      | Ghi chú                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| Địa chỉ HTTPS cố định     | Tên miền + Cloudflare Tunnel (`docs/trien-khai/README.md` mục 5). Địa chỉ `trycloudflare.com` chỉ để thử. |
| Máy Mac + Xcode           | Bắt buộc để build iOS (App Store → Xcode). Android build được trên Mac / Windows bằng Android Studio.     |
| Tài khoản Apple Developer | 99 USD/năm — https://developer.apple.com/programs/ (đưa lên App Store, hoặc phát nội bộ qua TestFlight).  |
| Tài khoản Google Play     | 25 USD một lần — https://play.google.com/console/signup                                                   |
| Node 22, pnpm (đã có)     | Như chạy bản web.                                                                                         |

## 1. Đặt tên app (1 lần, trước lần đầu đưa lên store)

Sửa `apps/mobile/capacitor.config.ts`: `appId` (mã duy nhất, vd. `vn.tencongty.banhang` — **đưa lên store rồi không đổi được**)
và `appName` (tên hiện dưới biểu tượng). Sau đó chạy lại mục 2.

Biểu tượng + màn hình chờ: thay `apps/mobile/assets/icon-only.png` (1024×1024) và `assets/splash.png` (2732×2732) nếu muốn, rồi
`cd apps/mobile && npx @capacitor/assets generate --iconBackgroundColor '#1e40af' --splashBackgroundColor '#1e40af'`.

## 2. Build giao diện vào app (mỗi lần có bản mới)

```bash
cd ~/kiot-dvnn
git pull && pnpm install
pnpm --filter @kiot/mobile sync      # build trang quản lý + bán hàng vào app, chép sang ios/ và android/
```

## 3. Android

1. Cài **Android Studio** (https://developer.android.com/studio), mở 1 lần cho nó tải bộ công cụ.
2. `pnpm --filter @kiot/mobile android` → Android Studio mở dự án. Cắm điện thoại (bật "Gỡ lỗi USB") → bấm ▶ để chạy thử.
3. Đưa lên Play Store: **Build › Generate Signed App Bundle** → tạo khóa ký (cất kỹ file khóa + mật khẩu, mất là không cập nhật
   app được nữa) → được file `.aab` → Play Console › Tạo ứng dụng › Thử nghiệm nội bộ (cho nhân viên dùng trước) → tải `.aab` lên.

## 4. iOS (iPhone, iPad)

1. Cài **Xcode** từ App Store trên Mac, mở 1 lần, đăng nhập Apple ID (Xcode › Settings › Accounts).
2. `pnpm --filter @kiot/mobile ios` → Xcode mở dự án. Chọn **App** › Signing & Capabilities › Team = tài khoản Apple Developer.
3. Cắm iPhone → chọn máy ở thanh trên → ▶ để chạy thử.
4. Đưa lên: **Product › Archive** → Distribute App → App Store Connect → vào https://appstoreconnect.apple.com phát qua
   **TestFlight** cho nhân viên (không cần duyệt lâu) hoặc gửi duyệt lên App Store.

## 5. Dùng app

1. Mở app lần đầu → nhập **địa chỉ cửa hàng** (vd. `quanly.cuahang.vn`) → Tiếp tục.
2. Đăng nhập: **Đăng nhập** vào Quản lý, **Bán hàng** vào thẳng màn hình bán. App nhớ phần dùng lần trước.
3. Từ màn hình bán sang quản lý: ☰ › **Trang quản lý**. Từ quản lý sang bán: nút **Bán hàng** trên thanh trên.
4. Đổi cửa hàng: trang đăng nhập › **Đổi địa chỉ cửa hàng** (không cho đổi khi còn hóa đơn offline chưa gửi).

## 6. Máy chủ

Không cần cấu hình thêm: API luôn cho app gọi vào (`capacitor://localhost`, `https://localhost`). Cập nhật máy chủ lên bản có
CR-052 (`bash infra/scripts/trien-khai.sh chinh`) trước khi phát app.

## 7. Chưa có trong bản này

In qua máy in Bluetooth / máy in mạng từ app, quét mã vạch bằng camera, bố cục riêng cho điện thoại màn nhỏ (máy tính bảng dùng
tốt nhất), thông báo đẩy. Bàn phím quét mã vạch kiểu USB / Bluetooth (giả bàn phím) dùng được như trên máy tính.
