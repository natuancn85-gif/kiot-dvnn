# Một Dockerfile, 2 ảnh:
#   app — API NestJS + việc nền + công cụ vận hành (migrate, kiểm bất biến, cảnh báo)
#   web — gói giao diện (trang quản lý + màn hình bán hàng); khi cập nhật chỉ CHÉP tệp sang ổ chung,
#         Caddy (ảnh caddy chính thức, cấu hình infra/web/Caddyfile) chạy liên tục, không khởi động lại
# Build: docker compose -f infra/compose.yml build   (Mac mini M4 → ảnh arm64; máy Intel/AMD → amd64)

FROM node:22-bookworm-slim AS deps
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /app
COPY . .
# Mạng có proxy chặn TLS: truyền chứng chỉ gốc bằng --secret id=ca,src=<file.crt> (không lưu vào ảnh)
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile

FROM deps AS build-web
RUN pnpm --filter @kiot/web build && pnpm --filter @kiot/pos build

FROM busybox:1.37 AS web
COPY --from=build-web /app/apps/web/dist /moi/web
COPY --from=build-web /app/apps/pos/dist /moi/pos
COPY infra/web/chep-giao-dien.sh /usr/local/bin/chep-giao-dien
CMD ["chep-giao-dien"]

FROM deps AS app
ENV NODE_ENV=production TZ=Asia/Ho_Chi_Minh
ARG PHIEN_BAN=dev
ENV PHIEN_BAN=$PHIEN_BAN
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>r.json()).then(j=>process.exit(j.db?0:1),()=>process.exit(1))"
CMD ["node", "--import", "@swc-node/register/esm-register", "src/main.ts"]
