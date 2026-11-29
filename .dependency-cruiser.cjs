/** Luật phụ thuộc — hợp đồng tích hợp mục 1, mục 2. CI chạy `pnpm depcruise`; vi phạm = không gộp được. */
module.exports = {
  forbidden: [
    {
      name: 'domain-core-pure',
      comment: 'domain-core chạy cả trên trình duyệt (POS offline): không import module lõi của Node.',
      severity: 'error',
      from: { path: '^packages/domain-core/src' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'domain-core-pure',
      comment: 'domain-core: không CSDL, không mạng, không gói máy chủ.',
      severity: 'error',
      from: { path: '^packages/domain-core/src' },
      to: {
        path: [
          'node_modules/(pg|drizzle-orm|@nestjs|express|ioredis|bullmq)/',
          '^packages/(db-schema|posting-engine|test-kit|api-client|ui)/',
          '^apps/',
        ],
      },
    },
    {
      name: 'contracts-no-deps',
      severity: 'error',
      from: { path: '^packages/contracts/src' },
      to: { path: '^(packages/(?!contracts/)|apps/)' },
    },
    {
      name: 'frontend-no-server',
      comment:
        'web, pos, ui chỉ gọi máy chủ qua api-client; không import apps/api, posting-engine, db-schema.',
      severity: 'error',
      from: { path: '^(apps/(web|pos)|packages/ui)/' },
      to: { path: '^(apps/api|packages/(posting-engine|db-schema|test-kit))/' },
    },
    {
      name: 'only-posting-engine-writes-ledger',
      comment: 'Chỉ posting-engine (và test-kit, module reports) được dùng bảng sổ (db-schema/ledger).',
      severity: 'error',
      from: { pathNot: '^(packages/(posting-engine|test-kit|db-schema)|apps/api/src/modules/reports)/' },
      to: { path: '^packages/db-schema/src/(ledger\\.ts|generated/)' },
    },
    {
      name: 'module-via-index-only',
      comment: 'Trong apps/api, module A chỉ import module B qua modules/B/index.ts.',
      severity: 'error',
      from: { path: '^apps/api/src/modules/([^/]+)/' },
      to: {
        path: '^apps/api/src/modules/[^/]+/',
        pathNot: ['^apps/api/src/modules/$1/', '^apps/api/src/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'no-test-kit-in-src',
      comment: 'test-kit chỉ dùng trong test.',
      severity: 'error',
      from: { path: '^(apps|packages)/[^/]+/src/', pathNot: '^packages/test-kit/' },
      to: { path: '^packages/test-kit/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|generated/relations\\.ts)' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
    },
  },
}
