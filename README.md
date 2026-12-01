# kiot-dvnn — App bán hàng + quản lý kho

App web cho chuỗi cửa hàng (tạp hóa / siêu thị mini), học theo nghiệp vụ KiotViet. Đọc `CLAUDE.md` trước khi viết code.

## Chạy thử nhanh

**Cách 1 — trên GitHub (không cần cài gì):** trang repo → **Code** → **Codespaces** → **Create codespace on main**.
Đợi cài xong (tự chạy migration + dữ liệu demo), gõ `pnpm dev`, mở cổng 5173 (quản lý) hoặc 5174 (bán hàng).

**Cách 2 — trên máy (cần Node 22, pnpm, Docker):**
```bash
pnpm install
pnpm db:up          # PostgreSQL + Redis
pnpm db:migrate
pnpm db:seed        # tài khoản admin / quanly / thungan — mật khẩu 123456
pnpm dev            # API http://localhost:3000 (tài liệu /api/docs), web :5173, POS :5174
```

## Kiểm tra
`pnpm typecheck && pnpm lint && pnpm test && pnpm test:int` — CI trên GitHub chạy đủ các bước này ở mỗi PR.

Tiến độ: `docs/tien-do.md` · Bàn giao từng phiên: `docs/ban-giao/`.
