/** Cố ý vi phạm luật phụ thuộc → dependency-cruiser phải báo lỗi (để chắc luật chạy thật — S02). */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'

const created: string[] = []
function put(path: string, content: string) {
  mkdirSync(path.replace(/\/[^/]+$/, ''), { recursive: true })
  writeFileSync(path, content)
  created.push(path)
}
function cruise(paths: string[]): { ok: boolean; out: string } {
  try {
    const out = execFileSync(
      'npx',
      ['depcruise', ...paths, '--config', '.dependency-cruiser.cjs', '--output-type', 'err'],
      { encoding: 'utf8', stdio: 'pipe' },
    )
    return { ok: true, out }
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string }
    return { ok: false, out: (err.stdout ?? '') + (err.stderr ?? '') }
  }
}
afterEach(() => {
  for (const p of created.splice(0)) rmSync(p, { recursive: true, force: true })
  rmSync('apps/api/src/modules/__tmpa', { recursive: true, force: true })
  rmSync('apps/api/src/modules/__tmpb', { recursive: true, force: true })
})

describe('dependency-cruiser bắt vi phạm', { timeout: 60_000 }, () => {
  it('domain-core import node:fs → lỗi domain-core-pure', () => {
    put(
      'packages/domain-core/src/__violation.ts',
      "import { readFileSync } from 'node:fs'\nexport const x = readFileSync\n",
    )
    const r = cruise(['packages/domain-core/src'])
    expect(r.ok).toBe(false)
    expect(r.out).toContain('domain-core-pure')
  })
  it('module A import file bên trong module B → lỗi module-via-index-only', () => {
    put('apps/api/src/modules/__tmpb/internal.ts', 'export const secret = 1\n')
    put('apps/api/src/modules/__tmpb/index.ts', 'export const ok = 1\n')
    put(
      'apps/api/src/modules/__tmpa/x.ts',
      "import { secret } from '../__tmpb/internal'\nimport { ok } from '../__tmpb/index'\nexport const y = secret + ok\n",
    )
    const r = cruise(['apps/api/src/modules'])
    expect(r.ok).toBe(false)
    expect(r.out).toContain('module-via-index-only')
    expect(r.out).not.toMatch(/__tmpb\/index\.ts/)
  })
  it('module nghiệp vụ import bảng sổ → lỗi only-posting-engine-writes-ledger', () => {
    put(
      'apps/api/src/modules/__tmpa/bad.ts',
      "import { stockMovements } from '@kiot/db-schema/ledger'\nexport const z = stockMovements\n",
    )
    const r = cruise(['apps/api/src/modules'])
    expect(r.ok).toBe(false)
    expect(r.out).toContain('only-posting-engine-writes-ledger')
  })
  it('repo hiện tại không vi phạm', () => {
    const r = cruise(['apps', 'packages'])
    expect(r.out).not.toMatch(/error/i)
    expect(r.ok).toBe(true)
  })
})
