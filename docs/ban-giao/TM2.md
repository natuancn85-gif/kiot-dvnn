# Bàn giao TM2 — Bản Windows không Docker (CR-052)

## Làm gì

- Máy chủ chạy không cần Redis (`DirectOutboxSink`) — bản 1 máy không cần cài Redis.
- Lệnh khởi tạo cửa hàng mới `pnpm --filter @kiot/db-schema khoi-tao --ten-chi-nhanh "…"` (in JSON tài khoản chủ).
- Bộ đóng gói `bash infra/windows/dong-goi.sh [thư mục]` → `dist/kiot-windows.zip` (~ zip gồm app đã gói JS, giao diện, thư viện Windows,
  Node, PostgreSQL, Caddy, cloudflared, WinSW). `KHONG_TAI=1` bỏ tải runtime (thử trên Linux).
- Bộ cài `CaiDat.cmd` / `cai-dat.ps1`, sao lưu `sao-luu.ps1`, khôi phục `khoi-phuc.ps1`, gỡ `go-cai-dat.ps1`, hướng dẫn `HUONG-DAN.txt`.

## Kiểm

- Test: `apps/api/test/tm2-khoi-tao.int.test.ts` (khởi tạo, chạy lại bỏ qua, đăng nhập), `platform-core.int.test.ts` (sự kiện không Redis).
- Trên Linux: gói `app/*.mjs` chạy migrate → sau-migrate → khoi-tao → API bằng `kiot_app`, không Redis → `/health` ok, đăng nhập ok.
- Workflow `Bản Windows` (`.github/workflows/windows.yml`) cài thật trên `windows-latest` bằng Windows PowerShell 5.1.

## Lưu ý cho phiên sau

- File `.ps1` trong repo lưu UTF-8 không BOM; `dong-goi.sh` tự thêm BOM + CRLF (PowerShell 5.1 cần BOM để đọc tiếng Việt).
- Thư viện có phần biên dịch theo hệ điều hành (hiện chỉ `@node-rs/argon2`) phải thêm bản `win32-x64-msvc` trong `dong-goi.sh`.
- Thêm thư viện ngoài mới cho API → `dong-goi-js.mjs` tự đưa vào `externals.json`; phiên bản lấy từ `node_modules` của workspace.
- Biến môi trường mới cho API → thêm cả vào khối `CaiWinSW $DV_APP` trong `cai-dat.ps1`.
- Đổi `PG_VER` khi có bản vá PostgreSQL 16 (link EnterpriseDB `postgresql-<bản>-windows-x64-binaries.zip`).
