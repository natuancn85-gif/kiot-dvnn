#!/usr/bin/env bash
# TM2 — Đóng gói bản Windows (không Docker) thành 1 thư mục / 1 file zip để chép sang máy khách:
#   app/        máy chủ app + lệnh vận hành đã gói thành JavaScript (không kèm mã nguồn TypeScript)
#   web/ pos/   giao diện trang quản lý / màn hình bán hàng
#   node_modules/  thư viện ngoài (bản Windows x64)
#   migrations/ quyen.sql
#   runtime/    node, pgsql (PostgreSQL), caddy, cloudflared, winsw — tải bản Windows x64 lúc đóng gói
#   CaiDat.cmd + *.ps1  bộ cài / sao lưu / gỡ cài
# Dùng: bash infra/windows/dong-goi.sh [thư mục ra]   (KHONG_TAI=1: bỏ qua tải runtime — để thử trên Linux)
set -euo pipefail
GOC="$(cd "$(dirname "$0")/../.." && pwd)"
RA="$(realpath -m "${1:-$GOC/dist/kiot-windows}")"
NODE_VER="${NODE_VER:-22.23.5}"
# Bản PostgreSQL cho Windows (zip "binaries" của EnterpriseDB). Đổi PG_VER khi có bản vá mới.
PG_VER="${PG_VER:-16.4-1}"
WINSW_VER="${WINSW_VER:-2.12.0}"
PHIEN_BAN="${PHIEN_BAN:-$(git -C "$GOC" rev-parse --short HEAD 2>/dev/null || echo dev)}"

rm -rf "$RA" && mkdir -p "$RA"
echo "▸ Giao diện"
(cd "$GOC" && pnpm --filter @kiot/web build >/dev/null && pnpm --filter @kiot/pos build >/dev/null)
cp -r "$GOC/apps/web/dist" "$RA/web"
cp -r "$GOC/apps/pos/dist" "$RA/pos"

echo "▸ Máy chủ app"
node "$GOC/infra/windows/dong-goi-js.mjs" "$RA/app"

echo "▸ Thư viện ngoài (bản Windows)"
node - "$GOC" "$RA" <<'JS'
const fs = require('node:fs')
const [goc, ra] = process.argv.slice(2)
const ext = JSON.parse(fs.readFileSync(`${ra}/app/externals.json`, 'utf8'))
const dirs = ['apps/api', 'packages/db-schema', 'packages/domain-core', 'packages/posting-engine', 'packages/contracts']
const deps = {}
for (const name of ext) {
  let v = null
  for (const d of dirs) {
    // Đọc thẳng node_modules/<tên>/package.json (vài thư viện như drizzle-orm không cho require "<tên>/package.json").
    for (const f of [`${goc}/${d}/node_modules/${name}/package.json`, `${goc}/node_modules/${name}/package.json`]) {
      if (fs.existsSync(f)) { v = JSON.parse(fs.readFileSync(f, 'utf8')).version; break }
    }
    if (v) break
  }
  if (!v) throw new Error(`Không tìm được phiên bản của ${name}`)
  deps[name] = v
}
fs.writeFileSync(`${ra}/package.json`, JSON.stringify({ name: 'kiot-dvnn-windows', private: true, type: 'module', dependencies: deps }, null, 2) + '\n')
JS
(cd "$RA" && npm install --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error >/dev/null)
# Thư viện có phần biên dịch sẵn theo hệ điều hành: lấy thêm bản Windows x64.
ARGON=$(node -p "require('$RA/node_modules/@node-rs/argon2/package.json').version")
(cd "$RA" && npm install --no-save --force --ignore-scripts --no-audit --no-fund --loglevel=error \
  "@node-rs/argon2-win32-x64-msvc@$ARGON" >/dev/null)
rm -rf "$RA/node_modules/.bin"

echo "▸ CSDL + bộ cài"
cp -r "$GOC/packages/db-schema/migrations" "$RA/migrations"
cp "$GOC/infra/scripts/quyen.sql" "$RA/quyen.sql"
cp "$GOC/infra/windows/Caddyfile" "$GOC/infra/windows/"*.ps1 "$GOC/infra/windows/CaiDat.cmd" "$GOC/infra/windows/HUONG-DAN.txt" "$RA/"
echo "$PHIEN_BAN" > "$RA/PHIEN-BAN.txt"
# Windows PowerShell 5.1 chỉ đọc đúng tiếng Việt trong .ps1 khi file có BOM UTF-8; HUONG-DAN.txt cho Notepad: CRLF.
for f in "$RA"/*.ps1 "$RA/HUONG-DAN.txt"; do
  printf '\xEF\xBB\xBF' | cat - "$f" | sed 's/$/\r/' > "$f.tmp" && mv "$f.tmp" "$f"
done

if [ "${KHONG_TAI:-}" != 1 ]; then
  echo "▸ Tải runtime Windows x64"
  T="$RA/runtime" && mkdir -p "$T" && TMP="$(mktemp -d)"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VER/node-v$NODE_VER-win-x64.zip" -o "$TMP/node.zip"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VER/SHASUMS256.txt" -o "$TMP/node.sum"
  (cd "$TMP" && grep " node-v$NODE_VER-win-x64.zip\$" node.sum | sed "s#node-v$NODE_VER-win-x64.zip#node.zip#" | sha256sum -c -)
  unzip -q "$TMP/node.zip" -d "$TMP" && mv "$TMP/node-v$NODE_VER-win-x64" "$T/node"
  curl -fsSL "https://get.enterprisedb.com/postgresql/postgresql-$PG_VER-windows-x64-binaries.zip" -o "$TMP/pg.zip"
  unzip -q "$TMP/pg.zip" -d "$TMP/pg" && mv "$TMP/pg/pgsql" "$T/pgsql"
  # Bỏ phần không cần (giao diện pgAdmin, tài liệu) cho nhẹ.
  rm -rf "$T/pgsql/pgAdmin 4" "$T/pgsql/doc" "$T/pgsql/StackBuilder" "$T/pgsql/symbols"
  mkdir -p "$T/caddy" "$T/cloudflared" "$T/winsw"
  curl -fsSL "https://caddyserver.com/api/download?os=windows&arch=amd64" -o "$T/caddy/caddy.exe"
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" \
    -o "$T/cloudflared/cloudflared.exe"
  curl -fsSL "https://github.com/winsw/winsw/releases/download/v$WINSW_VER/WinSW-x64.exe" -o "$T/winsw/WinSW-x64.exe"
  rm -rf "$TMP"
  (cd "$(dirname "$RA")" && rm -f "$(basename "$RA").zip" && zip -qr "$(basename "$RA").zip" "$(basename "$RA")")
  echo "✔ $RA.zip"
fi
echo "✔ Xong: $RA (bản $PHIEN_BAN)"
