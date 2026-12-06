import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import globals from 'globals'

/** Cấm thao tác số thực trên tiền / giá / SL ở các gói tính toán và ghi sổ (tài liệu 12 §1.2). */
const noFloatMoney = {
  'no-restricted-syntax': [
    'error',
    {
      selector: "CallExpression[callee.name='parseFloat']",
      message: 'Không dùng parseFloat cho tiền/giá/SL — dùng Money/Qty (domain-core).',
    },
    {
      selector: "CallExpression[callee.name='Number']",
      message: 'Không ép sang number cho tiền/giá/SL — dùng Money/Qty (domain-core).',
    },
    {
      selector: "CallExpression[callee.property.name='toFixed']",
      message: 'Không dùng toFixed — dùng roundMoney (domain-core).',
    },
    {
      selector: "MemberExpression[object.name='Math'][property.name=/^(round|floor|ceil)$/]",
      message: 'Không làm tròn bằng Math — dùng hàm làm tròn của domain-core.',
    },
  ],
}

export default tseslint.config(
  { ignores: ['**/dist/**', 'apps/mobile/www/**', 'apps/mobile/ios/**', 'apps/mobile/android/**', '**/node_modules/**', '**/generated/**', 'docs/**', '**/*.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: [
      'packages/domain-core/src/**/*.ts',
      'packages/posting-engine/src/**/*.ts',
      'apps/api/src/modules/**/*.ts',
      // S12: màn hình bán tính tiền bằng domain-core (04 C1) — không tự làm tròn / ép number.
      'apps/pos/src/**/*.{ts,tsx}',
    ],
    rules: noFloatMoney,
  },
)
