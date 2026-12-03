#!/usr/bin/env bash
# Lối vào ảnh CSDL: tạo thư mục sao lưu (đúng chủ sở hữu) trước khi PostgreSQL đẩy WAL, rồi chạy lối vào gốc.
set -e
# (ổ gắn chỉ-đọc — diễn tập / khôi phục từ bản tải về — thì bỏ qua)
if [ "$(id -u)" = 0 ] && [ -d /sao-luu ] && [ -w /sao-luu ]; then
  mkdir -p /sao-luu/wal /sao-luu/base /sao-luu/dump /sao-luu/trang-thai
  chown postgres:postgres /sao-luu /sao-luu/wal /sao-luu/base /sao-luu/dump /sao-luu/trang-thai 2>/dev/null || true
fi
exec docker-entrypoint.sh "$@"
