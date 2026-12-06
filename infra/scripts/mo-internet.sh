#!/usr/bin/env bash
# Thử nhanh khi CHƯA có tên miền: mở app ra Internet bằng 2 địa chỉ miễn phí của Cloudflare (https://….trycloudflare.com),
# không cần tài khoản, không mở cổng router. Điện thoại / máy tính ở đâu cũng vào được.
# Địa chỉ ĐỔI mỗi lần máy / Docker khởi động lại → chạy lại lệnh này để xem địa chỉ mới (có Telegram thì tự nhắn).
# Dùng: bash infra/scripts/mo-internet.sh thu        (tắt: bash infra/scripts/mo-internet.sh thu tat)
# Có tên miền rồi → dùng Cloudflare Tunnel cố định (docs/trien-khai/README.md mục 5) và tắt cái này.
source "$(dirname "$0")/chung.sh"
can_env
DV="duong-ham-quan-ly duong-ham-ban-hang"
if [ "${2:-}" = tat ]; then
  dc --profile thu-nhanh stop $DV >/dev/null 2>&1 || true
  dc --profile thu-nhanh rm -f $DV >/dev/null 2>&1 || true
  bash "$GOC/infra/scripts/ghi-dia-chi-ban-hang.sh" "$MT" ""
  echo "✔ Đã tắt địa chỉ Internet tạm. Trong mạng nội bộ vẫn vào được: http://<tên máy>.local:${CONG_QUAN_LY:-8080}"
  exit 0
fi
# Rà bảo mật 04/12/2026: không mở ra Internet khi tài khoản mẫu (admin / quanly / thungan — 123456) còn đăng nhập được —
# ai biết mật khẩu mẫu cũng vào được. Đổi mật khẩu các tài khoản đó trước (hoặc MO_DU_DEMO=1 nếu chấp nhận rủi ro).
if [ "${MO_DU_DEMO:-}" != 1 ]; then
  for U in admin quanly thungan; do
    R=$(curl -fsS -m 10 -X POST "http://localhost:${CONG_QUAN_LY:-8080}/api/v1/auth/login" -H 'content-type: application/json' \
      --data "{\"username\":\"$U\",\"password\":\"123456\"}" 2>/dev/null || true)
    # `|| true`: chung.sh bật pipefail — không có token (mật khẩu đã đổi) thì grep trả 1 làm script thoát im lặng
    TOK=$(printf '%s' "$R" | grep -oE '"accessToken":"[^"]+"' | cut -d'"' -f4 || true)
    if [ -n "$TOK" ] || printf '%s' "$R" | grep -q TWO_FACTOR_REQUIRED; then
      [ -n "$TOK" ] && curl -fsS -m 10 -o /dev/null -X POST "http://localhost:${CONG_QUAN_LY:-8080}/api/v1/auth/logout" \
        -H "authorization: Bearer $TOK" 2>/dev/null || true
      echo "✘ Tài khoản mẫu \"$U\" vẫn dùng mật khẩu 123456 — đổi mật khẩu trước khi mở ra Internet"
      echo "  (Người dùng › sửa mật khẩu, hoặc: bash infra/scripts/dat-lai-dang-nhap.sh $MT $U)."
      echo "  Vẫn muốn mở: MO_DU_DEMO=1 bash infra/scripts/mo-internet.sh $MT"
      exit 1
    fi
  done
fi
dc --profile thu-nhanh up -d --no-deps $DV
dia_chi() { # địa chỉ trycloudflare của lần chạy hiện tại (đọc nhật ký từ lúc container bật)
  local id since
  id=$(dc --profile thu-nhanh ps -q "$1")
  [ -n "$id" ] || return 0
  since=$(docker inspect -f '{{.State.StartedAt}}' "$id")
  docker logs --since "$since" "$id" 2>&1 | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1
}
QL="" BH=""
for _ in $(seq 1 60); do
  QL=$(dia_chi duong-ham-quan-ly)
  BH=$(dia_chi duong-ham-ban-hang)
  [ -n "$QL" ] && [ -n "$BH" ] && break
  sleep 2
done
if [ -z "$QL" ] || [ -z "$BH" ]; then
  echo "✘ Chưa lấy được địa chỉ (mạng chặn Cloudflare?). Xem: docker compose -p $DU_AN logs duong-ham-quan-ly"
  exit 1
fi
# Nút "Bán hàng" trên trang quản lý mở đúng địa chỉ máy bán
bash "$GOC/infra/scripts/ghi-dia-chi-ban-hang.sh" "$MT" "$BH"
TIN="App ($MT) đã mở ra Internet:
• Trang quản lý: $QL
• Màn hình bán hàng: $BH
(Địa chỉ đổi khi máy chủ khởi động lại — chạy lại: bash infra/scripts/mo-internet.sh $MT)"
echo "✔ $TIN"
if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ]; then
  curl -fsS -o /dev/null "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage" \
    --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" --data-urlencode "text=$TIN" && echo "  (đã nhắn Telegram)" || true
fi
