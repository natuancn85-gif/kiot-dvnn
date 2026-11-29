import { describe, expect, it } from 'vitest'
import * as generated from '../src/generated/schema'
import * as modules from '../src/index'
import * as ledger from '../src/ledger'
import { getTableName, isTable } from 'drizzle-orm'

describe('lối vào db-schema', () => {
  it('mỗi bảng sinh ra nằm ở đúng 1 lối vào: index (module) hoặc ledger (posting-engine)', () => {
    const gen = Object.entries(generated)
      .filter(([, v]) => isTable(v as never))
      .map(([k]) => k)
    const inModules = new Set(Object.keys(modules))
    const inLedger = new Set(Object.keys(ledger))
    const missing = gen.filter((k) => !inModules.has(k) && !inLedger.has(k))
    const both = gen.filter((k) => inModules.has(k) && inLedger.has(k))
    expect(missing).toEqual([])
    expect(both).toEqual([])
  })
  it('lối vào ledger đúng danh sách LEDGER_TABLES', () => {
    const names = Object.values(ledger)
      .filter((v) => isTable(v as never))
      .map((t) => getTableName(t as never))
      .sort()
    expect(names).toEqual([...ledger.LEDGER_TABLES].sort())
  })
})
