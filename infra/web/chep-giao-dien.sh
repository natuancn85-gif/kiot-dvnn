#!/bin/sh
# Chép giao diện bản mới vào ổ chung /www mà Caddy đang phục vụ — KHÔNG khởi động lại Caddy (không rớt kết nối).
# Thứ tự: tệp có mã băm (assets/…) trước → tệp "cửa vào" (index.html, sw.js, manifest…) sau, mỗi tệp đổi tên một phát.
# Tệp băm của bản cũ giữ lại 30 ngày để trình duyệt đang mở bản cũ vẫn tải được.
set -eu
for app in web pos; do
  src=/moi/$app dst=/www/$app
  mkdir -p "$dst"
  cd "$src"
  find . -type d -exec mkdir -p "$dst/{}" \;
  find . -type f ! -path './index.html' ! -name 'sw.js' ! -name 'registerSW.js' ! -name 'manifest.webmanifest' \
    -exec cp -f {} "$dst/{}" \;
  for f in manifest.webmanifest registerSW.js sw.js index.html; do
    [ -f "$f" ] || continue
    cp -f "$f" "$dst/.$f.moi" && mv -f "$dst/.$f.moi" "$dst/$f"
  done
  find "$dst/assets" -type f -mtime +30 -delete 2>/dev/null || true
  echo "  ✔ giao diện $app: $(find . -type f | wc -l) tệp"
done
