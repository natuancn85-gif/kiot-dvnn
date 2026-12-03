#!/usr/bin/env bash
# Dựng lại thư mục dữ liệu PostgreSQL từ bản nền + WAL. Chạy trong container tạm (CSDL đang TẮT), do
# infra/scripts/khoi-phuc.sh và dien-tap-khoi-phuc.sh gọi — không chạy tay.
#   khoi-phuc-du-lieu <thư mục dữ liệu> [thời điểm "YYYY-MM-DD HH:MM[:SS]" giờ VN | moi-nhat]
set -euo pipefail
D=$1 MOC=${2:-moi-nhat} S=/sao-luu
if [ "$MOC" = moi-nhat ]; then
  ban=$(ls -1 "$S/base" | grep -v '^\.' | sort | tail -1)
else
  moc_ten=$(date -d "$MOC" +%Y%m%d-%H%M%S) || { echo "✘ Thời điểm không đúng dạng: $MOC"; exit 1; }
  ban=$(ls -1 "$S/base" | grep -v '^\.' | sort | awk -v m="$moc_ten" '$0 <= m' | tail -1)
fi
[ -n "${ban:-}" ] || { echo "✘ Không có bản nền nào trước thời điểm $MOC"; exit 1; }
echo "… Dùng bản nền $ban"
find "$D" -mindepth 1 -delete
tar -xzf "$S/base/$ban/base.tar.gz" -C "$D"
tar -xzf "$S/base/$ban/pg_wal.tar.gz" -C "$D/pg_wal"
touch "$D/recovery.signal"
{
  echo "restore_command = 'lay-wal %f %p'"
  echo "recovery_target_timeline = 'latest'"
  echo "recovery_target_action = 'promote'"
  if [ "$MOC" != moi-nhat ]; then echo "recovery_target_time = '$(date -d "$MOC" '+%Y-%m-%d %H:%M:%S%z')'"; fi
} >> "$D/postgresql.auto.conf"
chown -R postgres:postgres "$D"
chmod 700 "$D"
echo "✔ Đã dựng dữ liệu từ $ban — khởi động CSDL để chạy lại WAL tới ${MOC}"
