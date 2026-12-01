# Hướng dẫn in ấn (S16)

Áp dụng cho máy bán hàng (POS) và màn hình quản lý. App in **qua trình duyệt** (Chrome / Edge) — không cần cài phần mềm in riêng.

## 1. Khổ giấy

| Khổ             | Dùng cho                                                            | Chọn ở đâu                                |
| --------------- | ------------------------------------------------------------------- | ----------------------------------------- |
| K80 (cuộn 80mm) | Hóa đơn, phiếu trả hàng, phiếu bàn giao ca                          | Máy bán: ô **Khổ in** cạnh nút Thanh toán |
| K57 (cuộn 58mm) | Hóa đơn máy in nhỏ                                                  | Máy bán: ô **Khổ in**                     |
| A4              | Hóa đơn giao hàng / công ty, phiếu nhập, chuyển, kiểm kho, xuất hủy | Mặc định của phiếu kho                    |
| A5              | Phiếu thu / chi                                                     | Mặc định                                  |
| Tem nhãn        | Tem mã vạch (mẫu 50×30mm)                                           | Hàng hóa → chọn hàng → **In tem mã**      |

Mẫu in sửa ở **Thiết lập → Mẫu in**: bấm "Tạo mẫu riêng" ở loại chứng từ cần sửa → sửa HTML (bên phải có **xem trước** bằng dữ liệu mẫu,
danh sách biến ở mục "Biến dùng được") → Lưu. Mẫu "Chi nhánh này" được ưu tiên hơn mẫu dùng chung; chưa có mẫu riêng thì in bằng mẫu gốc.
"Đặt lại mẫu gốc" đưa nội dung về mẫu chuẩn. Mỗi loại chứng từ tối đa 5 mẫu.

Cú pháp mẫu:

- `{Ten_Bien}` — giá trị (đã chống chèn mã HTML).
- `{Lap_Dong}…{Het_Lap_Dong}` — lặp từng dòng hàng (trong khối dùng `{STT}`, `{Ten_Hang}`, `{So_Luong}`…).
- `{Neu_Ten_Bien}…{Het_Neu_Ten_Bien}` — chỉ hiện khi biến có giá trị (vd. dòng "Giảm giá" chỉ in khi có giảm giá).
- Biến đuôi `_SVG` (vd. `{Ma_Vach_SVG}`) là hình — in nguyên.

## 2. In thẳng không hỏi (`--kiosk-printing`)

Mặc định trình duyệt mở hộp "In" mỗi lần. Ở máy bán nên chạy Chrome với chế độ in thẳng ra **máy in mặc định**:

1. Đặt máy in hóa đơn làm **máy in mặc định** của Windows (Cài đặt → Máy in → Đặt làm mặc định). Tắt "Cho phép Windows quản lý máy in mặc định".
2. Trong driver máy in: chọn khổ giấy 80mm (hoặc 58mm), lề 0.
3. Tạo lối tắt Chrome trên màn hình, chuột phải → Properties → ô **Target** thêm vào cuối:

   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --app=https://<địa chỉ máy bán>
   ```

   (`--app` mở cửa sổ gọn không thanh địa chỉ; có thể thêm `--kiosk` để toàn màn hình.)

4. Đóng **hết** cửa sổ Chrome rồi mở lại bằng lối tắt này. In thử 1 hóa đơn: không hiện hộp in là đúng.

Lưu ý: chế độ này áp dụng cho mọi trang mở trong lần chạy Chrome đó — chỉ dùng ở máy bán. Máy quản lý in A4 nên giữ hộp in để chọn máy in.

## 3. Mở ngăn kéo tiền

Có 2 cách, tùy máy in:

- **Cách 1 (khuyên dùng)**: ngăn kéo cắm vào cổng RJ11 của máy in hóa đơn → trong driver máy in (Printer Properties → Device Settings /
  Cash Drawer) chọn **"Open cash drawer: Before printing"** (tên mục tùy hãng). Ngăn kéo tự mở mỗi lần in hóa đơn.
- **Cách 2**: máy in nối máy tính qua **USB-Serial / cổng COM** và hỗ trợ lệnh ESC/POS (đa số máy in nhiệt Xprinter, Epson TM, Rongta…).
  Ở máy bán tích **"Mở ngăn kéo khi thu tiền mặt"** (chỉ hiện trên Chrome / Edge máy tính) → trình duyệt hỏi chọn cổng máy in một lần.
  Sau đó mỗi hóa đơn có thu tiền mặt sẽ gửi lệnh mở ngăn kéo (`ESC p 0`). Máy in chỉ nối USB thường (không phải cổng COM) → dùng cách 1.

## 4. Gỡ lỗi nhanh

| Hiện tượng                    | Cách xử lý                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| In ra giấy trắng / chữ bị cắt | Driver chọn đúng khổ 80/58mm, lề 0; trong hộp in Chrome bỏ "Đầu trang và chân trang"             |
| Vẫn hiện hộp in               | Chrome còn cửa sổ cũ chạy nền — tắt hết (kể cả biểu tượng góc phải màn hình) rồi mở bằng lối tắt |
| Không mở ngăn kéo             | Cách 1: kiểm mục Cash Drawer trong driver; cách 2: bỏ tích rồi tích lại để chọn đúng cổng COM    |
| Mất mạng                      | Máy bán in bằng mẫu đã lưu lần trước (hoặc mẫu gốc)                                              |
