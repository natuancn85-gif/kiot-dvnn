# Prompt từng phiên — Lát 3 + kiểm thử + triển khai (S18 → S23, KT3)

_Chép từ Project Claude (chủ dự án gửi 01/12/2026)._

Cách dùng: mở phiên mới → dán **khung chung** (`00-huong-dan-chung.md` mục 7), điền mã + tên phiên → dán **nguyên khối** của phiên.
Cuối lát 3: bán được khi mất mạng, hóa đơn đồng bộ muộn vẫn đúng giá vốn, sẵn sàng chạy thử ở 1–2 chi nhánh.

---

## S18 — Bộ tính lại giá vốn & đổi thời gian giao dịch

```
- Lát 3 · Cần xong trước: KT2
- Đọc thêm: 12 §1.4, §5 (toàn bộ), §8 (bất biến 9); QĐ-02; bàn giao S04 (cost_recalc_queue, liên kết dòng đảo).

Mục tiêu: khi một dòng sổ bị chèn vào quá khứ (đổi thời gian, hóa đơn offline muộn), toàn bộ giá vốn phía sau được tính lại
đúng, kể cả lan sang chi nhánh khác.

Việc cần làm (packages/posting-engine + màn hình web cho QĐ-02):
1. Worker cost_recalc_queue: nhận bằng claimed_at, khóa tư vấn cấp phiên theo (hàng × chi nhánh), bắt đầu từ dòng liền trước
   from_time (branch_qty_after, branch_value_after, cost_after), gọi applyStockStep từng dòng, lượt ≤ 500 dòng, vòng cuối dưới
   khóa branch_costs; chỉ xóa đúng dòng đã nhận; nhận lại dòng quá hạn.
2. Cập nhật cột dẫn xuất sổ kho, giá vốn trên chứng từ xuất (dòng hóa đơn, thành phần combo, xuất hủy, xuất nội bộ, giá chuyển),
   dòng nhập lại của trả hàng, dòng đảo (theo dòng gốc), bảng tổng hợp ngày tương ứng.
3. Lan truyền qua phiếu chuyển (bên nhận) và phiếu sản xuất (thành phẩm); trước khi cho đổi thời gian: dò chuỗi lan truyền,
   chạm kỳ khóa → RECALC_CHAIN_LOCKED; ngoại lệ hóa đơn offline: dừng lan truyền, gắn cờ "giá chuyển lệch do khóa sổ".
4. ≤ 200 dòng chạy ngay, nhiều hơn chạy nền + is_recalculating; báo cáo hiện cảnh báo "đang tính lại giá vốn".
5. Đổi thời gian giao dịch (chỉ quyền platform.txn_time.change): kiểm tồn âm bằng truy vấn cửa sổ (12 §5.2) →
   TIME_CHANGE_NEGATIVE_STOCK; xem trước số chứng từ bị đổi giá vốn (chạy thử, không ghi).
6. Bất biến 9: mỗi đêm chạy lại từ đầu một mẫu (hàng × chi nhánh) và so với số đang lưu.
Test bắt buộc:
- Sinh ngẫu nhiên: lịch sử ngẫu nhiên + chèn dòng vào quá khứ → kết quả tính lại = chạy lại toàn bộ từ đầu.
- Đua: worker đang chạy, có yêu cầu mới ở đoạn worker đã đi qua → yêu cầu không bị mất.
- Ví dụ trả NCC khi chạy lại sổ (12 §1.4: tồn 5 trả 8 → cost_adjustment +80.000).
- Lan truyền sang chi nhánh nhận; chạm kỳ khóa → chặn; hóa đơn offline → gắn cờ.
Phạm vi được sửa: packages/posting-engine, apps/api/src/modules/platform (màn đổi thời gian), apps/web, packages/test-kit.
```

---

## S19 — Bán offline & đồng bộ

```
- Lát 3 · Cần xong trước: S18
- Đọc thêm: 12 §6 (toàn bộ), §4.2 (hóa đơn chưa đồng bộ); tài liệu 00 §11 (phạm vi offline, Cảnh báo bán âm kho); QĐ-03, QĐ-08;
  bàn giao S11, S12, S16.

Việc cần làm:
1. POS: tự chuyển Offline khi mất mạng; hàng đợi FIFO trong IndexedDB theo device_seq; mã HDO-<mã máy>-<số>; chức năng
   offline đúng bảng 00 §11 (tắt voucher, coupon, điểm, QR tự xác nhận, trả theo hóa đơn, đặt hàng, mở/đóng ca); trừ dần tồn đệm,
   vượt tồn đệm → cảnh báo nhưng vẫn bán; khách tạm (client_uuid); lưu device_sold_at, độ lệch đồng hồ, thời gian đơn điệu;
   hóa đơn chưa đồng bộ chỉ xem / in lại (OFFLINE_DOC_NOT_SYNCED); tự gửi khi có mạng, thử lại giãn cách.
2. Máy chủ (module sync + sales): nhận hóa đơn offline (Idempotency-Key = client_uuid); ước tính txn_time, gắn cờ "nghi sai giờ máy"
   theo 12 §6.3; gộp khách tạm theo SĐT; đóng băng số tiền, kiểm lại và gắn cờ "cần xem" (12 §6.6); phân bổ lô lúc đồng bộ;
   ghi sổ với txn_time = giờ bán → xếp yêu cầu tính lại nếu sớm hơn sổ hiện có; dữ liệu hỏng → "Hóa đơn offline lỗi",
   không chặn hóa đơn sau; gắn ca theo giờ bán.
3. Cảnh báo bán âm kho (inventory): nhận sự kiện stock.negative_after_sync → tạo cảnh báo; trạng thái Mới → Đã bù tồn
   (sự kiện stock.recovered) → Đã xử lý (quản lý ghi cách xử lý, gắn chứng từ liên quan); thông báo; báo cáo
   "Bán âm kho khi đồng bộ", "Hóa đơn offline cần xem", "Hóa đơn offline lỗi".
Test bắt buộc:
- Nghiệm thu 00 §11: tồn máy chủ 2, máy offline bán 3 → nhận, tồn −1, 1 cảnh báo Mới; nhập 5 → Đã bù tồn; xác nhận → Đã xử lý.
- Gửi lại cùng hóa đơn 3 lần → 1 hóa đơn; 1 hóa đơn hỏng giữa hàng đợi → các hóa đơn sau vẫn vào.
- Giờ máy lệch 2 giờ / chỉnh giờ khi offline → dùng giờ đồng bộ + cờ; bán 2 giờ trước rồi mới có mạng → giữ giờ bán.
- Đổi giá trong lúc máy offline → hóa đơn giữ giá cũ, có cờ "cần xem", không bị sửa tiền.
- Hóa đơn bán từ sáng đồng bộ chiều → giá vốn các dòng sau được tính lại đúng (dùng lại test của S18).
- Playwright: rút mạng giữa lúc bán, bán 5 hóa đơn, cắm lại mạng → đủ 5 hóa đơn trên máy chủ.
Phạm vi được sửa: apps/pos, apps/api/src/modules/sync, apps/api/src/modules/sales (nhận hóa đơn offline),
apps/api/src/modules/inventory (cảnh báo), apps/web (báo cáo, danh sách cảnh báo), packages/test-kit.
```

---

## KT3 — Kiểm tích hợp lát 3

```
- Cần xong trước: S19 · Phiên mới, KHÔNG viết tính năng mới.
- Đọc: docs/ban-giao/S18, S19, docs/kiem-tra/KT1.md, KT2.md, tài liệu 12 §5, §6, đặc tả 00 §11.
Việc cần làm:
1. Toàn bộ test + bất biến (kể cả 9 — chạy lại toàn bộ, không chỉ mẫu).
2. Kịch bản: 3 máy bán, 2 chi nhánh, 1 máy offline nửa ngày rồi đồng bộ; trong lúc đó có nhập hàng, chuyển hàng sang chi nhánh khác,
   trả NCC, đổi giá, hủy hóa đơn → kiểm giá vốn 2 chi nhánh, cảnh báo bán âm, báo cáo cuối ngày từng ngày.
3. Kiểm các lỗi trong KT1, KT2 đã sửa chưa. Ghi docs/kiem-tra/KT3.md.
Phạm vi được sửa: test, docs/kiem-tra, sửa lỗi nhỏ.
```

---

## S20 — Kiểm thử tổng hợp & thử tải (Bước 6)

```
- Cần xong trước: KT3
- Đọc thêm: mục "Tiêu chí nghiệm thu" của mọi tài liệu đặc tả; 12 §3.1 (ghi chú quy mô), §8; câu hỏi mở #4 (quy mô).

Trước khi làm: hỏi tôi số máy bán / chi nhánh, số mã hàng, số hóa đơn / ngày (nếu chưa có trong file quyết định).
Việc cần làm:
1. Bảng kiểm thử: mọi tiêu chí nghiệm thu → đã có test tự động chưa; viết bổ sung phần còn thiếu; phần chỉ thử tay được →
   kịch bản thử tay cho nhân viên (docs/kiem-tra/kich-ban-thu-tay.md).
2. E2E Playwright xuyên toàn bộ lát 1–3.
3. Thử tải (k6): 50 chi nhánh × số quầy thật, giờ cao điểm; đo thời gian thanh toán (mục tiêu p95 < 1 giây — xác nhận với tôi),
   chờ khóa, deadlock, đồng bộ danh mục khi import 20.000 mã; sau tải chạy bất biến phải xanh.
4. Thử sự cố: máy chủ khởi động lại giữa lúc bán, mạng chập chờn, 2 người cùng sửa 1 phiếu.
5. Ghi docs/kiem-tra/S20.md: kết quả, điểm nghẽn, đề xuất (ví dụ chuyển tổng hợp ngày sang "dòng cộng thêm" — 12 §3.1).
Phạm vi được sửa: test, công cụ thử tải, sửa lỗi nhỏ; thay đổi kiến trúc → CR.
```

---

## S21 — Hạ tầng & triển khai (Bước 3) — song song được từ sau S02, xong trước S23

```
- Cần xong trước: S02 · Đọc thêm: tài liệu 01-phan-tich-kiotviet (mục yêu cầu kiến trúc, đề xuất Bước 2–3); câu hỏi mở #4.
Trước khi làm: hỏi tôi ngân sách / nơi đặt máy chủ (cloud tại Việt Nam?), ai vận hành, yêu cầu thời gian khôi phục.
Việc cần làm:
1. Đề xuất 2–3 phương án hạ tầng (nhà cung cấp, cấu hình, chi phí ước tính tháng) → tôi chọn → ghi QĐ mới.
2. Môi trường Thử nghiệm + Chính thức; Docker; triển khai không gián đoạn; HTTPS; tên miền.
3. Sao lưu PostgreSQL tự động hằng ngày + khôi phục theo thời điểm; diễn tập khôi phục thật 1 lần, ghi thời gian.
4. Giám sát: log tập trung, số liệu (thời gian API, lỗi, chờ khóa, hàng đợi outbox, hàng đợi tính lại, đồng bộ POS),
   cảnh báo qua điện thoại / email; kết quả bất biến hằng đêm gửi quản trị.
5. Bảo mật: 2FA quản trị, giới hạn đăng nhập sai, khóa bí mật, quyền truy cập máy chủ.
6. Tài liệu vận hành: thiet-ke/05-trien-khai/ (Project) + infra/ trong repo.
Phạm vi được sửa: infra/, .github/workflows (triển khai), docs/.
```

---

## S22 — Chuyển dữ liệu từ KiotViet (chỉ khi câu hỏi mở #2 = có)

```
- Cần xong trước: S20
- Đọc thêm: 11 (I2 — bảng 10 bước); bàn giao S14 (kiểm kho đầu kỳ), S08 và S10 (điều chỉnh công nợ).
Việc cần làm: công cụ kéo dữ liệu qua Public API của KiotViet theo đúng thứ tự I2 (chi nhánh → danh mục → hàng → bảng giá →
khách/NCC theo chi nhánh → tồn + giá vốn bằng phiếu kiểm kho đầu kỳ → công nợ bằng phiếu điều chỉnh → điểm → voucher → lịch sử chỉ đọc);
tôn trọng giới hạn 5.000 lần gọi/giờ (tính trước thời gian); chạy thử trên bản sao; báo cáo đối soát (tổng giá trị kho, nợ phải thu,
nợ phải trả, số khách, số mã hàng khớp KiotViet); kịch bản ngày chuyển đổi.
Phạm vi được sửa: tools/migrate-kiotviet/, docs/.
```

---

## S23 — Chạy thử 1–2 chi nhánh (Bước 7)

```
- Cần xong trước: S20, S21 (S22 nếu có)
Việc cần làm (phiên hỗ trợ, ít code):
1. Danh sách kiểm tra trước ngày chạy: dữ liệu đầu kỳ, tài khoản, quyền, máy in, máy quét, mạng, sao lưu, người trực.
2. Tài liệu hướng dẫn nhân viên (thu ngân, quản lý chi nhánh, kế toán) — ngắn, có hình.
3. Kế hoạch chạy song song với phần mềm cũ (nếu có) và tiêu chí để mở rộng sang chi nhánh khác.
4. Mỗi ngày tuần đầu: đọc kết quả bất biến, cảnh báo bán âm, hóa đơn offline lỗi / cần xem, lỗi hệ thống → tổng hợp, sửa.
Kết quả: thiet-ke/05-trien-khai/chay-thu.md; các điểm muốn chỉnh khác KiotViet → ghi vào tài liệu 01 mục 7.
```

---

## Giai đoạn 2 — viết prompt sau khi xong GĐ1

Theo cùng mẫu khối phiên (đọc thêm, cần xong trước, việc, test, phạm vi). Dự kiến:

| Mã  | Phiên                                         | Đặc tả                                              |
| --- | --------------------------------------------- | --------------------------------------------------- |
| S30 | Lô–HSD, Serial/IMEI (nếu chưa làm S07b)       | 02 B6, QĐ-10                                        |
| S31 | Combo, hàng sản xuất                          | 02 B7 (dùng invoice_line_components đã có)          |
| S32 | Đặt hàng khách, đặt hàng nhập                 | 04 C6, 05 C4 (QĐ-06 tiền cọc)                       |
| S33 | Khuyến mại                                    | 08 F1a (hóa đơn offline không tính lại — 12 §6.6)   |
| S34 | Voucher, coupon, tích điểm                    | 08 F1b, F1c, F2                                     |
| S35 | Thanh toán QR tự xác nhận                     | 07 (E2)                                             |
| S36 | Hóa đơn điện tử                               | 11 I1 (12 §4.1; kiểm tra lại nghị định 2026)        |
| S37 | Báo cáo đầy đủ                                | 10 (H2)                                             |
| S38 | Cầu nối thiết bị (in ESC/POS, cân)            | 11 I5                                               |
