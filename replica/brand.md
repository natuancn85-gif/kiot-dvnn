# Nhận diện (replica-brand) — chỉ chạy bước quét

App dùng nội bộ, đã có tên và màu riêng từ trước (không đặt tên mới trong vòng này — quyết định D4 trong `state.md`).

Lệnh: `python3 -I replica-brand/sweep.py . --config replica/brand.json` (ngày 2026-12-20) → **mã thoát 1, 819 chỗ**.

Phân loại 819 chỗ:

- Giao diện người dùng nhìn thấy (`apps/web/src`, `apps/pos/src`, `packages/ui/src`, câu lỗi API): **0 chỗ** ngoài chú thích mã nguồn.
- Màu của app gốc: 0 chỗ. Logo, hình ảnh của app gốc: không có trong repo.
- Chú thích mã nguồn, tài liệu `docs/`, `CLAUDE.md`, tên test (ghi "học theo nghiệp vụ của app gốc"): khoảng 700 chỗ.
- Công cụ chuyển dữ liệu `tooling/chuyen-du-lieu/` và hướng dẫn của nó: phải gọi đúng tên nguồn dữ liệu.

Kết luận: không có gì của app gốc hiện ra cho người dùng. Cổng quét **chưa qua theo nghĩa máy** vì tên app gốc còn trong chú thích và tài liệu
nội bộ. Nếu sau này phát hành ra ngoài công ty thì phải dọn nốt các chú thích này và chạy đủ bước đặt tên, tra nhãn hiệu.
