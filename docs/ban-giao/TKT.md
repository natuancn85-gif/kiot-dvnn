# Bàn giao TKT — Module Thuế & Kế toán (CR-037)

- Nhánh `g1-thue-ke-toan` · migration `0019` · CR-037.

## Đã làm

1. Thiết lập thuế theo chi nhánh + ngành nghề theo nhóm hàng.
2. Sổ sách hộ kinh doanh S1a, S2a–S2e (lọc kỳ, dòng tổng).
3. Tờ khai quý / năm: xem trước, lập, đánh dấu đã nộp, bổ sung.
4. Hóa đơn điện tử: kết nối nhà cung cấp, phát hành (từng hóa đơn / nhiều hóa đơn / tự động khi bán), gửi lại khi lỗi, nhà cung cấp thử nghiệm.

## Chưa làm / lưu ý

- Nối nhà cung cấp HĐĐT thật: viết 1 lớp theo `EInvoiceProvider` (`issue`, có `ProviderError` tạm / vĩnh viễn), khai trong `PROVIDERS` (`available: true`).
- HĐĐT điều chỉnh / thay thế cho trả hàng (`sales_returns.e_invoice_adjust_status`) chưa làm.
- Doanh nghiệp khấu trừ thuế, nộp tờ khai điện tử trực tiếp lên cơ quan thuế: chưa làm.
- Nhánh Nhân viên (CR-038, migration 0020) cùng sửa file sinh tự động (`generated/schema.ts`, `openapi.json`, `api-client`) và menu:
  PR gộp sau chạy lại `pnpm --filter @kiot/db-schema gen` + `pnpm gen:api`.

## Kiểm

- `packages/domain-core/test/tax-household.test.ts` (5), `apps/api/test/thue-ke-toan.int.test.ts` (8, có `assertInvariants`),
  `tooling/e2e/thue-ke-toan.e2e.ts`. Toàn bộ test đơn vị + tích hợp, typecheck, lint xanh.
