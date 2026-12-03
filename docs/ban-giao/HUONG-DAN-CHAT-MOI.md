# Bàn giao sang đoạn chat mới — 03/12/2026

Dùng file này khi mở một đoạn chat Claude mới để kiểm tra lại / làm tiếp dự án. Mọi thứ cần biết đã nằm trong repo
(`CLAUDE.md`, `docs/`), trên GitHub và trên Mac mini — xóa dự án Claude cũ không làm mất code, dữ liệu hay sao lưu.

## 1. Cách mở chat mới

**Cách A — trên web (claude.ai/code):** tạo phiên mới, chọn repo `natuancn85-gif/kiot-dvnn`, dán khối "Lời nhắn cho Claude" ở mục 6.
Muốn Claude kiểm Mac mini thì bật Remote Control / kết nối máy và chọn thư mục `~/kiot-dvnn-main`.

**Cách B — ngay trên Mac mini:** mở Claude Code (app desktop hoặc Terminal), chọn thư mục `~/kiot-dvnn-main`, dán khối ở mục 6.

## 2. Tình trạng hiện tại

- Nhánh `main` = **657f464** (đã gộp đến PR #51). Mac mini đang chạy đúng bản này (bản "thu"), mọi dịch vụ khỏe.
- Đã xong 4 việc chốt ngày 03/12 (CR-032 → CR-035, `docs/ban-giao/H14.md`):
  1. Serial/IMEI chỉ khi chi nhánh bật (Thiết lập › chi nhánh), đủ ở nhập, bán, trả, chuyển, xuất hủy, trả hàng nhập.
  2. Bán khi hết tồn: thiết lập `allow_negative_stock`, mặc định tắt.
  3. Không đổi ngày giao dịch (QĐ-02 giữ nguyên); nợ chuyển từ KiotViet tính số ngày nợ từ ngày gốc.
  4. Phân quyền tài khoản theo vai trò + chi nhánh như KiotViet.
- Test lúc gộp: 197 test đơn vị, 304 test tích hợp, thử tải nhỏ — đều xanh, bất biến 0 lỗi.

## 3. Mac mini

| Việc                        | Lệnh / chỗ                                                                                                                                     |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Mã nguồn (dùng để cập nhật) | `~/kiot-dvnn-main`                                                                                                                             |
| CSDL + sao lưu              | `~/kiot-dvnn` (sao lưu ở `~/kiot-dvnn/infra/sao-luu/thu/`) — **không xóa**                                                                     |
| Cập nhật không gián đoạn    | `export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"; cd ~/kiot-dvnn-main && git pull && bash infra/scripts/trien-khai.sh thu` |
| Xem tình trạng              | `bash infra/scripts/trang-thai.sh thu`                                                                                                         |
| Trang quản lý / bán hàng    | cổng 8090 / 8091; địa chỉ `trycloudflare` đổi mỗi khi máy khởi động lại (xem `trang-thai.sh`)                                                  |
| Máy không có `pnpm`         | dùng `npx -y pnpm@10.28.0`                                                                                                                     |

Bản sao lưu đầy đủ ngay trước lượt chuyển tài khoản: `~/kiot-dvnn/infra/sao-luu/thu/truoc-chuyen-nguoi-dung-20261203.dump`.

## 4. Việc còn treo

1. **Chủ dự án tự chạy** chuyển tài khoản KiotViet + sửa ngày nợ (chỉ 2 phần này, không đụng hàng / tồn / khách):
   `cd ~/kiot-dvnn-main && bash tooling/chuyen-du-lieu/chay-nguoi-dung-ngay-no.sh` — gõ gian hàng `congtydvnn`, Client ID +
   mã bảo mật **mới** của KiotViet, tài khoản admin; xem tóm tắt chạy thử rồi gõ `GHI`. Hướng dẫn: `docs/huong-dan/chuyen-du-lieu-kiotviet.md`.
   Xong thì vào Thiết lập › Người dùng: gán chi nhánh + vai trò, đặt mật khẩu, bật hoạt động cho từng người.
   **Không chạy** lệnh chuyển dữ liệu đầy đủ `chuyen-du-lieu … --ghi` nữa (sẽ ghi đè tên / giá hàng, thêm phiếu tồn đầu).
2. Lần cập nhật 15:14 ngày 03/12 có ~30 giây báo 503 — các lần sau không lặp lại; theo dõi thêm.
3. Đối chiếu KiotViet còn mở: sổ theo dõi ở nhánh `doi-chieu-kiotviet`, thư mục `docs/kiem-tra/doi-chieu-kiotviet/`
   (`khac-biet.md` mục "Gói sửa đề xuất"). Các điểm chưa sửa: KV-044, KV-053 (phần còn lại), KV-054, KV-056, KV-057, KV-064 → 067, KV-072.
   Bảng so sánh tính năng tổng quát: `docs/kiem-tra/so-sanh-kiotviet.md` (bản 02/12, một số dòng đã cũ — serial, combo nay đã có).
4. Câu hỏi còn chờ chủ dự án: KV-039 cần phần nào; có dùng "Gộp đơn" không; QĐ-15 "đóng băng" schema GĐ1.
5. Tài liệu thiết kế chưa chép vào repo (QĐ đầy đủ, đặc tả module) nằm ở **Project Claude khác** tên
   "viêt lai ap dùng cho bán hàng công ty" — giữ project đó. `CLAUDE.md` đã có tóm tắt 1 dòng mỗi QĐ.

## 5. Luật an toàn (giữ nguyên)

- KiotViet và app trên Mac mini có **dữ liệu thật**: Claude chỉ xem; không bấm Lưu / Hoàn thành / Thanh toán / Xóa / Hủy / Nhập file / Gửi,
  không đổi Thiết lập. Thử luồng phải lưu → chạy app cục bộ với dữ liệu demo.
- Claude không gõ mật khẩu, mã bảo mật KiotViet hay mã OTP; không in / đặt mật khẩu thay chủ cửa hàng; không đổi quyền tài khoản thay anh.
- Mac mini: không bao giờ `docker compose down -v`, `db:seed`, xóa volume / CSDL / `~/kiot-dvnn` / thư mục sao lưu.
- Gộp PR / cập nhật Mac mini chỉ khi chủ dự án bảo. Không bỏ qua / tắt test để CI xanh.

## 6. Lời nhắn cho Claude (chép nguyên khối này vào chat mới)

```
Đây là dự án kiot-dvnn (app bán hàng + kho, học nghiệp vụ KiotViet). Trả lời tôi bằng tiếng Việt, ngắn gọn, ít thuật ngữ.
Hãy đọc CLAUDE.md và docs/ban-giao/HUONG-DAN-CHAT-MOI.md trước, giữ đúng mục 5 "Luật an toàn".

Việc của phiên này: KIỂM TRA LẠI, chỉ xem, không sửa dữ liệu thật.
1. Repo: main có đúng 657f464 (hoặc mới hơn)? Chạy pnpm typecheck, pnpm lint, pnpm test, pnpm test:int (CSDL cục bộ) — báo số test xanh/đỏ.
2. Mac mini (nếu kết nối được, thư mục ~/kiot-dvnn-main): chạy bash infra/scripts/trang-thai.sh thu — báo bản đang chạy,
   dịch vụ khỏe chưa, 2 địa chỉ quản lý / bán hàng, bản sao lưu mới nhất.
3. Nếu tôi đã chạy chuyển tài khoản: xem (chỉ đọc) có bao nhiêu người dùng mới ở trạng thái ngừng, chưa gán chi nhánh;
   nhắc tôi việc còn lại ở Thiết lập › Người dùng. Không đổi quyền, không đặt mật khẩu.
4. Liệt kê việc còn treo (mục 4) và đề xuất 2–3 việc nên làm tiếp. Chờ tôi đồng ý trước khi sửa gì.
```
