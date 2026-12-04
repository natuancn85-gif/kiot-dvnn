# NV1 — Nhân viên (CR-038)

Bàn giao 04/12/2026 · nhánh `g1-nhan-vien` · học nghiệp vụ KiotViet (không chép giao diện / mã nguồn).

## Đã làm

| Phần | File chính |
|---|---|
| CSDL | `packages/db-schema/migrations/0020_nhan-vien.sql` |
| Tính lương (hàm thuần) | `packages/domain-core/src/payroll.ts` + `test/payroll.test.ts` |
| API | `apps/api/src/modules/hr/` (`employees`, `timekeeping`, `commission`, `payroll`, `hr.controller`) |
| Sổ quỹ | `cashbook/cash-docs.service.ts`: `relatedDocType`, `paidByRelated`, chặn sửa phiếu chi lương |
| Giao diện | `apps/web/src/features/hr/` (Nhân viên, Lịch làm việc, Bảng chấm công, Bảng lương, Thiết lập hoa hồng) |
| Test | `apps/api/test/hr.int.test.ts` (6 kịch bản, có `assertInvariants`), `tooling/e2e/nhan-vien.e2e.ts` |

## Luồng dùng

1. **Nhân viên** → "+ Nhân viên": thông tin, chi nhánh trả lương / làm việc, tài khoản đăng nhập; tab **Thiết lập lương**.
2. **Lịch làm việc** → "Ca làm việc" thêm ca → "Xếp lịch" (nhiều người, nhiều ca, lặp theo thứ) hoặc "+" ở từng ô.
3. **Bảng chấm công** → bấm ca để chấm (giờ vào / ra → muộn / sớm / làm thêm tự tính) hoặc "✓ Đủ ca" cả ngày.
4. **Bảng lương** → "+ Bảng lương" (tháng này / tháng trước) → xem phiếu, sửa thưởng / giảm trừ khác, "Tải lại" → "Chốt lương" →
   "Thanh toán" (chọn quỹ, mỗi người 1 phiếu chi trong Sổ quỹ).

## Quy tắc cho phiên sau

- Tiền lương chỉ tính bằng `computePayslip` (domain-core). Thêm khoản mới → thêm vào hàm + cột `payslips` + CHECK tổng.
- Trả lương chỉ qua `CashDocsService.postCash` với `relatedDocType 'PAYSLIP'`; số đã trả luôn đọc `paidByRelated` (phiếu hủy tự trừ).
- Chấm công trong kỳ của bảng đã chốt bị khóa (`assertNotLocked`).

## Kiểm

- `pnpm test` 29 file xanh; `pnpm test:int` 47 file xanh; `pnpm e2e nhan-vien` xanh; typecheck, lint, build web xanh.
