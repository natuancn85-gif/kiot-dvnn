# Thẻ tính năng: kế toán

### T054 Thuế và kế toán, hóa đơn điện tử

Ưu tiên: should · mục RT46 RT47 RT48 RT49 RT50 API319 và 24 mục khác
Kích hoạt: menu Thuế & Kế toán
Đường đi: TaxBooksPage, TaxDeclarationsPage, EInvoicesPage -> /accounting/*
Quy tắc: R01 tỷ lệ thuế hộ kinh doanh chỉ ở `tax-household.ts`; R02 module không ghi sổ, chỉ đọc; R03 chứng từ đã phát hành HĐĐT không hủy, không sửa (QĐ-11)
Trạng thái: chưa cấu hình · có sổ · đang phát hành · đã phát hành
Tác động: tax_declarations, einvoice_documents; gọi nhà cung cấp ngoài giao dịch
Ví dụ: doanh thu quý 300.000.000 ngành bán lẻ: GTGT 1% = 3.000.000, TNCN 0,5% = 1.500.000
Bằng chứng: OBSERVED sổ đối chiếu mục A2 (KV-039) · OBSERVED packages/domain-core/test/tax-household.test.ts · ASSUMED(D2) QĐ-18
