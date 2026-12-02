#!/usr/bin/env bash
# Xem nhanh tình trạng: các dịch vụ, bản đang chạy, sao lưu, ổ đĩa, số hóa đơn hôm nay.
# Dùng: bash infra/scripts/trang-thai.sh chinh
source "$(dirname "$0")/chung.sh"
can_env
echo "■ Môi trường $MT — bản $PHIEN_BAN"
dc ps --format '{{.Service}}\t{{.Status}}' | sort | sed 's/^/  /'
echo "■ Sao lưu ($THU_MUC_SAO_LUU)"
TT="$THU_MUC_SAO_LUU/trang-thai"
for f in wal ban-nen dump len-mang loi; do
  [ -f "$TT/$f.json" ] && printf '  %-9s %s\n' "$f" "$(cat "$TT/$f.json")"
done
printf '  %-9s %s bản nền · %s tệp WAL · %s\n' "ổ" "$(ls -1 "$THU_MUC_SAO_LUU/base" 2>/dev/null | grep -vc '^\.')" \
  "$(ls -1 "$THU_MUC_SAO_LUU/wal" 2>/dev/null | wc -l)" "$(du -sh "$THU_MUC_SAO_LUU" 2>/dev/null | cut -f1)"
ls -1 "$THU_MUC_SAO_LUU/dien-tap" 2>/dev/null | tail -1 | sed 's/^/  diễn tập gần nhất: /'
echo "■ Ổ đĩa"
df -h "$THU_MUC_SAO_LUU" | awk 'NR==2{print "  ổ sao lưu: còn " $4 " / " $2}'
docker system df --format 'docker {{.Type}}: {{.Size}}' 2>/dev/null | head -3 | sed 's/^/  /'
echo "■ Hôm nay"
dc exec -T db psql -U postgres -d kiot -Atc "SELECT '  hóa đơn: ' || count(*) || ' · hóa đơn cuối: ' ||
  coalesce(to_char(max(created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI:SS'), '—') FROM invoices
  WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'" 2>/dev/null ||
  echo "  ✘ không đọc được CSDL"
