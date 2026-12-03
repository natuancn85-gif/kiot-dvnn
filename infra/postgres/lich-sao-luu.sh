#!/usr/bin/env bash
# Dịch vụ "sao-luu" (chạy cạnh CSDL, dùng chung socket):
#  - Lần đầu (chưa có bản nền / bản pg_dump nào): tạo ngay.
#  - Hằng đêm GIO_SAO_LUU (mặc định 1 giờ sáng): bản nền mới (pg_basebackup) + pg_dump; giữ GIU_BAN_NEN bản nền
#    (mặc định 7) và xóa WAL cũ hơn bản nền cũ nhất còn giữ; giữ pg_dump GIU_DUMP_NGAY ngày (mặc định 14).
#  - Mỗi phút: ghi /sao-luu/trang-thai/*.json cho dịch vụ cảnh báo.
# WAL do CSDL tự đẩy (day-wal) → mất tối đa ~1 phút dữ liệu khi hỏng máy chủ (ổ sao lưu còn nguyên).
set -u
S=/sao-luu TT=/sao-luu/trang-thai
mkdir -p "$S/wal" "$S/base" "$S/dump" "$TT"
chown postgres:postgres "$S" "$S/wal" "$S/base" "$S/dump" "$TT"
pgq() { gosu postgres psql -h /var/run/postgresql -U postgres -d "${POSTGRES_DB:-kiot}" -Atqc "$1"; }
ghi() { printf '%s' "$2" > "$TT/$1.tmp" && mv "$TT/$1.tmp" "$TT/$1"; }
loi() { echo "✘ $1"; ghi loi.json "{\"luc\":\"$(date -Iseconds)\",\"viec\":\"$1\"}"; }

ban_nen() {
  local ten tmp bat
  ten=$(date +%Y%m%d-%H%M%S)
  tmp="$S/base/.$ten"
  bat=$(date +%s)
  echo "… Tạo bản nền $ten"
  if gosu postgres pg_basebackup -h /var/run/postgresql -U postgres -D "$tmp" -Ft -z -X stream -c fast; then
    mv "$tmp" "$S/base/$ten"
    ghi ban-nen.json "{\"luc\":\"$(date -Iseconds)\",\"ten\":\"$ten\",\"giay\":$(( $(date +%s) - bat )),\"bytes\":$(du -sb "$S/base/$ten" | cut -f1)}"
    rm -f "$TT/loi.json"
  else
    rm -rf "$tmp"
    loi "tạo bản nền"
    return 1
  fi
  # Giữ GIU_BAN_NEN bản mới nhất; xóa WAL cũ hơn điểm bắt đầu của bản cũ nhất còn giữ.
  ls -1 "$S/base" | grep -v '^\.' | sort | head -n -"${GIU_BAN_NEN:-7}" | while read -r d; do rm -rf "${S:?}/base/$d"; done
  local cu wal
  cu=$(ls -1 "$S/base" | grep -v '^\.' | sort | head -1)
  wal=$(tar -xzOf "$S/base/$cu/base.tar.gz" backup_label 2>/dev/null | sed -n 's/^START WAL LOCATION: .*(file \([0-9A-F]*\))$/\1/p')
  [ -n "$wal" ] && gosu postgres pg_archivecleanup -x .gz "$S/wal" "$wal"
  return 0
}

dump() {
  local f
  f="$S/dump/kiot-$(date +%Y%m%d-%H%M).dump"
  if gosu postgres pg_dump -h /var/run/postgresql -U postgres -Fc -f "$f.tmp" "${POSTGRES_DB:-kiot}"; then
    mv "$f.tmp" "$f"
    ghi dump.json "{\"luc\":\"$(date -Iseconds)\",\"file\":\"$(basename "$f")\",\"bytes\":$(stat -c %s "$f")}"
    find "$S/dump" -name 'kiot-*.dump' -mtime +"${GIU_DUMP_NGAY:-14}" -delete
  else
    rm -f "$f.tmp"
    loi "pg_dump"
  fi
}

echo "… Đợi CSDL"
until gosu postgres pg_isready -q -h /var/run/postgresql; do sleep 2; done
[ -n "$(ls -1 "$S/base" | grep -v '^\.')" ] || ban_nen
[ -n "$(ls -1 "$S/dump" | grep '\.dump$')" ] || dump

while true; do
  if [ "$(date +%H)" = "$(printf %02d "${GIO_SAO_LUU:-1}")" ] && [ "$(cat "$TT/ngay-sao-luu" 2>/dev/null)" != "$(date +%F)" ]; then
    ban_nen && dump
    date +%F > "$TT/ngay-sao-luu"
  fi
  # Sau khi khôi phục (khoi-phuc.sh) → bản nền mới ngay
  if [ -f "$TT/yeu-cau-ban-nen" ]; then rm -f "$TT/yeu-cau-ban-nen"; ban_nen; fi
  # Trạng thái đẩy WAL (cảnh báo khi hỏng / chậm)
  ghi wal.json "$(pgq "SELECT json_build_object('luc', now(), 'daDay', archived_count, 'walCuoi', last_archived_wal,
      'lucDayCuoi', last_archived_time, 'loi', failed_count, 'lucLoiCuoi', last_failed_time) FROM pg_stat_archiver" || echo '{}')"
  sleep 60
done
