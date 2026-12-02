#!/usr/bin/env bash
# Khởi động lại CSDL (chỉ khi đổi cấu hình / ảnh CSDL). App gián đoạn ~10–30 giây: máy bán tự chuyển bán offline rồi gửi lại.
# Nên làm ngoài giờ bán. Dùng: bash infra/scripts/khoi-dong-lai-csdl.sh chinh
source "$(dirname "$0")/chung.sh"
can_env
anh_csdl
bat_dau=$(date +%s)
dc up -d db
doi_khoe db 300
dc up -d sao-luu
echo "✔ CSDL chạy lại sau $(( $(date +%s) - bat_dau )) giây"
