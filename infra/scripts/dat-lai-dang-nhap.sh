#!/usr/bin/env bash
# Quên mật khẩu / mất điện thoại xác thực 2 lớp: đặt mật khẩu mới ngẫu nhiên + tắt 2 lớp + đăng xuất mọi máy.
# Dùng: bash infra/scripts/dat-lai-dang-nhap.sh chinh <tên đăng nhập> [--giu-2-lop]
source "$(dirname "$0")/chung.sh"
can_env
[ -n "${2:-}" ] || { echo "Dùng: bash infra/scripts/dat-lai-dang-nhap.sh $MT <tên đăng nhập> [--giu-2-lop]"; exit 1; }
dc run --rm --no-deps -T migrate pnpm --silent --filter @kiot/db-schema exec tsx src/dat-lai-dang-nhap.ts "${@:2}"
