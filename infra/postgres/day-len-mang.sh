# Dịch vụ "len-mang" (ảnh rclone): mỗi phút chép WAL mới, mỗi giờ đồng bộ bản nền + pg_dump lên B2 (đã mã hóa: remote "mang").
# Ghi /sao-luu/trang-thai/len-mang.json cho dịch vụ cảnh báo.
TT=/sao-luu/trang-thai
mkdir -p "$TT"
ghi() { printf '%s' "$2" > "$TT/$1.tmp" && mv "$TT/$1.tmp" "$TT/$1"; }
lan=0
while true; do
  ok=1
  rclone copy /sao-luu/wal mang:wal --exclude '*.tmp' --transfers 4 -q || ok=0
  if [ $((lan % 60)) = 0 ]; then
    rclone sync /sao-luu/base mang:base --exclude '.*/**' -q || ok=0
    rclone sync /sao-luu/dump mang:dump --exclude '*.tmp' -q || ok=0
    rclone delete mang:wal --min-age "${GIU_WAL_TREN_MANG_NGAY:-35}d" -q || true
  fi
  # Cảnh báo dựa vào giờ của lần đẩy thành công gần nhất (quá 15 phút → báo)
  [ $ok = 1 ] && ghi len-mang.json "{\"luc\":\"$(date -Iseconds)\"}"
  lan=$((lan + 1))
  sleep 60
done
