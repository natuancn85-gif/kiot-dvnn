# KT3 — Kiểm tích hợp lát 3

- Ngày 01/12/2026 · nhánh `kt3-kiem-tich-hop` (nối tiếp `s19-ban-offline`) · chủ dự án duyệt kế hoạch 01/12/2026.
- Không viết tính năng mới. Test mới: `apps/api/test/kt3.int.test.ts` (2 kịch bản).

## 1. Toàn bộ test + bất biến

| Bộ                                                                                     | Kết quả             |
| -------------------------------------------------------------------------------------- | ------------------- |
| `pnpm test` (đơn vị)                                                                   | 137 ✔               |
| `pnpm test:int` (tích hợp; sau mỗi kịch bản chạy mọi bất biến, **9 chạy lại toàn bộ**) | 208 ✔ (206 + 2 KT3) |
| `pnpm e2e` (giao diện, gồm rút mạng bán 5 hóa đơn của S19)                             | 17 ✔                |
| Bất biến trên CSDL `kiot_e2e` sau khi chạy hết e2e (dữ liệu thật qua giao diện)        | 0 lỗi               |
| typecheck · lint · dependency-cruiser                                                  | ✔                   |

Bất biến 9 (chạy lại sổ kho từ đầu cho mọi hàng × chi nhánh, so với số đang lưu) trong test luôn chạy **toàn bộ**, không lấy mẫu;
bản lấy mẫu chỉ dùng cho kiểm hằng đêm (S18).

## 2. Kịch bản: 3 máy bán, 2 chi nhánh, máy 1 offline nửa ngày

Máy 1 (CN1, thu ngân) mất mạng **cả buổi hôm qua**, có mạng lại hôm nay. Máy 2 (CN1, quản lý) và máy 3 (CN2) online. Giờ "hôm qua" của chứng từ
online dời bằng "Đổi thời gian" (S18). Hàng A giá bán 20.000, B 50.000.

| Lúc           | Việc                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------- |
| Hôm qua 07:00 | Nhập CN1: A 100 × 10.000, B 10 × 30.000 · nhập CN2: A 20 × 11.000                           |
| Hôm qua 09:00 | **Máy 1 offline** O1: A × 10 = 200.000                                                      |
| Hôm qua 10:00 | Nhập CN1: A 60 × 15.000                                                                     |
| Hôm qua 11:00 | **Máy 1 offline** O2: A × 30 + B × 12 = 1.200.000 (B chỉ còn 10 → bán âm 2)                 |
| Hôm qua 12:00 | Trả NCC: A 20 × 13.000                                                                      |
| Hôm qua 13:00 | Máy 2 bán A × 5 = 100.000                                                                   |
| Hôm qua 14:00 | **Máy 1 offline** O3: A × 15 = 300.000 cho chị Lan, trả 100.000 → nợ 200.000                |
| Hôm nay       | Đổi giá A → 22.000 · chuyển A × 20 CN1 → CN2 · máy 3 bán A × 4 = 88.000 · hủy hóa đơn máy 2 |
| Hôm nay       | **Máy 1 có mạng**: gửi O1, O2, O3 · sau đó nhập bù B 5 × 32.000                             |

So với số tính tay — **tất cả khớp** (đúng ngay lần chạy đầu):

| Đối chiếu                               | Tính tay                                                                              | Hệ thống |
| --------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| Trước đồng bộ: giá chuyển A sang CN2    | 1.640.000 / 140 × 20 = 234.285,7143                                                   | ✔        |
| Giờ ghi sổ 3 hóa đơn offline            | đúng giờ bán hôm qua, không nghi sai giờ                                              | ✔        |
| Giá vốn O1 · O3 (tính lại theo giờ bán) | 10 × 10.000 = 100.000 · 15 × 11.800 = 177.000                                         | ✔        |
| Giá chuyển A sau đồng bộ (lan sang CN2) | 20 × 11.800 = 236.000                                                                 | ✔        |
| CN1 A: tồn · giá vốn · giá trị          | 65 · 11.800 · 767.000                                                                 | ✔        |
| CN1 B sau đồng bộ                       | −2 · giá trị −60.000 (phần âm mang giá vốn cuối 30.000)                               | ✔        |
| CN1 B sau nhập bù 5 × 32.000            | 3 · 32.000 · 96.000                                                                   | ✔        |
| CN2 A: tồn · giá vốn · giá trị          | 36 · 11.400 · 410.400 (máy 3 bán 4: giá vốn 45.600 — đã tính lại)                     | ✔        |
| Hóa đơn hủy (bán + hủy)                 | −59.000 + 59.000 = 0 (dòng hủy đảo đúng số đã tính lại)                               | ✔        |
| Cần xem                                 | O1, O2, O3: "giá đã đổi 20000 → 22000"; tiền giữ nguyên (O2 = 1.200.000)              | ✔        |
| Cảnh báo bán âm kho                     | 1 cảnh báo B: Mới (bán 12, tồn 10 → −2, giờ bán hôm qua) → nhập bù → Đã bù tồn, tồn 3 | ✔        |
| Cuối ngày **hôm qua** CN1               | doanh thu 1.800.000 · 4 hóa đơn · giá vốn 1.056.000 · khách nợ thêm 200.000           | ✔        |
| Thu tiền mặt hôm qua · sổ quỹ hôm qua   | 200k + 1.200k + 100k + 100k = 1.600.000 · thu 1.600.000 / chi 0                       | ✔        |
| Theo hàng hôm qua                       | A bán 60 · B bán 12                                                                   | ✔        |
| Cuối ngày **hôm nay** CN1               | doanh thu −100.000 (hủy ghi âm vào ngày hủy) · 1 hủy · giá vốn −59.000                | ✔        |
| Cuối ngày **hôm nay** CN2               | doanh thu 88.000 · 1 hóa đơn · giá vốn 45.600                                         | ✔        |
| Công nợ chị Lan                         | 200.000                                                                               | ✔        |
| Báo cáo "đang tính lại giá vốn"         | không (≤ 500 dòng tính ngay)                                                          | ✔        |

### Nhiều ngày + khóa sổ

Khóa sổ CN1 đến hết hôm qua, máy 1 gửi thêm 1 hóa đơn bán lúc 15:00 hôm qua:

- hóa đơn được nhận, **ghi vào lúc nhận (hôm nay)** + "cần xem" (ngày bán đã khóa sổ); giá vốn theo bình quân hiện tại (2 × 11.800);
- cuối ngày hôm qua (tổng hợp + danh sách chứng từ) **giữ nguyên từng số**; ngày trước nữa vẫn trống;
- hủy hóa đơn của ngày đã khóa → chặn `PERIOD_LOCKED`.

## 3. Các điểm còn mở của KT1, KT2

| Điểm                                                       | Tình trạng                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| KT1                                                        | Đã bỏ qua (chủ dự án cho làm tiếp lát 2) — không có lỗi cũ.       |
| KT2 · route offline (`sync/offline-*`, `negative-alerts`)  | ✔ Đã có (S19).                                                    |
| KT2 · kiểm bất biến trên dữ liệu thật (`admin/invariants`) | ✔ Đã có (S18): kiểm hằng đêm 02:00 + nút chạy tay.                |
| KT2 · nhập / xuất Excel bảng giá                           | Chưa làm — giữ đề xuất làm cùng S22 (chuyển dữ liệu từ KiotViet). |
| KT2 · nhiều ngày có khóa sổ                                | ✔ Kiểm ở kịch bản trên.                                           |
| KT2 · máy bán offline                                      | ✔ Kiểm ở kịch bản trên + e2e S19.                                 |

## 4. Lỗi tìm thấy

- Không có lỗi trong phạm vi kịch bản. (Lần chạy đầu chỉ sai ở test: NCC phải theo chi nhánh — QĐ-09; số tính tay làm tròn giá vốn 6 số lẻ.)

## 5. Ghi nhận (không phải lỗi)

- Cuối ngày của chi nhánh chỉ có hóa đơn bị hủy cho doanh thu âm (−100.000) — đúng QĐ-11 (hủy ghi âm vào ngày hủy).
- Cảnh báo bán âm kho cần worker sự kiện (`OUTBOX_WORKER=1` + Redis) khi chạy thật — cấu hình ở S21.
- Hóa đơn offline của ngày đã khóa sổ ghi vào ngày nhận: doanh thu rơi sang ngày nhận; quản lý xem ở "Hóa đơn offline cần xem".
