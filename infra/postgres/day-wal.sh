#!/usr/bin/env bash
# archive_command: day-wal %p %f → /sao-luu/wal/<f>.gz (ghi file tạm, fsync, rồi đổi tên — không bao giờ để file dở).
set -euo pipefail
src=$1 name=$2 d=/sao-luu/wal
mkdir -p "$d"
[ -s "$d/$name.gz" ] && exit 0   # đã đẩy rồi (PostgreSQL gọi lại sau khi khởi động lại)
gzip -1 -c "$src" > "$d/$name.gz.tmp"
sync "$d/$name.gz.tmp"
mv "$d/$name.gz.tmp" "$d/$name.gz"
