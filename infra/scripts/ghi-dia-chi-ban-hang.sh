#!/usr/bin/env bash
# Ghi địa chỉ màn hình bán hàng cho nút "Bán hàng" của trang quản lý (tệp /cau-hinh.json, đọc lúc chạy — không cần build lại).
# Trống → trang quản lý tự đoán: cùng máy, cổng bán hàng (8081 / 8091).
# Dùng: bash infra/scripts/ghi-dia-chi-ban-hang.sh chinh https://banhang.<tên miền>
source "$(dirname "$0")/chung.sh"
can_env
URL="${2:-}"
case "$URL" in "" | https://* | http://*) ;; *) echo "✘ Địa chỉ phải bắt đầu bằng https://"; exit 1 ;; esac
if printf '%s' "$URL" | grep -q '[^A-Za-z0-9.:/_-]'; then echo "✘ Địa chỉ có ký tự lạ: $URL"; exit 1; fi
if [ -n "$URL" ]; then
  dc run --rm --no-deps -T --entrypoint sh giao-dien -c "printf '{\"posUrl\":\"%s\"}' '$URL' > /www/web/cau-hinh.json"
else
  dc run --rm --no-deps -T --entrypoint sh giao-dien -c "rm -f /www/web/cau-hinh.json"
fi
