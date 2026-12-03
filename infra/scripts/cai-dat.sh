#!/usr/bin/env bash
# Cài lần đầu 1 môi trường: tạo infra/.env.<mt> (mật khẩu ngẫu nhiên), thư mục sao lưu, build, tạo bảng, bật app.
# Dùng: bash infra/scripts/cai-dat.sh chinh        (hoặc: thu)
source "$(dirname "$0")/chung.sh"
command -v docker >/dev/null || { echo "✘ Chưa cài Docker Desktop"; exit 1; }
ngau_nhien() { LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c "${1:-40}"; }

if [ ! -f "$ENV_FILE" ]; then
  if [ "$MT" = chinh ]; then cq=8080; cb=8081; else cq=8090; cb=8091; fi
  tm="${THU_MUC_SAO_LUU:-$GOC/infra/sao-luu/$MT}"
  sed -e "s#^MOI_TRUONG=.*#MOI_TRUONG=$MT#" \
      -e "s#^COMPOSE_PROJECT_NAME=.*#COMPOSE_PROJECT_NAME=$DU_AN#" \
      -e "s#^CONG_QUAN_LY=.*#CONG_QUAN_LY=$cq#" \
      -e "s#^CONG_BAN_HANG=.*#CONG_BAN_HANG=$cb#" \
      -e "s#^THU_MUC_SAO_LUU=.*#THU_MUC_SAO_LUU=$tm#" \
      -e "s#^POSTGRES_PASSWORD=.*#POSTGRES_PASSWORD=$(ngau_nhien)#" \
      -e "s#^APP_DB_PASSWORD=.*#APP_DB_PASSWORD=$(ngau_nhien)#" \
      -e "s#^JWT_SECRET=.*#JWT_SECRET=$(ngau_nhien 64)#" \
      -e "s#^SECRET_BOX_KEY=.*#SECRET_BOX_KEY=$(ngau_nhien 64)#" \
      -e "s#^SAO_LUU_MAT_KHAU=.*#SAO_LUU_MAT_KHAU=$(ngau_nhien 48)#" \
      "$GOC/infra/.env.example" > "$ENV_FILE"
  mk=$(grep '^SAO_LUU_MAT_KHAU=' "$ENV_FILE" | cut -d= -f2)
  ob=$(docker run --rm rclone/rclone:1.76 obscure "$mk")
  sed -i.bak "s#^SAO_LUU_MAT_KHAU_RCLONE=.*#SAO_LUU_MAT_KHAU_RCLONE=$ob#" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
  chmod 600 "$ENV_FILE"
  echo "✔ Đã tạo $ENV_FILE (mật khẩu ngẫu nhiên). Thư mục sao lưu: $tm"
  echo "  → Chép file này cất ở chỗ an toàn (USB / trình quản lý mật khẩu)."
fi
set -a; source "$ENV_FILE"; set +a
mkdir -p "$THU_MUC_SAO_LUU"

bash "$GOC/infra/scripts/trien-khai.sh" "$MT"

export PHIEN_BAN="$(cat "$PB_FILE")"
if [ "${DU_LIEU_DEMO:-}" = 1 ]; then
  dc run --rm --no-deps -e DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@db:5432/kiot" migrate \
    pnpm --filter @kiot/db-schema seed
fi
