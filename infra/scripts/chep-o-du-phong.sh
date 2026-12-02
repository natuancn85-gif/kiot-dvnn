#!/usr/bin/env bash
# Không sao lưu lên mạng → nên có ổ dự phòng thứ 2 cất ở nơi khác (nhà riêng / két), mỗi tuần cắm vào chép 1 lần.
# Chép ổ sao lưu (bản nền + WAL + pg_dump) sang ổ dự phòng: chỉ chép tệp mới, xóa tệp ổ chính đã dọn → lần sau nhanh.
# Dùng: bash infra/scripts/chep-o-du-phong.sh chinh /Volumes/DuPhong
source "$(dirname "$0")/chung.sh"
can_env
DICH="${2:-}"
[ -n "$DICH" ] && [ -d "$DICH" ] || { echo "Dùng: bash infra/scripts/chep-o-du-phong.sh $MT /Volumes/<ổ dự phòng>  (ổ phải đang cắm)"; exit 1; }
DICH="$DICH/kiot-$MT"
mkdir -p "$DICH"
bat_dau=$(date +%s)
echo "▶ Chép $THU_MUC_SAO_LUU → $DICH"
# Chỉ dùng lệnh có sẵn (macOS / Linux). Tệp sao lưu không bao giờ bị sửa sau khi ghi xong → khác cỡ / chưa có thì chép.
cd "$THU_MUC_SAO_LUU"
moi=0
while IFS= read -r f; do
  d="$DICH/$f"
  if [ ! -f "$d" ] || [ "$(wc -c < "$f")" != "$(wc -c < "$d")" ] || [ "${f#./trang-thai/}" != "$f" ]; then
    mkdir -p "$(dirname "$d")"
    cp -p "$f" "$d.chep" && mv -f "$d.chep" "$d"
    moi=$((moi + 1))
  fi
done < <(find . -type f ! -name '*.tmp' ! -path './base/.*' ! -path './dien-tap/*')
# Xóa ở ổ dự phòng các tệp ổ chính đã dọn (bản nền / WAL quá hạn giữ)
cd "$DICH"
while IFS= read -r f; do [ -f "$THU_MUC_SAO_LUU/$f" ] || rm -f "$f"; done < <(find . -type f)
find . -mindepth 1 -type d -empty -delete
date -u '+%Y-%m-%dT%H:%M:%SZ' > "$THU_MUC_SAO_LUU/trang-thai/o-du-phong"
echo "✔ Xong ($moi tệp mới) trong $(( $(date +%s) - bat_dau )) giây: $(ls -1 "$DICH/base" | wc -l | tr -d ' ') bản nền, $(du -sh "$DICH" | cut -f1). Rút ổ, cất nơi khác."
