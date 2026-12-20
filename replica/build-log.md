# Nhật ký dựng (replica-build)

Bản dựng: repo kiot-dvnn, nhánh `kv067-bao-cao-khach-ncc` (PR #81). Dựng theo thẻ trong `replica/cards/`, không theo trí nhớ về app gốc.
Mỗi lát: viết test trước / cùng lúc, chạy test của lát, rồi chạy cả bộ.

| lát | thẻ                    | đã làm                                                                                                                                      | test của lát                                                                                               | kết quả    |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | T044                   | Báo cáo khách hàng / NCC: SL mua, tổng tiền hàng, giảm giá HĐ, SL trả, lọc nợ cuối kỳ, lọc nhóm, hàng theo khách / NV / NCC, biểu đồ top 10 | `apps/api/test/kv067-bao-cao-khach-ncc.int.test.ts`, `apps/web/src/features/reports/partner-top10.test.ts` | xanh       |
| 2   | T016, T049             | Mẫu in phiếu đặt hàng (A4, K80), chọn mẫu ngay lúc in khi có từ 2 mẫu                                                                       | `packages/ui/test/print.test.ts`                                                                           | xanh       |
| 3   | T023                   | Nhập Excel hàng hóa: lựa chọn "Cập nhật mô tả?"                                                                                             | `apps/api/test/catalog.int.test.ts`                                                                        | xanh       |
| 4   | T020                   | Danh sách hàng hóa: lọc theo thuộc tính (`giá trị` hoặc `tên:giá trị`)                                                                      | `apps/api/test/kv057-hang-theo-chi-nhanh.int.test.ts`                                                      | xanh       |
| 5   | T042                   | Báo cáo bán hàng: xem theo bảng giá; nút In khổ A4 cho bảng đang xem                                                                        | `apps/api/test/reports-g6.int.test.ts`, `apps/web/src/features/reports/report-print.test.ts`               | xanh       |
| 6   | T035                   | Form khách hàng: ô Facebook (migration 0035, chỉ thêm cột)                                                                                  | `apps/api/test/customers.int.test.ts`                                                                      | xanh       |
| 7   | T003, T005, T008, T009 | Test mẫu (golden) cho tiền hàng, tiền thừa, phân bổ giảm giá                                                                                | `packages/domain-core/test/replica-golden.test.ts`                                                         | xanh       |
| 8   | thiết kế               | Sửa độ tương phản: màu cảnh báo, viền ô nhập (`packages/ui/src/styles.css`)                                                                 | `contrast.py replica/design/tokens.json`                                                                   | mã thoát 0 |

Không cài thư viện mới. Không đổi quyết định QĐ-01…QĐ-18.

Tách khỏi phạm vi (dòng `skip` trong `features.csv`, có lý do): T060 cập nhật tồn / giá vốn bằng Excel (trái luật cứng), T061 ảnh khách +
danh mục tỉnh / phường (cần file danh mục từ chủ dự án), T056, T057 (dịch vụ riêng của app gốc).
Chưa làm (mức could): T058 đặt hàng nhập, T059 phân tích kinh doanh nâng cao.
