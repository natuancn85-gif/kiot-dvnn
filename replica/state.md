# Trạng thái Replica

target: KiotViet (bản web chủ dự án đang dùng) @ xem ngày 2026-12-20
owner: third-party
goal: dựng lại theo app khác
stack: kiot-dvnn (TypeScript, NestJS, PostgreSQL, React, POS PWA) -> giữ nguyên
size: L
phase: deploy (dừng trước môi trường thật, chờ chủ dự án nói "làm")
coverage: recon 556/556 · thẻ 50/50 · audit QUA 57/61 dòng (4 skip có lý do) · parity 100

Thẻ mục tiêu: App KiotViet (third-party, phòng sạch) · bản dựng = repo natuancn85-gif/kiot-dvnn (own) · TRONG: 59 mục của sổ đối
chiếu (bán hàng, hàng hóa, giao dịch, đối tác, sổ quỹ, báo cáo, thiết lập) · NGOÀI: bán online, sàn, dịch vụ trả phí ·
Giữ: mọi quyết định QĐ-01…QĐ-18 trong CLAUDE.md, dữ liệu đã chuyển · Xong = check.py audit qua, test xanh, build xanh.

## decisions

- D1 ASSUMED: làm tiếp repo kiot-dvnn, không dựng app mới (chủ dự án đã có app đang chạy thử)
- D2 ASSUMED: câu hỏi về tiền, tồn kho, làm tròn, phân quyền lấy theo QĐ-01…QĐ-18 chủ dự án đã chốt trong CLAUDE.md, không hỏi lại
- D3 ASSUMED: chủ dự án bảo "không hỏi lại, tự quyết" (20/12) -> điểm dừng (b) ghi vào ## open thay vì chờ
- D4 ASSUMED: app dùng nội bộ -> bỏ entrepreneur, launch; brand chỉ chạy bước quét
- Nhật ký quyết định đầy đủ cho chủ dự án: /mnt/project-files/kiotviet-app/quyet-dinh.md (D1–D31 ở đó đánh số riêng)

## open

- Có cho cập nhật tồn kho / giá vốn bằng file Excel hàng hóa không (hiện chỉ qua chứng từ)?
- Khách hàng dùng chung cả chuỗi như KiotViet hay giữ riêng từng chi nhánh (QĐ-09)?
- Form khách hàng có cần Facebook, ảnh, chọn tỉnh / phường từ danh sách không (cần file danh mục)?
- Khi nào chuyển lịch sử hóa đơn, số dư quỹ, ngày nợ gốc, tài khoản nhân viên từ KiotViet sang?

## gaps

- Chưa so được con số với app gốc (lịch sử hóa đơn chưa chuyển sang; tuần xem không có giao dịch)
- Quét thương hiệu chưa qua theo máy: tên app gốc còn trong chú thích mã nguồn và tài liệu nội bộ (giao diện: 0 chỗ)
- Chưa in thử trên máy in thật

## log

- 2026-12-20 recon: bắt đầu (kiểm kê bằng lệnh trên bản dựng, màn hình gốc lấy từ sổ đối chiếu 13 vòng)
- 2026-12-20 recon: QUA (556 mục, sót 0)
- 2026-12-20 spec: QUA (50 thẻ, test mẫu `replica-golden.test.ts`)
- 2026-12-20 architect: QUA
- 2026-12-20 design: contrast.py mã thoát 0 sau khi sửa 2 màu
- 2026-12-20 build: 8 lát, xem build-log.md
- 2026-12-20 backend: danh sách bảo mật đánh dấu hết, xem backend.md
- 2026-12-20 test: đơn vị 236, tích hợp 456, giao diện 50 qua; bugs.md không có S1, S2
- 2026-12-20 diff: audit QUA, parity 98,6, must 32/32
- 2026-12-20 brand: chỉ quét; chưa qua theo máy (xem brand.md)
- 2026-12-20 deploy: lập deploy.md, DỪNG trước môi trường thật
- 2026-12-20 build (vòng 2): T058 đặt hàng nhập, T059 phân tích kinh doanh; sửa BUG-005 (con trỏ sau khi in)
- 2026-12-20 test, diff (vòng 2): đơn vị 239, tích hợp 459; audit QUA 57/61; parity 100
- 2026-12-21 test: chạy thử 36 tính năng × 200 lượt × 3 bộ dữ liệu (`apps/api/test/chay-200.int.test.ts`) — sạch sau khi sửa 2 lỗi (CR-066)
- 2026-12-21 build: T058 làm nốt — giảm giá, chi phí, trả trước NCC, in phiếu đặt (migration 0037, CR-066)
