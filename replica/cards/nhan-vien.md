# Thẻ tính năng: nhân viên

### T053 Nhân viên: lịch làm, chấm công, bảng lương, hoa hồng

Ưu tiên: should · mục RT49 RT50 RT51 RT52 RT53 API332 và 38 mục khác
Kích hoạt: menu Nhân viên
Đường đi: EmployeesPage, TimekeepingPage, PaysheetsPage, CommissionPage -> /hr/*
Quy tắc: R01 lương chỉ tính bằng `computePayslip`; R02 trả lương = phiếu chi sổ quỹ; R03 chấm công trong kỳ lương đã chốt bị khóa; R04 hoa hồng theo người bán của hóa đơn
Trạng thái: chưa có bảng lương · tạm tính · đã chốt · đã trả
Tác động: paysheets, payslips, phiếu chi sổ quỹ
Ví dụ: lương 6.000.000 / 26 công, đi 24 công -> 5.538.462; hoa hồng 1% của 20.000.000 = 200.000
Bằng chứng: OBSERVED sổ đối chiếu mục A2 (KV-039) · OBSERVED packages/domain-core/test/payroll.test.ts
