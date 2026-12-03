#!/usr/bin/env bash
# KHÔI PHỤC CSDL về 1 thời điểm (hoặc mới nhất) từ ổ sao lưu. App tạm dừng trong lúc khôi phục (máy bán vẫn bán offline).
# Dữ liệu hiện tại được giữ lại trong volume "<dự án>_pgdata_truoc_<giờ>" phòng khi cần lấy lại.
# Dùng: bash infra/scripts/khoi-phuc.sh chinh "2026-12-02 15:30"      (giờ Việt Nam)
#       bash infra/scripts/khoi-phuc.sh chinh moi-nhat
source "$(dirname "$0")/chung.sh"
can_env
MOC="${2:-}"
[ -n "$MOC" ] || { echo "Thiếu thời điểm. Vd: bash infra/scripts/khoi-phuc.sh $MT \"2026-12-02 15:30\"  hoặc  moi-nhat"; exit 1; }
if [ "${DONG_Y:-}" != 1 ]; then
  echo "⚠️  Sẽ đưa CSDL $MT về: $MOC. Mọi dữ liệu SAU thời điểm này sẽ không còn trong app (vẫn giữ bản cũ để tra lại)."
  read -r -p "Gõ KHOI PHUC để tiếp tục: " ok
  [ "$ok" = "KHOI PHUC" ] || { echo "Đã hủy."; exit 1; }
fi
bat_dau=$(date +%s)
TS=$(date +%Y%m%d%H%M%S)
VOL="${DU_AN}_pgdata"

echo "▶ [1/5] Tạm dừng app + CSDL"
dc stop web api-a api-b viec-nen canh-bao len-mang cloudflared >/dev/null 2>&1 || true
# CSDL còn chạy được → đẩy nốt đoạn WAL cuối vào ổ sao lưu trước khi tắt (để khôi phục được tới phút cuối)
if dc exec -T db psql -U postgres -d kiot -Atc "SELECT pg_walfile_name(pg_switch_wal())" >/tmp/kiot-wal-cuoi 2>/dev/null; then
  for _ in $(seq 1 30); do
    [ "$(dc exec -T db psql -U postgres -d kiot -Atc "SELECT last_archived_wal >= '$(cat /tmp/kiot-wal-cuoi)' FROM pg_stat_archiver")" = t ] && break
    sleep 1
  done
fi
dc stop sao-luu db

echo "▶ [2/5] Giữ lại dữ liệu hiện tại → ${VOL}_truoc_$TS"
docker run --rm --entrypoint sh -v "$VOL:/tu" -v "${VOL}_truoc_$TS:/den" kiot-db:16 -c 'cp -a /tu/. /den/'

echo "▶ [3/5] Dựng dữ liệu từ bản sao lưu"
docker run --rm --entrypoint khoi-phuc-du-lieu -v "$VOL:/var/lib/postgresql/data" -v "$THU_MUC_SAO_LUU:/sao-luu" \
  kiot-db:16 /var/lib/postgresql/data "$MOC"

echo "▶ [4/5] Chạy lại thay đổi tới thời điểm chọn"
dc up -d db
doi_khoe db 600
until [ "$(dc exec -T db psql -U postgres -d kiot -Atc 'SELECT pg_is_in_recovery()' 2>/dev/null)" = f ]; do sleep 2; done
dc exec -T db psql -U postgres -d kiot -qc "ALTER SYSTEM RESET restore_command" -c "ALTER SYSTEM RESET recovery_target_time" \
  -c "ALTER SYSTEM RESET recovery_target_action" -c "ALTER SYSTEM RESET recovery_target_timeline" -c "SELECT pg_reload_conf()" >/dev/null
CUOI=$(dc exec -T db psql -U postgres -d kiot -Atc "SELECT coalesce(to_char(max(created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS'), '—') FROM invoices")

echo "▶ [5/5] Bật lại app + tạo bản sao lưu mới"
touch "$THU_MUC_SAO_LUU/trang-thai/yeu-cau-ban-nen"
dc up -d --no-deps sao-luu api-a api-b viec-nen web canh-bao
[ -n "${COMPOSE_PROFILES:-}" ] && dc up -d --no-recreate || true
doi_khoe api-a 180 && doi_khoe api-b 180
echo "✔ Khôi phục xong trong $(( $(date +%s) - bat_dau )) giây. Hóa đơn cuối cùng trong CSDL: $CUOI"
echo "  Dữ liệu trước khi khôi phục: volume ${VOL}_truoc_$TS (xóa khi chắc chắn không cần: docker volume rm ${VOL}_truoc_$TS)"
