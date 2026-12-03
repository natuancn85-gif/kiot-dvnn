#!/usr/bin/env bash
# Chuyển người dùng KiotViet (tạo ở trạng thái ngừng) + lập lại phiếu nợ đầu với ngày nợ gốc — KHÔNG nhập lại hàng, tồn, khách, NCC.
# Chạy trên máy đang chạy app (Mac mini), trong Terminal: bash tooling/chuyen-du-lieu/chay-nguoi-dung-ngay-no.sh
# Mã bảo mật KiotViet và mật khẩu admin chỉ gõ vào đây (không hiện, không lưu ra file). Chạy thử trước, gõ GHI mới ghi thật.
set -euo pipefail
cd "$(dirname "$0")/../.."
APP="${APP_URL:-http://localhost:8090}"
# Máy không cài pnpm (Mac mini chỉ có Node) → dùng pnpm qua npx; chưa cài thư viện thì cài trước.
if command -v pnpm >/dev/null 2>&1; then PNPM=(pnpm); else PNPM=(npx -y pnpm@10.28.0); fi
[ -d node_modules ] || "${PNPM[@]}" install
GIO="$(date +%Y%m%d-%H%M%S)"
RA="tooling/chuyen-du-lieu/ket-qua/nguoi-dung-ngay-no-$GIO"
tom_tat() { awk '/^## /{p = ($0 ~ /^## (Người dùng|Sẽ nhập|Đã nhập|Lỗi)/)} p' "$1/bao-cao.md"; }

read -rp "Tên gian hàng KiotViet (phần trước .kiotviet.vn): " KV_GIAN_HANG
read -rp "Client ID (KiotViet › Thiết lập › Kết nối API): " KV_CLIENT_ID
read -rsp "Mã bảo mật (Client Secret — không hiện khi gõ): " KV_CLIENT_SECRET; echo
read -rp "Tên đăng nhập Chủ cửa hàng của app [admin]: " TK; TK="${TK:-admin}"
read -rsp "Mật khẩu tài khoản đó (không hiện khi gõ): " APP_MAT_KHAU; echo
read -rp "Mã xác thực 2 lớp 6 số (bỏ trống nếu chưa bật): " APP_OTP
export KV_GIAN_HANG KV_CLIENT_ID KV_CLIENT_SECRET APP_MAT_KHAU APP_OTP

echo; echo "== Chạy thử (không ghi gì) =="
"${PNPM[@]}" -s chuyen-du-lieu --app "$APP" --tai-khoan "$TK" --chi nguoi-dung,ngay-no --ra "$RA-thu" ${@+"$@"}
echo; tom_tat "$RA-thu"
echo
read -rp "Gõ GHI (chữ hoa) để ghi thật, Enter để thôi: " OK
[ "$OK" = "GHI" ] || { echo "Không ghi gì."; exit 0; }
if [ -n "$APP_OTP" ]; then read -rp "Mã xác thực 2 lớp MỚI: " APP_OTP; export APP_OTP; fi
echo; echo "== Ghi thật =="
"${PNPM[@]}" -s chuyen-du-lieu --app "$APP" --tai-khoan "$TK" --chi nguoi-dung,ngay-no --ghi --ra "$RA" ${@+"$@"}
echo; tom_tat "$RA"
echo; echo "Báo cáo đầy đủ: $RA/bao-cao.md"
