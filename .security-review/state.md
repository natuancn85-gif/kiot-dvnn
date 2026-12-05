v7 | commit: 0a58ed38d62019774a2d112a135e052047190a64 | date: 2026-12-05 | stack: NestJS+Postgres API, React/Vite web+POS PWA, Docker/Caddy | auth: apps/api/src/modules/platform/auth/access.guard.ts (global guard, @Public opt-out, @RequirePermission/@BranchScope)

## checked (path: verdict@sha7)

apps/api/src/modules/platform/auth/jwt.ts: safe@0a58ed3
apps/api/src/modules/platform/auth/access.guard.ts: safe@0a58ed3
apps/api/src/modules/platform/auth/decorators.ts: safe@0a58ed3
apps/api/src/modules/platform/auth/auth.service.ts: safe@0a58ed3
apps/api/src/modules/platform/auth/secrets.ts: safe@0a58ed3
apps/api/src/modules/platform/auth/password.ts: safe@0a58ed3
apps/api/src/bootstrap.ts: safe@0a58ed3
apps/api/src/modules/platform/users/users.service.ts: safe@0a58ed3
apps/api/src/modules/platform/roles/roles.service.ts: safe@0a58ed3
apps/api/src/modules/platform/cost/invariants.controller.ts: safe@0a58ed3
apps/api/src/modules/platform/print-templates/print-templates.controller.ts: safe@0a58ed3
apps/api/src/modules/platform/notifications/notifications.controller.ts: safe@0a58ed3
packages/contracts/src/print/sanitize.ts: safe@0a58ed3
packages/ui/src/print/printer.ts: safe@0a58ed3
apps/api/src/modules/catalog/products.controller.ts: safe@0a58ed3
apps/api/src/modules/accounting/accounting.controller.ts: safe@0a58ed3
apps/api/src/modules/accounting/einvoice.service.ts: safe@0a58ed3
apps/api/src/modules/sync/offline-invoices.service.ts: safe@0a58ed3
apps/api/src/modules/cashbook/cashbook.controller.ts: safe@0a58ed3
infra/compose.yml: safe@0a58ed3

## findings (id sev kind path status)

F1 MED branch-scope-authz apps/api/src/modules/promotions/promotions.service.ts (+ hr/commission.service.ts, catalog/price-books.service.ts, platform/settings/settings.controller.ts) fixed@CR-048 (nhánh claude/project-thread-7gg2ho)
F2 LOW sync-overfetch apps/api/src/modules/sync/catalog-sync.service.ts open (mọi người thuộc chi nhánh tải được khách hàng; chờ chủ dự án quyết)

## accepted (user-approved risks: never re-report)

- Hàng hóa / giá bán chung là danh mục dùng chung cả chuỗi (như KiotViet).
- Mật khẩu mẫu 123456 ở bản thử kiot-thu là cố ý (chủ dự án biết).

## unreviewed (areas skipped for budget)

- Dependency manifests (package.json / pnpm-lock), nhập Excel (xlsx-guard)
- Phần ghi: inventory, purchasing, partners, reports services
- apps/web, apps/pos chi tiết
