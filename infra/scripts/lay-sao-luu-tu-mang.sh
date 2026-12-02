#!/usr/bin/env bash
# Máy chủ hỏng / mất ổ ngoài: tải bản sao lưu trên mạng (B2, đã mã hóa) về ổ sao lưu của máy mới, rồi khôi phục.
# Cần infra/.env.<mt> CŨ (cùng B2_* và SAO_LUU_MAT_KHAU_RCLONE — thiếu mật khẩu này thì không giải mã được).
# Dùng: bash infra/scripts/lay-sao-luu-tu-mang.sh chinh
#       rồi: bash infra/scripts/khoi-phuc.sh chinh moi-nhat
source "$(dirname "$0")/chung.sh"
can_env
[ -n "${B2_BUCKET:-}" ] || { echo "✘ Chưa có B2_BUCKET trong $ENV_FILE"; exit 1; }
mkdir -p "$THU_MUC_SAO_LUU"
echo "▶ Tải bản nền + WAL + pg_dump từ B2 về $THU_MUC_SAO_LUU (có thể mất vài phút)…"
dc run --rm --no-deps --entrypoint sh len-mang -c \
  'rclone copy mang:base /sao-luu/base -q && rclone copy mang:wal /sao-luu/wal -q && { rclone copy mang:dump /sao-luu/dump -q 2>/dev/null || true; }'
echo "✔ Đã tải: $(ls -1 "$THU_MUC_SAO_LUU/base" | wc -l) bản nền, $(ls -1 "$THU_MUC_SAO_LUU/wal" | wc -l) tệp WAL"
echo "  Tiếp theo: bash infra/scripts/khoi-phuc.sh $MT moi-nhat"
