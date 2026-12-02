#!/usr/bin/env bash
# DIỄN TẬP khôi phục — KHÔNG đụng CSDL đang chạy: dựng 1 bản CSDL tạm từ ổ sao lưu, chạy lại WAL, kiểm bất biến (0 sai lệch),
# so số liệu với CSDL đang chạy, đo thời gian, rồi xóa bản tạm. Nên chạy mỗi tháng 1 lần. Kết quả lưu <ổ sao lưu>/dien-tap/.
# Dùng: bash infra/scripts/dien-tap-khoi-phuc.sh chinh [moi-nhat | "YYYY-MM-DD HH:MM"]
source "$(dirname "$0")/chung.sh"
can_env
MOC="${2:-moi-nhat}"
TS=$(date +%Y%m%d-%H%M%S)
VOL="${DU_AN}_dien_tap_$TS" NET="${DU_AN}_dien_tap_$TS" DB="${DU_AN}-dien-tap-$TS"
don_dep() { docker rm -f "$DB" >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; docker volume rm "$VOL" >/dev/null 2>&1; true; }
trap don_dep EXIT
bat_dau=$(date +%s)

echo "▶ [1/4] Dựng dữ liệu từ ổ sao lưu ($MOC)"
docker volume create "$VOL" >/dev/null
docker network create "$NET" >/dev/null
docker run --rm --entrypoint khoi-phuc-du-lieu -v "$VOL:/var/lib/postgresql/data" -v "$THU_MUC_SAO_LUU:/sao-luu:ro" \
  kiot-db:16 /var/lib/postgresql/data "$MOC"
t_dung=$(( $(date +%s) - bat_dau ))

echo "▶ [2/4] Chạy lại thay đổi (WAL)"
docker run -d --name "$DB" --network "$NET" --network-alias db-dien-tap -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" \
  -v "$VOL:/var/lib/postgresql/data" -v "$THU_MUC_SAO_LUU:/sao-luu:ro" kiot-db:16 postgres -c archive_mode=off -c max_connections=200 >/dev/null
# (max_connections phải ≥ CSDL gốc — compose.yml đặt 200 — nếu không PostgreSQL từ chối chạy lại WAL)
for _ in $(seq 1 3600); do
  [ "$(docker exec "$DB" psql -U postgres -d kiot -Atc 'SELECT pg_is_in_recovery()' 2>/dev/null)" = f ] && break
  if [ "$(docker inspect -f '{{.State.Running}}' "$DB")" != true ]; then
    docker logs --tail 15 "$DB"; echo "✘ CSDL tạm dừng giữa chừng — xem log ở trên"; exit 1
  fi
  sleep 1
done
t_wal=$(( $(date +%s) - bat_dau ))

echo "▶ [3/4] Kiểm bất biến trên bản khôi phục"
KQ=$(docker run --rm --network "$NET" -w /app -e DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@db-dien-tap:5432/kiot" \
  "kiot-app:$PHIEN_BAN" pnpm exec tsx tooling/van-hanh/kiem-bat-bien.ts) && OK=1 || OK=0
t_kiem=$(( $(date +%s) - bat_dau ))

echo "▶ [4/4] So với CSDL đang chạy"
DANG=$(dc exec -T db psql -U postgres -d kiot -Atc "SELECT json_build_object('hoaDon', (SELECT count(*) FROM invoices),
  'dongKho', (SELECT count(*) FROM stock_movements), 'hoaDonCuoi', (SELECT max(created_at) FROM invoices))")

mkdir -p "$THU_MUC_SAO_LUU/dien-tap"
F="$THU_MUC_SAO_LUU/dien-tap/$TS.txt"
{
  echo "Diễn tập khôi phục $MT lúc $TS — thời điểm khôi phục: $MOC"
  echo "Dựng từ bản nền: ${t_dung}s · chạy lại WAL xong: ${t_wal}s · kiểm bất biến xong: ${t_kiem}s (tổng)"
  echo "Bản khôi phục:   $KQ"
  echo "CSDL đang chạy:  $DANG"
  [ "$OK" = 1 ] && echo "KẾT QUẢ: ĐẠT (0 sai lệch)" || echo "KẾT QUẢ: KHÔNG ĐẠT — xem sai lệch ở trên"
} | tee "$F"
[ "$OK" = 1 ]
