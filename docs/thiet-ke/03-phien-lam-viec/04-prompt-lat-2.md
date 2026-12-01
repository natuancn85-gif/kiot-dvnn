# Prompt từng phiên — Lát 2: bán, trả, hủy, kiểm, chuyển (S10 → S17, KT2)

_Chép từ Project Claude (chủ dự án gửi 01/12/2026). Trích các khối còn dùng: S16, S17, KT2. Khối S10 → S15 đã làm xong — xem `docs/ban-giao/`._

Cách dùng: mở phiên mới → dán khung chung (`00-huong-dan-chung.md` mục 7), điền mã + tên phiên → dán nguyên khối của phiên.
Cuối lát 2: bán – trả – hủy – chuyển – kiểm kho chạy được giữa 2 chi nhánh thử (chưa offline, chưa tính lại giá vốn).

## S16 — Kết ca, mẫu in, in ấn

```
- Lát 2 · Cần xong trước: S12
- Đọc thêm: 04 (C5 kết ca); 01 (A5 mẫu in); 11 (I5 thiết bị, phần GĐ1); bàn giao S05 (CancelPolicyProvider tạm).

Việc cần làm:
1. Ca (KC): mở ca (tiền đầu ca, cần mạng), đóng ca: đối chiếu tiền mặt theo phương thức, chênh lệch, phiếu bàn giao ca
   bất biến (không mở lại); hóa đơn offline gắn ca theo giờ bán (chuẩn bị cho S19); báo cáo ca ghi chú "có chứng từ bị hủy
   sau khi đóng ca". Cập nhật CancelPolicyProvider: thu ngân chỉ hủy hóa đơn của mình trong CA đang mở.
2. Mẫu in: hóa đơn K80 / K57 / A4, phiếu nhập, trả hàng, chuyển, kiểm kho, phiếu thu/chi, tem mã vạch; biến mẫu in;
   sửa mẫu theo chi nhánh; xem trước.
3. In qua trình duyệt, hướng dẫn chế độ --kiosk-printing; mở ngăn kéo qua máy in (nếu model hỗ trợ).
Test bắt buộc: tiền mặt cuối ca = đầu ca + Σ thu tiền mặt − Σ chi tiền mặt trong ca; hủy hóa đơn của ca đã đóng → ca cũ không đổi;
mẫu in hiện đúng số tiền, thuế, khách lẻ.
Phạm vi được sửa: apps/api/src/modules/sales (ca), apps/api/src/modules/platform (mẫu in, CancelPolicyProvider),
apps/web, apps/pos (kết ca, in), packages/ui.
```

## S17 — Tổng quan & báo cáo cuối ngày

```
- Lát 2 · Cần xong trước: S13, S15, S16
- Đọc thêm: 10-tong-quan-bao-cao.md (phần H1, báo cáo cuối ngày, chứng từ đã hủy); 12 §7; QĐ-11 = B.

Việc cần làm (apps/api/src/modules/reports + màn hình web):
1. Tổng quan: doanh thu hôm nay / so với hôm qua / tháng, số hóa đơn, trả hàng, top hàng, biểu đồ theo giờ; cảnh báo: báo lệch
   chuyển hàng, khách vượt hạn mức; theo chi nhánh hoặc toàn chuỗi (theo quyền).
2. Báo cáo cuối ngày: bán hàng, thu chi, hàng hóa — đọc bảng tổng hợp ngày; xuất Excel, in.
3. Báo cáo chứng từ đã hủy (ngày hủy, người hủy, lý do); theo QĐ-11 = B: ngày gốc giữ nguyên, ngày hủy ghi âm.
4. Doanh thu thuần = Σ pre_tax_amount (12 §1.3); không hiện giá vốn / lợi nhuận với người không có quyền cost.view.
5. Đăng ký phần còn lại của bất biến 7 (báo cáo chéo).
Test bắt buộc: số trên báo cáo = cộng chi tiết từ dữ liệu test; hủy hóa đơn hôm qua → báo cáo hôm qua không đổi, hôm nay âm;
người không có quyền không thấy lợi nhuận.
Phạm vi được sửa: apps/api/src/modules/reports, apps/web/src/features/reports, apps/web (trang Tổng quan).
```

## KT2 — Kiểm tích hợp lát 2

```
- Cần xong trước: S17 · Phiên mới, KHÔNG viết tính năng mới.
- Đọc: docs/ban-giao/S10 → S17, docs/kiem-tra/KT1.md, hợp đồng, tài liệu 12, đặc tả 03, 04, 06, 10.

Việc cần làm:
1. Chạy toàn bộ test + bất biến.
2. Kịch bản xuyên module tự động trên 2 chi nhánh, 2 ngày giả lập: nhập → bán (nhiều phương thức, khách lẻ, khách nợ) →
   trả 1 phần → đổi hàng → hủy hóa đơn của hôm trước → sửa hóa đơn → chuyển hàng có báo lệch → kiểm kho đang có người bán →
   kết ca → so sánh báo cáo cuối ngày, thẻ kho, giá vốn, công nợ, sổ quỹ với số tính tay.
3. Thử đồng thời: 5 máy bán + 1 người kiểm kho + 1 phiếu chuyển cùng lúc trên cùng hàng.
4. Đối chiếu hợp đồng (như KT1) + kiểm lại các lỗi trong KT1 đã sửa chưa.
5. Ghi docs/kiem-tra/KT2.md; lỗi nhỏ sửa kèm test, lỗi lớn ghi CR.
Phạm vi được sửa: test, docs/kiem-tra, sửa lỗi nhỏ.
```
