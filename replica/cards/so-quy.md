# Thẻ tính năng: sổ quỹ

### T039 Sổ quỹ: danh sách, lọc, tổng đầu kỳ / thu / chi / tồn

Ưu tiên: must · mục RT21 API145 API146 API147 API148 API149 và 14 mục khác
Kích hoạt: menu Sổ quỹ `/cashbook`
Đường đi: CashbookPage -> GET /cashbook/vouchers, summary (nhiều chi nhánh, loại quỹ)
Quy tắc: R01 tồn quỹ = đầu kỳ + thu − chi; R02 tài khoản quỹ có phân quyền từng người; R03 chuyển tiền giữa chi nhánh = phiếu chi gửi + phiếu thu nhận, không hủy / sửa tay
Trạng thái: trống · có phát sinh · tài khoản bị giới hạn
Tác động: không ghi CSDL khi xem; chuyển tiền ghi 2 phiếu
Ví dụ: đầu kỳ 1.000.000, thu 500.000, chi 200.000 -> tồn 1.300.000
Bằng chứng: OBSERVED sổ đối chiếu mục F1 · OBSERVED apps/api/test/cashbook.int.test.ts · OBSERVED apps/api/test/quy-chi-nhanh.int.test.ts

### T040 Lập phiếu thu / chi, loại thu chi

Ưu tiên: must · mục API158 API159 API160 API161 API162 API163 và 7 mục khác
Kích hoạt: Sổ quỹ -> + Phiếu thu / + Phiếu chi
Đường đi: form -> POST /cashbook/cash-docs -> bộ ghi sổ: cash_docs, cash_vouchers, công nợ nếu có đối tượng
Quy tắc: R01 cần quyền tạo phiếu thu / chi và quyền dùng tài khoản quỹ; R02 phiếu có đối tượng nợ làm đổi công nợ; R03 hủy ghi đảo tại ngày hủy; R04 chi vượt hạn mức nợ bị chặn ở chế độ chặn
Trạng thái: đang lập · hoàn thành · đã hủy · không quyền
Tác động: sổ quỹ ± · công nợ ± · in phiếu thu / chi A5
Ví dụ: phiếu chi 200.000 tiền mặt -> tồn quỹ 1.500.000 còn 1.300.000; hủy ngày sau ghi +200.000 ở ngày hủy
Bằng chứng: OBSERVED sổ đối chiếu mục F2 · OBSERVED apps/api/test/cashbook.int.test.ts
