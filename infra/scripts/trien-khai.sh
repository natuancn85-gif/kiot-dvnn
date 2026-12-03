#!/usr/bin/env bash
# Cập nhật app KHÔNG GIÁN ĐOẠN: build bản mới → tạo/cập nhật bảng → thay API từng bản (a rồi b) → chép giao diện, việc nền, cảnh báo.
# Trong lúc thay 1 bản, Caddy chuyển mọi yêu cầu sang bản còn lại; máy bán vẫn bán bình thường.
# Dùng: bash infra/scripts/trien-khai.sh chinh     (hoặc: thu)
# Quy tắc: migration phải "tương thích ngược" (bản API cũ vẫn chạy được trên bảng mới) — xem CLAUDE.md.
source "$(dirname "$0")/chung.sh"
can_env
cd "$GOC"
V="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M)"
export PHIEN_BAN="$V"
bat_dau=$(date +%s)

echo "▶ [1/5] Build bản $V"
docker build -q ${BUILD_THEM:-} -f infra/Dockerfile --target app --build-arg PHIEN_BAN="$V" -t "kiot-app:$V" . >/dev/null
docker build -q ${BUILD_THEM:-} -f infra/Dockerfile --target web -t "kiot-web:$V" . >/dev/null
anh_csdl
echo "$V" > "$PB_FILE"

echo "▶ [2/5] CSDL + sao lưu"
# CSDL không khởi động lại khi cập nhật app (--no-recreate). Đổi cấu hình CSDL: bash infra/scripts/khoi-dong-lai-csdl.sh
dc up -d --no-recreate db redis
doi_khoe db 180
dc up -d --no-deps sao-luu
db_id=$(dc ps -q db)
if [ -n "$db_id" ] && [ "$(docker inspect -f '{{.Image}}' "$db_id")" != "$(docker image inspect -f '{{.Id}}' kiot-db:16)" ]; then
  echo "  ⚠ Ảnh CSDL có bản mới (script sao lưu / cấu hình) — áp dụng lúc vắng khách: bash infra/scripts/khoi-dong-lai-csdl.sh $MT"
fi

echo "▶ [3/5] Tạo / cập nhật bảng"
dc run --rm --no-deps migrate

echo "▶ [4/5] Thay API từng bản"
for s in api-a api-b; do
  dc up -d --no-deps "$s"
  doi_khoe "$s" 180
  echo "  ✔ $s chạy bản $V"
done

echo "▶ [5/5] Giao diện, việc nền, cảnh báo"
dc run --rm --no-deps giao-dien
# Cổng vào Caddy: cấu hình compose không đổi → compose giữ nguyên container, chỉ nạp lại cấu hình (không rớt kết nối đang mở)
dc up -d --no-deps web
dc exec -T web caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 ||
  { echo "✘ infra/web/Caddyfile sai — web vẫn chạy cấu hình cũ. Kiểm: docker compose exec web caddy validate --config /etc/caddy/Caddyfile"; exit 1; }
dc exec -T web caddy reload --config /etc/caddy/Caddyfile --force >/dev/null 2>&1 ||
  { echo "  ⚠ Không nạp lại được cấu hình web → khởi động lại web (gián đoạn ~1 giây)"; dc restart web >/dev/null; }
dc up -d --no-deps viec-nen canh-bao
[ -n "${COMPOSE_PROFILES:-}" ] && dc up -d --no-deps cloudflared || true
doi_khoe viec-nen 180

# Dọn ảnh cũ (giữ 3 bản gần nhất để quay lại khi cần)
for img in kiot-app kiot-web; do
  docker images "$img" --format '{{.Tag}} {{.CreatedAt}}' | sort -k2 -r | awk 'NR>3{print $1}' |
    while read -r t; do docker rmi "$img:$t" >/dev/null 2>&1 || true; done
done
echo "✔ Xong bản $V trong $(( $(date +%s) - bat_dau )) giây. Trạng thái: bash infra/scripts/trang-thai.sh $MT"
