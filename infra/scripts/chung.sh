# Dùng chung cho các lệnh vận hành. Tham số đầu của mỗi lệnh: chinh (mặc định) | thu
set -euo pipefail
GOC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MT="${1:-chinh}"
case "$MT" in chinh) DU_AN=kiot ;; thu) DU_AN=kiot-thu ;; *) echo "Môi trường phải là 'chinh' hoặc 'thu'"; exit 1 ;; esac
ENV_FILE="$GOC/infra/.env.$MT"
PB_FILE="$GOC/infra/.phien-ban-$MT"
# Ảnh build lại mà nội dung không đổi → giữ nguyên mã ảnh (không kèm "attestation" có giờ build) → compose không tạo lại container thừa
export BUILDX_NO_DEFAULT_ATTESTATIONS=1
anh_csdl() { docker build -q ${BUILD_THEM:-} -f "$GOC/infra/postgres/Dockerfile" -t kiot-db:16 "$GOC" >/dev/null; }
export PHIEN_BAN="${PHIEN_BAN:-$(cat "$PB_FILE" 2>/dev/null || echo moi)}"
dc() { docker compose --progress quiet -p "$DU_AN" --env-file "$ENV_FILE" -f "$GOC/infra/compose.yml" "$@"; }
can_env() {
  [ -f "$ENV_FILE" ] || { echo "✘ Chưa có $ENV_FILE — chạy: bash infra/scripts/cai-dat.sh $MT"; exit 1; }
  set -a; source "$ENV_FILE"; set +a
}
doi_khoe() { # doi_khoe <dịch vụ> [giây]
  local s=$1 t=${2:-120} id st
  for _ in $(seq 1 "$t"); do
    id=$(dc ps -q "$s" 2>/dev/null || true)
    st=$( [ -n "$id" ] && docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo "?")
    [ "$st" = healthy ] && return 0
    sleep 1
  done
  echo "✘ $s chưa sẵn sàng sau ${t}s (trạng thái: $st)"; return 1
}
