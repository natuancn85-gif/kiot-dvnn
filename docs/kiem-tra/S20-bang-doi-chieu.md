# S20 — Bảng đối chiếu tiêu chí nghiệm thu ↔ test tự động

> **Lưu ý nguồn:** đặc tả module 00 → 12 (mục "Tiêu chí nghiệm thu") chưa có trong repo và chủ dự án chưa tải lên. Bảng này lập từ
> (1) "Test bắt buộc" của khối prompt từng phiên có trong repo (`docs/thiet-ke/03-phien-lam-viec/04`, `05`), (2) các mục "nghiệm thu …"
> mà bàn giao S05 → S19 đã ghi theo đặc tả gốc, (3) luật cứng trong `CLAUDE.md`. Khi có đặc tả gốc, cần soát lại bảng này một lượt.

Ký hiệu: **TH** = tích hợp (`pnpm test:int`, CSDL thật, gọi `assertInvariants` sau kịch bản) · **ĐV** = đơn vị (`pnpm test`) ·
**GD** = giao diện Playwright (`pnpm e2e`) · **TT** = chỉ thử tay được → `kich-ban-thu-tay.md`.
Trạng thái: ✅ có test tự động · ➕ S20 viết thêm · ✋ thử tay.

## 1. Nền tảng (đặc tả 01 — A)

| Tiêu chí                                                                                            | Test                                                  | Loại   | TT  |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------ | --- |
| Ma trận quyền 4 người × 2 chi nhánh × 8 hành động; gọi chi nhánh khác → `BRANCH_SCOPE_DENIED`       | `platform-access.int.test.ts`                         | TH     | ✅  |
| Sửa quyền / vai trò → bị đăng xuất ngay; quyền chỉ của chủ không gán được                           | `platform-access.int.test.ts`                         | TH     | ✅  |
| Khung giờ làm việc (cả qua nửa đêm), 2FA (TOTP RFC 6238), xoay vòng token, token giả                | `platform-auth.int.test.ts`, `platform-unit.test.ts`  | TH, ĐV | ✅  |
| Sinh mã chứng từ đồng thời 100 lần không trùng; 3 quy tắc mã                                        | `platform-core.int.test.ts`                           | TH     | ✅  |
| Hủy quá tuổi → `CANCEL_NOT_ALLOWED_AGE` theo vai trò (thu ngân / quản lý 7 ngày / chủ 30 ngày)      | `platform-core.int.test.ts`                           | TH     | ✅  |
| Mỗi thay đổi thiết lập có nhật ký trước / sau                                                       | `platform-core.int.test.ts`                           | TH     | ✅  |
| A2: tạo chi nhánh → kho mặc định + quỹ tiền mặt, nhập kho được ngay; không xóa kho còn tồn; khóa sổ | `platform-core.int.test.ts`, `cashbook.int.test.ts`   | TH     | ✅  |
| Máy bán: cấp mã, đăng nhập kèm máy, máy chi nhánh khác bị chặn, thu hồi → phiên bị chặn             | `platform-core.int.test.ts`                           | TH     | ✅  |
| Thông báo: outbox → BullMQ → thông báo, chống trùng `eventId`                                       | `platform-core.int.test.ts`, `outbox-bullmq.int.test` | TH     | ✅  |
| Thu ngân không thấy menu Nhập hàng / Thiết lập; gõ thẳng đường dẫn → "Không có quyền"               | `platform.e2e.ts`                                     | GD     | ✅  |
| Đăng nhập trên máy thật bằng ứng dụng 2FA của điện thoại                                            | —                                                     | TT     | ✋  |

## 2. Hàng hóa & bảng giá (đặc tả 02 — B)

| Tiêu chí                                                                                      | Test                                       | Loại | TT  |
| --------------------------------------------------------------------------------------------- | ------------------------------------------ | ---- | --- |
| Thùng 24 lon → bán 1 thùng trừ 24, thẻ kho −24; quét mã vạch đơn vị                           | `catalog.int.test.ts`                      | TH   | ✅  |
| Không quyền giá vốn → không trả giá vốn                                                       | `catalog.int.test.ts`, `reports.int.test`  | TH   | ✅  |
| Ngừng kinh doanh ở CN1, CN2 vẫn bán; xóa khi còn tồn → chặn, tồn 0 → "{DEL}"                  | `catalog.int.test.ts`                      | TH   | ✅  |
| Sửa giá → txid đổi (máy bán tải lại) + lịch sử giá                                            | `catalog.int.test.ts`                      | TH   | ✅  |
| Bảng giá công thức (chung −10%, tròn nghìn), vòng lặp / quá 2 cấp → lỗi                       | `catalog.int.test.ts`, `catalog-unit.test` | TH   | ✅  |
| Nhập Excel 5.000 dòng có dòng trùng + "Báo lỗi và dừng" → không ghi dòng nào; xuất → nhập lại | `catalog.int.test.ts`                      | TH   | ✅  |
| Nhập Excel 20.000 mã + đồng bộ xuống máy bán (thời gian)                                      | `pnpm tai` (S20)                           | Tải  | ➕  |
| Nhập / xuất Excel **bảng giá** (`price-books/import`, `export`)                               | **chưa làm** — KT2 đề xuất làm kèm S22     | —    | —   |
| Lô–HSD, serial (QĐ-16: GĐ1 không bật)                                                         | ngoài GĐ1                                  | —    | —   |

## 3. Kho (đặc tả 03 — B4 kiểm kho, B5 chuyển hàng, xuất hủy)

| Tiêu chí                                                                                      | Test                                        | Loại   | TT  |
| --------------------------------------------------------------------------------------------- | ------------------------------------------- | ------ | --- |
| B4a 1–5: hàng không có trong phiếu giữ nguyên tồn (QĐ-05); lệch = thực tế − tồn lúc đếm       | `inventory.int.test.ts`                     | TH     | ✅  |
| Đếm nhiều lần / cộng thêm / khớp; bán xen ngang lúc đang kiểm                                 | `inventory.int.test.ts`, `inventory.e2e.ts` | TH, GD | ✅  |
| **2 người cùng đếm 1 phiếu (cộng thêm) → không mất số đếm**                                   | `s20-su-co.int.test.ts`                     | TH     | ➕  |
| Kiểm kho đầu kỳ (giá vốn nhập tay); xuất hủy, xuất dùng nội bộ, hủy ngày khác (B5-8)          | `inventory.int.test.ts`                     | TH     | ✅  |
| B5 chuyển hàng 1, 2, 3, 6: nhận đúng số trên phiếu (QĐ-04), báo lệch → chặn nhận, gỡ báo lệch | `transfers.int.test.ts`, `transfers.e2e.ts` | TH, GD | ✅  |
| Giá trị rời kho = giá trị vào kho nhận; bình quân bên nhận                                    | `transfers.int.test.ts`, `kt3.int.test.ts`  | TH     | ✅  |
| Dùng máy quét mã vạch thật khi kiểm kho                                                       | —                                           | TT     | ✋  |

## 4. Bán hàng & máy bán (đặc tả 04 — C, 00 §11 offline)

| Tiêu chí                                                                                            | Test                                                  | Loại   | TT  |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------ | --- |
| Bấm Thanh toán 2 lần → 1 hóa đơn (`Idempotency-Key`)                                                | `sales.int.test.ts`                                   | TH     | ✅  |
| **Mạng đứt sau khi gửi, gửi lại + 5 lệnh trùng song song → 1 hóa đơn**                              | `s20-su-co.int.test.ts`                               | TH     | ➕  |
| **Máy chủ sập giữa giao dịch → bật lại → gửi lại cùng khóa → 1 hóa đơn, tồn trừ 1 lần**             | `s20-su-co.int.test.ts`                               | TH     | ➕  |
| 10 quầy cùng bán hàng còn 5 → đúng 5 (QĐ-03 online cấm bán âm)                                      | `sales.int.test.ts`, `kt2.int.test.ts`                | TH     | ✅  |
| 3 chế độ thuế (QĐ-17), hàng cân 0,335 × 10.005 → 3.352, làm tròn tiền mặt                           | `sales.int.test.ts`, `cart.test.ts`, `invoice.test`   | TH, ĐV | ✅  |
| Máy bán tính ra cùng số với máy chủ (cùng bộ ca test)                                               | `cart.test.ts`, `pos.e2e.ts`                          | ĐV, GD | ✅  |
| Khách lẻ trả thiếu → chặn (QĐ-13); khách có hồ sơ → nợ; 2 phương thức → 2 phiếu thu đúng quỹ        | `sales.int.test.ts`, `pos.e2e.ts`                     | TH, GD | ✅  |
| `PRICE_CHANGED` khi giá đổi giữa chừng → hỏi lại                                                    | `sales.int.test.ts`, `pos.e2e.ts`                     | TH, GD | ✅  |
| Hủy hóa đơn hôm qua → hôm qua không đổi, hôm nay âm (QĐ-11)                                         | `sales.int.test.ts`, `reports.int.test.ts`, `kt2`     | TH     | ✅  |
| Sửa → `.01`, `.02` (QĐ-08); HĐĐT đã phát hành → chặn                                                | `sales.int.test.ts`                                   | TH     | ✅  |
| **2 người cùng sửa / cùng hủy 1 hóa đơn → đúng 1 lần, người sau nhận lỗi rõ ràng**                  | `s20-su-co.int.test.ts`                               | TH     | ➕  |
| Ưu tiên bảng giá vừa dùng (QĐ-07)                                                                   | `domain-core` `lots-prices.test.ts` (`pickPriceBook`) | ĐV     | ✅  |
| Đồng bộ danh mục: nhiều trang, gia tăng, tombstone, giao dịch commit muộn vẫn nhận đủ               | `sales.int.test.ts`                                   | TH     | ✅  |
| Bàn phím: quét 3 lần → SL 3, F1 / F4 / F6 / F8 / F9, tab giữ sau tải lại                            | `pos.e2e.ts`                                          | GD     | ✅  |
| Offline 00 §11: tồn 2 bán 3 → −1, cảnh báo Mới → Đã bù tồn → Đã xử lý                               | `s19-offline.int.test.ts`                             | TH     | ✅  |
| Gửi lại 3 lần → 1 hóa đơn; hóa đơn hỏng giữa hàng đợi không chặn hóa đơn sau                        | `s19-offline.int.test.ts`                             | TH     | ✅  |
| **Lô offline gửi 3 lần song song → mỗi hóa đơn 1 lần, đúng thứ tự máy**                             | `s20-su-co.int.test.ts`                               | TH     | ➕  |
| **Lô offline lớn (20 hóa đơn × 60 món, > 100 KB) được nhận** — trước S20 bị từ chối                 | `s20-su-co.int.test.ts`                               | TH     | ➕  |
| Giờ máy lệch / chỉnh giờ → giờ đồng bộ + cờ; đổi giá lúc offline → giữ giá cũ + cần xem             | `s19-offline.int.test.ts`, `clock.test.ts`            | TH, ĐV | ✅  |
| Rút mạng giữa lúc bán, bán 5 hóa đơn, cắm lại → đủ 5 hóa đơn                                        | `offline.e2e.ts`                                      | GD     | ✅  |
| Máy bán offline nửa ngày, 2 chi nhánh, đối chiếu số tính tay                                        | `kt3.int.test.ts`                                     | TH     | ✅  |
| Ngăn kéo tiền mở khi in; máy in K80 / K57 thật; cân điện tử; mất mạng thật bằng rút dây / tắt Wi-Fi | —                                                     | TT     | ✋  |

## 5. Trả hàng (đặc tả 04 C3 / 05)

| Tiêu chí                                                                                | Test                                    | Loại   | TT  |
| --------------------------------------------------------------------------------------- | --------------------------------------- | ------ | --- |
| Trả 3 lần 1 dòng → 33.333 + 33.333 + 33.334; trả vượt → `RETURN_EXCEEDS_SOLD`           | `returns.int.test.ts`                   | TH     | ✅  |
| Hóa đơn giảm 10%, trả 400.000 → hoàn 360.000; 2 phiếu trả song song dòng còn 1 → đúng 1 | `returns.int.test.ts`                   | TH     | ✅  |
| Đổi hàng +200.000 / −200.000 (web + máy bán F7)                                         | `returns.int.test.ts`, `returns.e2e.ts` | TH, GD | ✅  |
| Trả NCC 4 × 90.000 khi tồn 10 / 1.000.000 → 6 / 640.000 / 106.666,666667; vét hết tồn   | `returns.int.test.ts`                   | TH     | ✅  |
| **Trả NCC khi chạy lại sổ: tồn 5 trả 8 → cost_adjustment +80.000** (S18 test bắt buộc)  | `s20-bo-sung.int.test.ts`               | TH     | ➕  |

## 6. Mua hàng & NCC (đặc tả 05, 06 — D)

| Tiêu chí                                                                                       | Test                                        | Loại   | TT  |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------- | ------ | --- |
| Nghiệm thu 1–6 phiếu nhập (giá nhập 140, mua 10 tặng 1, 33 + 33 + 34, hàng cân, chi phí nhập)  | `purchasing-unit.test.ts`, `purchasing.int` | ĐV, TH | ✅  |
| Giá vốn bình quân 100 → 120 (QĐ-01); 6 phiếu nhập song song cùng hàng                          | `purchasing.int.test.ts`                    | TH     | ✅  |
| Hủy phiếu nhập kèm phiếu chi → tồn / giá vốn / nợ / quỹ về như cũ; nhập 10 bán 7 → hủy bị chặn | `purchasing.int.test.ts`                    | TH     | ✅  |
| Mở phiếu 10 → 12: giữ mã, phiên bản 2                                                          | `purchasing.int.test.ts`                    | TH     | ✅  |
| **2 người cùng hoàn thành 1 phiếu nhập tạm → nhập 1 lần**                                      | `s20-su-co.int.test.ts`                     | TH     | ➕  |
| **2 người cùng lưu 1 phiếu tạm → người lưu sau ghi đè** (ghi nhận, xem đề xuất S20.md)         | `s20-su-co.int.test.ts`                     | TH     | ➕  |
| Phiếu nhập > 1.000 dòng → lỗi rõ ràng (giới hạn API), 1.000 dòng → nhận                        | `s20-su-co.int.test.ts`                     | TH     | ➕  |
| D2-1 trả nợ phân bổ nhiều phiếu; D2-2 nợ đầu kỳ; D2-3 SĐT trùng theo chi nhánh (QĐ-09)         | `cashbook.int.test.ts`                      | TH     | ✅  |
| Lập phiếu nhập trên web → thẻ kho có dòng mới                                                  | `purchasing.e2e.ts`                         | GD     | ✅  |

## 7. Khách hàng & công nợ (đặc tả 06, 08)

| Tiêu chí                                                                                              | Test                                     | Loại   | TT  |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------ | --- |
| Nghiệm thu 1–10: SĐT trùng theo chi nhánh, tìm khách theo chi nhánh, hạn mức nợ (chặn / cảnh báo),    | `customers.int.test.ts`, `customers.e2e` | TH, GD | ✅  |
| khách lẻ không hồ sơ, tuổi nợ, trả thừa → khoản có, hủy phiếu thu → nợ quay lại, nhóm VIP tự cập nhật |                                          |        |     |

## 8. Sổ quỹ & ca (đặc tả 07, 09)

| Tiêu chí                                                                                                 | Test                                   | Loại   | TT  |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------ | --- |
| Tồn đầu + thu − chi = tồn cuối; chuyển quỹ; `CASH_OVERDRAFT`; 2 chi nhánh cùng tài khoản không khóa nhau | `cashbook.int.test.ts`, `cashbook.e2e` | TH, GD | ✅  |
| Tiền mặt cuối ca = đầu ca + Σ thu − Σ chi trong ca; hủy hóa đơn ca đã đóng → ca cũ không đổi             | `shifts.int.test.ts`, `pos.e2e.ts`     | TH, GD | ✅  |
| Mẫu in hiện đúng số tiền, thuế, khách lẻ (K80 / K57 / A4)                                                | `print.test.ts` (contracts, ui, pos)   | ĐV     | ✅  |
| Bản in giấy thật đọc được, cắt giấy đúng, mã vạch quét được                                              | —                                      | TT     | ✋  |

## 9. Báo cáo (đặc tả 10)

| Tiêu chí                                                                 | Test                                    | Loại   | TT  |
| ------------------------------------------------------------------------ | --------------------------------------- | ------ | --- |
| Số trên báo cáo = cộng chi tiết (8 báo cáo đối chiếu chéo + SQL đếm tay) | `reports.int.test.ts`, `kt2`, `kt3`     | TH     | ✅  |
| Hủy hóa đơn hôm qua → hôm qua không đổi, hôm nay âm                      | `reports.int.test.ts`, `reports.e2e.ts` | TH, GD | ✅  |
| Người không có quyền không thấy giá vốn / lợi nhuận; phạm vi chi nhánh   | `reports.int.test.ts`                   | TH     | ✅  |
| Tổng quan chịu tải: 50 quản lý xem cùng lúc khi đang bán                 | `pnpm tai` (S20)                        | Tải    | ➕  |
| Xuất Excel mở được bằng Excel / Google Sheets thật                       | —                                       | TT     | ✋  |

## 10. Giá vốn, đổi giờ, bất biến (tài liệu 12, S18)

| Tiêu chí                                                                            | Test                                                     | Loại   | TT  |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------- | ------ | --- |
| Sinh ngẫu nhiên: chèn vào quá khứ → tính lại = chạy lại từ đầu                      | `posting-engine/test/recalc.int.test.ts`, `property.int` | TH     | ✅  |
| Đua: worker đang chạy, yêu cầu mới ở đoạn đã đi qua → không mất; 2 worker cùng lúc  | `recalc.int.test.ts`                                     | TH     | ✅  |
| Lan truyền sang chi nhánh nhận; chạm kỳ khóa → chặn; hóa đơn offline → gắn cờ       | `s18-recalc.int.test.ts`                                 | TH     | ✅  |
| Đổi giờ (QĐ-02, chỉ Chủ): xem trước → đổi → báo cáo dời ngày                        | `s18-recalc.int.test.ts`, `time-change.e2e.ts`           | TH, GD | ✅  |
| Bất biến 1 → 12 (sổ kho, giá vốn, công nợ, quỹ, tổng hợp ngày) sau **mọi** kịch bản | `assertInvariants` trong mọi test tích hợp               | TH     | ✅  |
| **Bất biến xanh sau thử tải** (hàng nghìn hóa đơn, 50 chi nhánh, offline đến muộn)  | `pnpm tai` (S20)                                         | Tải    | ➕  |

## 11. Chưa làm / ngoài GĐ1 (không tính vào nghiệm thu GĐ1)

HĐĐT (QĐ-18), đặt hàng + tiền cọc (QĐ-06), lô–HSD / serial (QĐ-10, QĐ-16), khuyến mại / voucher / điểm, thanh toán QR tự xác nhận,
nhập / xuất Excel bảng giá (đề xuất làm cùng S22), giám sát + cảnh báo qua điện thoại (S21).

## 12. Tổng hợp

- Mọi "Test bắt buộc" của khối prompt S16 → S19 và các mục "nghiệm thu" mà bàn giao đã ghi **đều có test tự động**, trừ 1 mục thiếu đã
  viết thêm ở S20 (S18 "trả NCC khi chạy lại sổ").
- S20 thêm 9 test tích hợp (`s20-su-co`, `s20-bo-sung`), 1 test giao diện xuyên lát (`xuyen-lat.e2e.ts`) và công cụ thử tải `pnpm tai`.
- Phần chỉ thử tay được (thiết bị thật, mạng thật, Excel thật, 2FA trên điện thoại) → `kich-ban-thu-tay.md`.
