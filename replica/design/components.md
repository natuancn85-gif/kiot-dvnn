# Thành phần giao diện (kiot-dvnn)

Nguồn: `packages/ui/src` (component dùng chung) và `packages/ui/src/styles.css` (token `--k-*`). Token đo lại ở `tokens.json`.

| thành phần                         | file                                        | biến thể                                                        | trạng thái                                     |
| ---------------------------------- | ------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------- |
| Button                             | packages/ui/src                             | chính, phụ, trong suốt, nguy hiểm, cỡ nhỏ                       | mặc định, rê chuột, focus, vô hiệu, đang xử lý |
| DataTable                          | packages/ui/src                             | chia trang 15–100 dòng, chọn cột, sắp xếp, dòng tổng, xuất file | trống, đang tải, có dữ liệu                    |
| MoneyInput / QtyInput / PriceInput | packages/ui/src                             | giá trị chuỗi, không dùng number                                | mặc định, lỗi, vô hiệu                         |
| DateInput / DateRangePicker        | packages/ui/src                             | 1 ngày, khoảng ngày, kỳ chọn nhanh                              | đóng, mở                                       |
| MultiSelect / UserMultiSelect      | packages/ui/src                             | chọn nhiều, rỗng = tất cả                                       | đóng, mở, đang tìm                             |
| Modal / ConfirmDialog              | packages/ui/src                             | thường, rộng, nguy hiểm có lý do                                | mở, đang lưu                                   |
| ErrorBanner / toast                | packages/ui/src                             | lỗi, thành công                                                 | hiện, tự ẩn                                    |
| BranchPicker                       | apps/web/src/lib                            | chi nhánh đang làm, nhiều chi nhánh, toàn chuỗi                 | theo quyền                                     |
| SumCards                           | apps/web/src/features/reports/report-ui.tsx | chính, tốt, xấu, trung tính                                     | số đếm chạy                                    |

Quy tắc: kích thước dùng `rem` (1rem = 14px), cỡ chữ theo thang 11/12/13/14/15/16/18/20/22/24, chuyển trang 1 hiệu ứng ≤ 300ms.
Sửa 20/12/2026 theo cổng contrast: viền ô nhập `--k-border-input` #8f9199 (trước 1,28:1, nay ≥ 3:1), màu cảnh báo `--k-warning` #9a5c00 (trước 3,99:1, nay ≥ 4,5:1).
