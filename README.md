# kiot-dvnn — App bán hàng + quản lý kho

App web cho chuỗi cửa hàng (tạp hóa / siêu thị mini), học theo nghiệp vụ KiotViet. Đọc `CLAUDE.md` trước khi viết code.

## Chạy thử nhanh

**Cách 1 — trên GitHub (không cần cài gì):** trang repo → **Code** → **Codespaces** → **Create codespace on main**.
Mỗi lần mở Codespaces, app **tự bật** (tạo bảng + dữ liệu demo nếu trống, rồi `pnpm dev`) và tự mở trang quản lý.
Thẻ **Cổng (Ports)**: 5173 = quản lý (admin / 123456), 5174 = bán hàng (thungan / 123456 — hoặc bấm "Bán hàng" ở trang quản lý, không cần đăng nhập lại); 3000 là máy chủ, không cần mở.
Lỡ tắt Terminal → gõ `bash scripts/chay-app.sh`. Codespaces tạo trước 02/12/2026: `git pull` rồi bấm F1 → **Codespaces: Rebuild Container** (hoặc xóa, tạo lại).

**Cách 2 — trên máy (cần Node 22, pnpm, Docker):**
```bash
pnpm install
pnpm db:up          # PostgreSQL + Redis
pnpm db:migrate
pnpm db:seed        # tài khoản admin / quanly / thungan — mật khẩu 123456
pnpm dev            # (hoặc gộp 3 bước trên: bash scripts/chay-app.sh) API http://localhost:3000 (tài liệu /api/docs), web :5173, POS :5174
```

## Kiểm tra
`pnpm typecheck && pnpm lint && pnpm test && pnpm test:int` — CI trên GitHub chạy đủ các bước này ở mỗi PR.

Tiến độ: `docs/tien-do.md` · Bàn giao từng phiên: `docs/ban-giao/`.
