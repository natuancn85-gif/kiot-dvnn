# Bàn giao BC1 — Báo cáo khách hàng / NCC, giá trị kho, xuất hủy, giảm giá (giống KiotViet)

- Ngày 20/12/2026 · nhánh `kv067-bao-cao-khach-ncc` (từ main 886c411). Hợp đồng: **CR-064**. Migration `0034` (chỉ thêm quyền).
- Đóng các điểm đối chiếu KiotViet: **KV-067** (công nợ theo kỳ, bán theo khách, nhập theo NCC), **KV-066** (giá trị kho theo nhóm,
  xuất hủy — phần còn thiếu), **KV-065** (giảm giá trong báo cáo bán hàng — một phần).

## Cách dùng

1. Báo cáo → **Khách hàng**: tab **Bán hàng** (doanh thu từng khách, khách lẻ gộp 1 dòng) và **Công nợ** (nợ đầu kỳ → ghi tăng →
   ghi giảm → nợ cuối kỳ trong khoảng ngày chọn).
2. Báo cáo → **Nhà cung cấp**: tab **Nhập hàng** (giá trị nhập, trả hàng nhập từng NCC) và **Công nợ**.
3. Báo cáo → **Hàng hóa**: ô "Mối quan tâm" chọn **Giá trị kho theo nhóm hàng** hoặc **Xuất hủy**.
4. Hàng hóa: mặc định chỉ hiện hàng **đang kinh doanh ở chi nhánh đang xem** (KV-057); ô lọc đổi được sang "Mọi chi nhánh".
5. Hàng hóa → chọn hàng → **In tem mã**: chọn khổ giấy (cuộn 1 / 2 / 3 tem, A4), tick in giá / đơn vị / tên cửa hàng, "Xem bản in" (KV-056).
6. Báo cáo → Bán hàng → Theo ngày / Theo chi nhánh: có cột **Giảm giá**.

## Quy tắc

- Chứng từ hủy ghi ngược ở ngày hủy (QĐ-11) → trong kỳ có hóa đơn nợ bị hủy thì vừa "ghi tăng" vừa "ghi giảm".
- Nợ cuối kỳ ở kỳ kết thúc hôm nay = số dư công nợ hiện tại của khách / NCC (test kiểm).
- Không xem giá vốn → không có giá vốn, lợi nhuận, giá trị kho, giá trị hủy. Không xem giá nhập → báo cáo NCC chỉ có số phiếu.

## Còn lại của sổ đối chiếu (chưa làm)

KV-044 (form khách: tỉnh / phường chọn từ danh sách), KV-054 (lựa chọn khi nhập Excel hàng), KV-064 (báo cáo cuối ngày chọn phần), KV-065 phần in A4,
KV-072 (nhiều mẫu in mỗi loại).

## Kiểm tra

`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:int` xanh trên máy phát triển (PostgreSQL 16 + Redis). `pnpm e2e` để CI chạy.
