#!/usr/bin/env bash
# Bật app để chạy thử (Codespaces tự gọi mỗi lần mở; trên máy thường gõ: bash scripts/chay-app.sh).
# 1) đợi CSDL sẵn sàng + tạo/cập nhật bảng  2) tạo dữ liệu demo nếu CSDL trống  3) pnpm dev.
set -u
cd "$(dirname "$0")/.."

# Kiểm 3 cổng: đều chạy → không bật lần hai; chạy dở (vd. API có, web không) → tắt hết rồi bật lại.
song() { node -e "fetch('http://127.0.0.1:$1$2').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))"; }
if song 3000 /health && song 5173 / && song 5174 /; then
  echo "✔ App đang chạy rồi. Mở thẻ Cổng (Ports): 5173 = quản lý, 5174 = bán hàng."
  exit 0
fi
if song 3000 /health || song 5173 / || song 5174 /; then
  echo "… App chạy chưa đủ 3 phần → tắt bản cũ, bật lại"
  pkill -f "pnpm -r --parallel" 2>/dev/null
  pkill -f "src/main.ts" 2>/dev/null
  pkill -f "vite" 2>/dev/null
  sleep 2
fi

[ -d node_modules ] || { corepack enable >/dev/null 2>&1; pnpm install; }

echo "… Đợi CSDL và tạo bảng (lần đầu có thể mất 1–2 phút)"
ok=0
for i in $(seq 1 30); do
  if pnpm -s db:migrate >/tmp/kiot-migrate.log 2>&1; then cat /tmp/kiot-migrate.log; ok=1; break; fi
  echo "  CSDL chưa sẵn sàng, thử lại sau 3 giây ($i/30)"
  sleep 3
done
[ "$ok" = 1 ] || { tail -20 /tmp/kiot-migrate.log; echo "✘ Không kết nối được CSDL. Chụp màn hình này gửi Claude."; exit 1; }

pnpm -s db:seed || { echo "✘ Tạo dữ liệu demo lỗi. Chụp màn hình này gửi Claude."; exit 1; }

echo ""
echo "▶ Đang bật app. Khi thấy dòng 'API chạy tại http://localhost:3000':"
echo "   mở thẻ Cổng (Ports) → 5173 = quản lý (admin / 123456), 5174 = bán hàng (thungan / 123456 — không cần mã máy)"
echo ""
exec pnpm dev
