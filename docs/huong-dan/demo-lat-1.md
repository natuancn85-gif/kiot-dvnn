# Bấm thử lát 1 (S05 → S09) — dành cho chủ dự án

Chạy trên máy: `pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm dev` → mở http://localhost:5173.
Tài khoản demo: **admin / 123456** (chủ cửa hàng), **quanly / 123456** (quản lý CN1), **thungan / 123456** (thu ngân CN1).

## 1. Đăng nhập, chi nhánh, quyền
1. Đăng nhập `admin` → chọn **CN1**. Góc trên đổi được chi nhánh.
2. ⚙ Thiết lập → Người dùng: thêm 1 người, gán vai trò **Thu ngân** ở CN1 → đăng xuất, đăng nhập người mới: chỉ thấy menu thu ngân.

## 2. Hàng hóa
1. Hàng hóa → Danh sách hàng hóa → **+ Thêm hàng**: "Bia lon", đơn vị *lon*, giá 15.000; thêm đơn vị quy đổi **Thùng = 24 lon**, giá 330.000.
2. Có sẵn 20 mặt hàng mẫu (mã vạch 893000000xxxx).

## 3. Nhà cung cấp + công nợ đầu kỳ
1. Đối tác → Nhà cung cấp → **+ Nhà cung cấp** "NCC Bia Sài Gòn", SĐT 0909000111.
2. Mở NCC → tab **Nợ cần trả** → **Điều chỉnh** → nợ 5.000.000 (nhập nợ đầu kỳ).

## 4. Nhập hàng (lát 1 hoàn chỉnh)
1. Giao dịch → Nhập hàng → **+ Nhập hàng**.
2. Chọn NCC "NCC Bia Sài Gòn"; ô tìm hàng gõ "Bia" → chọn **Bia lon (Thùng)**; SL 10, đơn giá 240.000.
3. Tích **Vận chuyển** (nếu có) hoặc vào **Chi phí nhập** ở danh sách để tạo; tiền trả NCC 1.000.000 (quỹ Tiền mặt).
4. Khung bên phải tự tính: Tổng tiền hàng → Cần trả NCC → Tính vào công nợ. Cột **Giá vốn mới** = giá vốn sau khi nhập.
5. **Hoàn thành** → về danh sách: phiếu `PN…` trạng thái *Đã nhập hàng*.

Kiểm:
- Hàng hóa → **Tồn kho**: Bia lon tồn 240 (lon). Bấm dòng → **Thẻ kho** có dòng `PN…` +240.
- Nhà cung cấp → nợ = 5.000.000 + (2.400.000 − 1.000.000). Tab **Lịch sử nhập hàng** có phiếu.
- **Sổ quỹ**: có phiếu chi "Chi trả NCC" −1.000.000 (mã = mã phiếu chi tự động).

## 5. Sửa / hủy
1. Mở phiếu nhập → **Mở phiếu** → đổi SL 10 → 12 → **Lưu phiếu**: mã giữ nguyên, tab **Phiên bản** có bản 1. Thẻ kho có −240 (đảo) và +288.
2. Lập 1 phiếu khác rồi **Hủy phiếu** (bắt nhập lý do; chọn hủy kèm phiếu chi): tồn, nợ, quỹ về như trước; ngày nhập gốc giữ nguyên, có dòng đảo ở ngày hủy.
3. **Lưu tạm** (phiếu tạm) không làm đổi tồn; mở lại → **Hoàn thành**.

## 6. Trả nợ NCC
1. Nhà cung cấp → tab Nợ cần trả → **Thanh toán** 2.000.000, "Tự động: trừ phiếu cũ trước" → xem trước phân bổ → Lập phiếu chi.
2. Hoặc "Chọn từng phiếu" để trả đúng phiếu muốn trả.

## 7. Sổ quỹ
- Lọc thời gian / quỹ; 4 ô **quỹ đầu kỳ – tổng thu – tổng chi – tồn quỹ**; **+ Phiếu thu / + Phiếu chi** (chi điện nước…), **Chuyển quỹ** tiền mặt → ngân hàng; bấm phiếu → Hủy / Sửa.

## 8. Giá bán theo giá nhập
- Hàng hóa → Thiết lập giá → thêm bảng giá nguồn **Giá nhập cuối (áp 1 lần)**, công thức +10%, làm tròn trăm → Áp công thức.
