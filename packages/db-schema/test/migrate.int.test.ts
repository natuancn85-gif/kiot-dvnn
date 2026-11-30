import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDb, type TestDb } from '@kiot/test-kit'
import { migrate, SYNC_TABLES, TOMBSTONE_TABLES } from '../src/index'

let t: TestDb
beforeAll(async () => {
  t = await createTestDb({ migrate: false })
}, 120_000)
afterAll(async () => t?.drop())

describe('migration', () => {
  it('chạy sạch trên CSDL rỗng và chạy lần 2 không lỗi', async () => {
    const first = await migrate(t.url)
    expect(first.length).toBeGreaterThanOrEqual(2)
    const second = await migrate(t.url)
    expect(second).toEqual([])
  })
})

/** Quy tắc kiểu số theo tài liệu 12 §1.1 (01-csdl-gd1 §15.2). */
function expectedNumeric(table: string, col: string): string | undefined {
  const exact: Record<string, string> = {
    net_unit_price: '18,6',
    transfer_price: '18,6',
    unit_cost: '18,6',
    unit_cost_in: '18,6',
    opening_unit_cost: '18,6', // CR-010
    avg_cost: '18,6',
    cost_after: '18,6',
    step_value: '20,4',
    value_change: '20,4',
    cost_adjustment: '20,4',
    cogs: '20,4',
    return_cogs: '20,4',
    cost_amount: '20,4',
    branch_value_after: '20,4',
    stock_value: '20,4',
    price_mismatch_amount: '20,4',
    total_value: '20,4',
    total_diff_value: '20,4',
    diff_value: '20,4',
    value_in: '20,4',
    value_out: '20,4',
    disposal_value: '20,4',
    internal_issue_value: '20,4',
    stocktake_gain_value: '20,4',
    stocktake_loss_value: '20,4',
  }
  if (table === 'daily_branch_metrics' && col === 'amount') return '20,4'
  if (table === 'posted_doc_metrics' && col === 'amount') return '20,4' // CR-001: chỉ số hỗn hợp như daily_branch_metrics
  if (table === 'disposal_lines' && col === 'value') return '20,4'
  if (table === 'internal_issue_lines' && col === 'value') return '20,4'
  if (table === 'transfer_lines' && col === 'value') return '20,4'
  if (exact[col]) return exact[col]
  if (/(_ratio|^vat_rate|^vat_rate_sale|^vat_rate_purchase|^discount_ratio)$/.test(col)) return '9,4'
  if (
    /(qty|on_hand|onhand_|quantity|conversion_value|reserved|on_order|weight|^total_actual|^total_increase|^total_decrease)/.test(
      col,
    )
  )
    return '18,4'
  if (/(price|formula_value)/.test(col)) return '18,4'
  if (/points|^points_/.test(col)) return '18,2'
  return '18,2' // còn lại là tiền
}

describe('kiểu số theo tài liệu 12 §1.1', () => {
  it('mọi cột NUMERIC đúng độ chính xác; không có cột tiền/SL/giá dạng float/integer', async () => {
    const { rows } = await t.pool.query(`
      SELECT c.table_name, c.column_name, c.data_type, c.numeric_precision, c.numeric_scale
      FROM information_schema.columns c JOIN information_schema.tables tb
        ON tb.table_name = c.table_name AND tb.table_schema = c.table_schema
      WHERE c.table_schema = 'public' AND tb.table_type = 'BASE TABLE'
        AND c.table_name NOT LIKE 'audit_logs_%'`)
    const wrong: string[] = []
    for (const r of rows) {
      if (r.data_type === 'real' || r.data_type === 'double precision')
        wrong.push(`${r.table_name}.${r.column_name} là ${r.data_type}`)
      if (r.data_type !== 'numeric') continue
      const got = `${r.numeric_precision},${r.numeric_scale}`
      const exp = expectedNumeric(r.table_name, r.column_name)
      if (got !== exp) wrong.push(`${r.table_name}.${r.column_name}: ${got} (cần ${exp})`)
    }
    // cột integer có tên giống tiền / SL / giá
    for (const r of rows) {
      if (!['integer', 'bigint', 'smallint'].includes(r.data_type)) continue
      if (
        /(amount|price|cost|qty|debt|paid|total|value|cash)$/.test(r.column_name) &&
        r.column_name !== 'invoice_count'
      )
        wrong.push(`${r.table_name}.${r.column_name} là ${r.data_type}`)
    }
    expect(wrong).toEqual([])
    expect(rows.filter((r) => r.data_type === 'numeric').length).toBeGreaterThan(150)
  })
})

describe('trigger đồng bộ xuống máy bán (12 §6.5)', () => {
  it('mọi bảng trong danh sách đồng bộ có trigger bump_sync_txid', async () => {
    const { rows } = await t.pool.query(`
      SELECT event_object_table AS t FROM information_schema.triggers
      WHERE trigger_name LIKE 'trg_%_txid' GROUP BY event_object_table`)
    const have = new Set(rows.map((r) => r.t))
    expect(SYNC_TABLES.filter((x) => !have.has(x))).toEqual([])
  })

  it('mọi bảng có cột txid kiểu xid8 đều nằm trong danh sách (không quên bảng)', async () => {
    const { rows } = await t.pool.query(`SELECT table_name FROM information_schema.columns
      WHERE table_schema='public' AND column_name='txid' AND udt_name='xid8'`)
    const extra = rows
      .map((r) => r.table_name)
      .filter((x) => !(SYNC_TABLES as readonly string[]).includes(x) && x !== 'sync_tombstones')
    expect(extra).toEqual([])
  })

  it('UPDATE 1 dòng làm đổi txid; xóa cứng ghi tombstone', async () => {
    const id = '0190f000-0000-7000-8000-000000000001'
    await t.pool.query(`INSERT INTO roles(id, name) VALUES ($1, 'Thử')`, [id])
    const a = (await t.pool.query(`SELECT txid::text FROM roles WHERE id=$1`, [id])).rows[0].txid
    await t.pool.query(`UPDATE roles SET name='Thử 2' WHERE id=$1`, [id])
    const b = (await t.pool.query(`SELECT txid::text FROM roles WHERE id=$1`, [id])).rows[0].txid
    expect(BigInt(b)).toBeGreaterThan(BigInt(a))
    await t.pool.query(`INSERT INTO role_permissions(role_id, permission_key) VALUES ($1,'cost.view')`, [id])
    await t.pool.query(`DELETE FROM role_permissions WHERE role_id=$1`, [id])
    const tomb = await t.pool.query(
      `SELECT entity, entity_key FROM sync_tombstones WHERE entity='role_permissions'`,
    )
    expect(tomb.rows).toHaveLength(1)
    expect(tomb.rows[0].entity_key.permission_key).toBe('cost.view')
  })

  it('bảng có xóa cứng có trigger tombstone', async () => {
    const { rows } = await t.pool.query(
      `SELECT DISTINCT event_object_table AS t FROM information_schema.triggers WHERE trigger_name LIKE 'trg_%_tomb'`,
    )
    const have = new Set(rows.map((r) => r.t))
    expect(TOMBSTONE_TABLES.filter((x) => !have.has(x))).toEqual([])
  })
})

describe('ràng buộc nghiệp vụ trong CSDL', () => {
  it('khách lẻ không có nợ: CHECK invoices (customer_id IS NOT NULL OR debt = 0)', async () => {
    const { rows } = await t.pool.query(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint
      WHERE conrelid='invoices'::regclass AND contype='c'`)
    expect(rows.some((r) => /customer_id IS NOT NULL\) OR \(debt = /.test(r.d))).toBe(true)
  })
  it('không có CHECK on_hand >= 0 trên stock_balances (QĐ-03)', async () => {
    const { rows } = await t.pool.query(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint
      WHERE conrelid='stock_balances'::regclass AND contype='c'`)
    expect(rows.filter((r) => /on_hand/.test(r.d))).toEqual([])
  })
})
