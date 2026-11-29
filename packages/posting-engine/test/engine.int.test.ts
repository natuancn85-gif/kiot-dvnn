/** Test tích hợp bộ ghi sổ trên PostgreSQL thật (hợp đồng mục 10 — mục 2). */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DomainError } from '@kiot/contracts'
import { assertInvariants } from '@kiot/test-kit'
import { CashQuery, OutboxDispatcher, PartnerQuery, StockQuery, type OutboxMessage } from '../src'
import { line, scalar, setupWorld, type World } from './fixtures'
import { testIn, testOut, testPay } from './test-handlers'

let w: World
beforeAll(async () => {
  w = await setupWorld()
}, 180_000)
afterAll(async () => w?.t.drop())

const countAll = async () =>
  w.t.pool
    .query(
      `SELECT (SELECT count(*) FROM stock_movements)::int sm, (SELECT count(*) FROM test_docs)::int td,
     (SELECT count(*) FROM posted_documents)::int pd, (SELECT count(*) FROM cash_vouchers)::int cv,
     (SELECT count(*) FROM processed_client_events)::int pce, (SELECT count(*) FROM outbox_events)::int ob`,
    )
    .then((r) => r.rows[0])

async function expectDomain(p: Promise<unknown>, code: string) {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  )
  expect(e).toBeInstanceOf(DomainError)
  expect((e as DomainError).code).toBe(code)
}

const inDoc = (productId: string, qty: string, value: string, extra: object = {}) => ({
  branchId: w.b1,
  warehouseId: w.k1,
  supplierId: w.supplier1,
  lines: [{ lineId: line(), productId, qty, value }],
  ...extra,
})
const outDoc = (productId: string, qty: string, amount: string, extra: object = {}) => ({
  branchId: w.b1,
  warehouseId: w.k1,
  customerId: w.customer1 as string | null,
  lines: [{ lineId: line(), productId, qty, amount }],
  payments: [] as { fundId: string; amount: string }[],
  ...extra,
})

describe('ghi sổ', () => {
  it('phiếu nhập giả: tồn, giá vốn, công nợ NCC, phiếu chi, quỹ, tổng hợp ngày, outbox, nhật ký — bất biến xanh', async () => {
    const p = w.products[0]!
    const r = await w.engine.post(
      testIn,
      inDoc(p, '10', '1000000', { paid: { fundId: w.cash1, amount: '400000' } }),
      w.meta(),
    )
    expect(r.status).toBe('POSTED')
    expect(r.code).toMatch(/^TEST_IN-/)
    const [oh] = await StockQuery.onHand(w.t.pool, { productIds: [p], warehouseId: w.k1 })
    expect(oh!.onHand.toString()).toBe('10')
    const [bc] = await StockQuery.branchCost(w.t.pool, { branchId: w.b1, productIds: [p] })
    expect(bc!.avgCost.toString()).toBe('100000')
    expect(
      (await PartnerQuery.balance(w.t.pool, { type: 'SUPPLIER', partnerId: w.supplier1 })).debt.toString(),
    ).toBe('600000')
    expect((await CashQuery.fundBalance(w.t.pool, { fundId: w.cash1, at: new Date() })).toString()).toBe(
      '-400000',
    )
    expect(await scalar(w, `SELECT count(*) FROM outbox_events WHERE event_type = 'document.posted'`)).toBe(
      '1',
    )
    expect(w.audit.entries.at(-1)).toMatchObject({ action: 'POST', entityCode: r.code })
    await assertInvariants(w.t.pool)
  })

  it('vi phạm ràng buộc (bán vượt tồn) → không còn dòng nào được ghi', async () => {
    const before = await countAll()
    await expectDomain(
      w.engine.post(testOut, outDoc(w.products[1]!, '1', '10000'), w.meta()),
      'STOCK_INSUFFICIENT',
    )
    expect(await countAll()).toEqual(before)
  })

  it('khách lẻ phải trả đủ (QĐ-13); khách chi nhánh khác bị chặn (QĐ-09)', async () => {
    const p = w.products[2]!
    await w.engine.post(testIn, inDoc(p, '5', '50000'), w.meta())
    await expectDomain(
      w.engine.post(
        testOut,
        outDoc(p, '1', '20000', { customerId: null, payments: [{ fundId: w.cash1, amount: '10000' }] }),
        w.meta(),
      ),
      'WALKIN_DEBT_NOT_ALLOWED',
    )
    await expectDomain(
      w.engine.post(testOut, outDoc(p, '1', '20000', { customerId: w.customerOtherBranch }), w.meta()),
      'BRANCH_SCOPE_DENIED',
    )
    const ok = await w.engine.post(
      testOut,
      outDoc(p, '1', '20000', { customerId: null, payments: [{ fundId: w.cash1, amount: '20000' }] }),
      w.meta(),
    )
    expect(ok.status).toBe('POSTED')
    expect(await scalar(w, `SELECT count(*) FROM partner_ledger WHERE doc_id = $1`, [ok.docId])).toBe('0')
    await assertInvariants(w.t.pool)
  })

  it('gửi trùng cùng clientUuid → 1 chứng từ (kể cả gửi song song); nội dung khác → IDEMPOTENCY_KEY_REUSED', async () => {
    const p = w.products[3]!
    const meta = w.meta()
    const doc = inDoc(p, '2', '20000')
    const [a, b] = await Promise.all([w.engine.post(testIn, doc, meta), w.engine.post(testIn, doc, meta)])
    const c = await w.engine.post(testIn, doc, meta)
    expect(b).toEqual(a)
    expect(c).toEqual(a)
    expect(
      await scalar(w, `SELECT count(*) FROM posted_documents WHERE client_uuid = $1`, [meta.clientUuid]),
    ).toBe('1')
    await expectDomain(w.engine.post(testIn, inDoc(p, '3', '20000'), meta), 'IDEMPOTENCY_KEY_REUSED')
  })
})

describe('hủy & sửa (QĐ-11 = B)', () => {
  const yesterday = () => new Date(Date.now() - 26 * 3600_000)

  it('hủy: dòng đảo mang ngày hủy; ngày gốc giữ nguyên; ngày hủy ghi âm; liên kết dòng gốc', async () => {
    const p = w.products[4]!
    await w.engine.post(
      testIn,
      inDoc(p, '10', '100000'),
      w.meta({ source: 'offline', txnTime: new Date(Date.now() - 50 * 3600_000) }),
    )
    const sale = await w.engine.post(
      testOut,
      outDoc(p, '4', '80000', { payments: [{ fundId: w.cash1, amount: '30000' }], points: '8' }),
      w.meta({ source: 'offline', txnTime: yesterday() }),
    )
    const day = (
      await w.t.pool.query(
        `SELECT (txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text d FROM posted_documents WHERE doc_id = $1`,
        [sale.docId],
      )
    ).rows[0].d
    const dailyBefore = (
      await w.t.pool.query(`SELECT * FROM daily_product_stats WHERE product_id = $1 AND business_date = $2`, [
        p,
        day,
      ])
    ).rows[0]
    const debtBefore = (await PartnerQuery.balance(w.t.pool, { type: 'CUSTOMER', partnerId: w.customer1 }))
      .debt

    const c = await w.engine.cancel('TEST_OUT', sale.docId, {
      clientUuid: randomUUID(),
      actorId: w.admin,
      reason: 'Khách đổi ý',
      cancelLinkedVouchers: true,
    })
    expect(c.status).toBe('CANCELLED')
    const rev = await w.t.pool.query(
      `SELECT r.txn_time, o.txn_time AS orig_time, r.qty_change::text FROM stock_movements r JOIN stock_movements o ON o.id = r.reverses_movement_id
       WHERE r.doc_id = $1`,
      [sale.docId],
    )
    expect(rev.rows).toHaveLength(1)
    expect(rev.rows[0].qty_change).toBe('4.0000')
    expect(rev.rows[0].txn_time.getTime()).toBeGreaterThan(rev.rows[0].orig_time.getTime())
    // Ngày gốc không đổi.
    const dailyAfter = (
      await w.t.pool.query(`SELECT * FROM daily_product_stats WHERE product_id = $1 AND business_date = $2`, [
        p,
        day,
      ])
    ).rows[0]
    expect(dailyAfter).toEqual(dailyBefore)
    // Ngày hủy ghi âm.
    const today = await w.t.pool.query(
      `SELECT qty_out::text, qty_sold::text, revenue_pre_tax::text FROM daily_product_stats
       WHERE product_id = $1 AND business_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
      [p],
    )
    expect(today.rows[0]).toEqual({ qty_out: '-4.0000', qty_sold: '-4.0000', revenue_pre_tax: '-80000.00' })
    // Công nợ, điểm, phiếu thu đảo.
    expect(
      (await PartnerQuery.balance(w.t.pool, { type: 'CUSTOMER', partnerId: w.customer1 })).debt.toString(),
    ).toBe(debtBefore.minus(50000).toString())
    expect(
      await scalar(
        w,
        `SELECT status FROM cash_vouchers WHERE source_doc_id = $1 AND reverses_voucher_id IS NULL`,
        [sale.docId],
      ),
    ).toBe('CANCELLED')
    expect(
      await scalar(
        w,
        `SELECT count(*) FROM cash_vouchers WHERE source_doc_id = $1 AND reverses_voucher_id IS NOT NULL`,
        [sale.docId],
      ),
    ).toBe('1')
    expect(await scalar(w, `SELECT status FROM test_docs WHERE id = $1`, [sale.docId])).toBe('CANCELLED')
    await expectDomain(
      w.engine.cancel('TEST_OUT', sale.docId, {
        clientUuid: randomUUID(),
        actorId: w.admin,
        reason: 'x',
        cancelLinkedVouchers: true,
      }),
      'DOC_STATUS_INVALID',
    )
    await assertInvariants(w.t.pool)
  })

  it('hủy chứng từ nhập khi hàng đã bán → STOCK_INSUFFICIENT', async () => {
    const p = w.products[5]!
    const pn = await w.engine.post(testIn, inDoc(p, '5', '50000'), w.meta())
    await w.engine.post(testOut, outDoc(p, '3', '45000'), w.meta())
    await expectDomain(
      w.engine.cancel('TEST_IN', pn.docId, {
        clientUuid: randomUUID(),
        actorId: w.admin,
        reason: 'sai',
        cancelLinkedVouchers: true,
      }),
      'STOCK_INSUFFICIENT',
    )
  })

  it('hủy giữ phiếu thu: tiền thành khoản có của khách; khách lẻ thì bị chặn', async () => {
    const p = w.products[6]!
    await w.engine.post(testIn, inDoc(p, '5', '50000'), w.meta())
    const s = await w.engine.post(
      testOut,
      outDoc(p, '1', '30000', { customerId: w.customer2, payments: [{ fundId: w.cash1, amount: '30000' }] }),
      w.meta(),
    )
    await w.engine.cancel('TEST_OUT', s.docId, {
      clientUuid: randomUUID(),
      actorId: w.admin,
      reason: 'giữ tiền',
      cancelLinkedVouchers: false,
    })
    const bal = await PartnerQuery.balance(w.t.pool, { type: 'CUSTOMER', partnerId: w.customer2 })
    expect(bal.debt.toString()).toBe('-30000')
    expect(bal.unallocatedCredit.toString()).toBe('30000')
    const walk = await w.engine.post(
      testOut,
      outDoc(p, '1', '30000', { customerId: null, payments: [{ fundId: w.cash1, amount: '30000' }] }),
      w.meta(),
    )
    await expectDomain(
      w.engine.cancel('TEST_OUT', walk.docId, {
        clientUuid: randomUUID(),
        actorId: w.admin,
        reason: 'x',
        cancelLinkedVouchers: false,
      }),
      'WALKIN_DEBT_NOT_ALLOWED',
    )
    await assertInvariants(w.t.pool)
  })

  it('sửa hóa đơn: bản mới mã .01 rồi .02, mang thời điểm sửa; bản cũ Đã hủy', async () => {
    const p = w.products[7]!
    await w.engine.post(testIn, inDoc(p, '10', '100000'), w.meta())
    const s = await w.engine.post(
      testOut,
      outDoc(p, '2', '40000'),
      w.meta({ source: 'offline', txnTime: yesterday() }),
    )
    const r1 = await w.engine.replace(testOut, s.docId, outDoc(p, '3', '60000'), w.meta())
    expect(r1.code).toBe(`${s.code}.01`)
    expect(new Date(r1.txnTime).getTime()).toBeGreaterThan(new Date(s.txnTime).getTime() + 3600_000)
    const r2 = await w.engine.replace(testOut, r1.docId, outDoc(p, '1', '20000'), w.meta())
    expect(r2.code).toBe(`${s.code}.02`)
    const st = await w.t.pool.query(
      `SELECT code, status, replaced_by_doc_id FROM posted_documents WHERE doc_type = 'TEST_OUT' AND code LIKE $1 ORDER BY code`,
      [`${s.code}%`],
    )
    expect(st.rows.map((x) => x.status)).toEqual(['CANCELLED', 'CANCELLED', 'POSTED'])
    expect(st.rows[0].replaced_by_doc_id).toBe(r1.docId)
    const [oh] = await StockQuery.onHand(w.t.pool, { productIds: [p], warehouseId: w.k1 })
    expect(oh!.onHand.toString()).toBe('9')
    await assertInvariants(w.t.pool)
  })

  it('sửa phiếu nhập: giữ mã, tăng phiên bản', async () => {
    const p = w.products[8]!
    const a = await w.engine.post(testIn, inDoc(p, '10', '100000'), w.meta())
    const b = await w.engine.replace(testIn, a.docId, inDoc(p, '12', '132000'), w.meta())
    expect(b).toMatchObject({ docId: a.docId, code: a.code, version: 2 })
    const [bc] = await StockQuery.branchCost(w.t.pool, { branchId: w.b1, productIds: [p] })
    expect(bc!.avgCost.toString()).toBe('11000')
    expect(await scalar(w, `SELECT max(doc_version) FROM stock_movements WHERE doc_id = $1`, [a.docId])).toBe(
      '2',
    )
    await assertInvariants(w.t.pool)
  })

  it('chứng từ trước ngày khóa sổ → PERIOD_LOCKED (ghi mới và hủy)', async () => {
    const p = w.products[9]!
    const old = await w.engine.post(
      testIn,
      inDoc(p, '1', '1000'),
      w.meta({ source: 'offline', txnTime: new Date(Date.now() - 5 * 86400_000) }),
    )
    await w.t.pool.query(
      `UPDATE branches SET lock_date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 3 WHERE id = $1`,
      [w.b1],
    )
    try {
      await expectDomain(
        w.engine.post(
          testIn,
          inDoc(p, '1', '1000'),
          w.meta({ source: 'offline', txnTime: new Date(Date.now() - 4 * 86400_000) }),
        ),
        'PERIOD_LOCKED',
      )
      await expectDomain(
        w.engine.cancel('TEST_IN', old.docId, {
          clientUuid: randomUUID(),
          actorId: w.admin,
          reason: 'x',
          cancelLinkedVouchers: true,
        }),
        'PERIOD_LOCKED',
      )
    } finally {
      await w.t.pool.query(`UPDATE branches SET lock_date = NULL WHERE id = $1`, [w.b1])
    }
  })
})

describe('công nợ: phân bổ cũ trước, khoản có chưa phân bổ', () => {
  it('thu 120 cho 2 hóa đơn 100 + 50 → còn nợ 30 ở HĐ sau; hủy HĐ đầu → tiền dồn sang HĐ sau, dư 70', async () => {
    const t = await w.t.pool.query(
      `INSERT INTO customers(id, code, branch_id, name) VALUES ($1, $2, $3, 'Khách test nợ') RETURNING id`,
      [randomUUID(), 'KHT' + randomUUID().slice(0, 6), w.b1],
    )
    const cust = t.rows[0].id as string
    const p = w.products[10]!
    await w.engine.post(testIn, inDoc(p, '10', '100000'), w.meta())
    const h1 = await w.engine.post(testOut, outDoc(p, '1', '100', { customerId: cust }), w.meta())
    const h2 = await w.engine.post(testOut, outDoc(p, '1', '50', { customerId: cust }), w.meta())
    await w.engine.post(
      testPay,
      { branchId: w.b1, customerId: cust, fundId: w.cash1, amount: '120' },
      w.meta(),
    )
    let open = await PartnerQuery.openDocuments(w.t.pool, { type: 'CUSTOMER', partnerId: cust })
    expect(open.map((o) => [o.docId, o.side, o.remaining.toString()])).toEqual([[h2.docId, 'DEBIT', '30']])
    await w.engine.cancel('TEST_OUT', h1.docId, {
      clientUuid: randomUUID(),
      actorId: w.admin,
      reason: 'x',
      cancelLinkedVouchers: true,
    })
    open = await PartnerQuery.openDocuments(w.t.pool, { type: 'CUSTOMER', partnerId: cust })
    expect(open.map((o) => [o.side, o.remaining.toString()])).toEqual([['CREDIT', '70']])
    const bal = await PartnerQuery.balance(w.t.pool, { type: 'CUSTOMER', partnerId: cust })
    expect([bal.debt.toString(), bal.unallocatedCredit.toString()]).toEqual(['-70', '70'])
    // Hóa đơn mới tự dùng khoản có chưa phân bổ.
    await w.engine.post(testOut, outDoc(p, '1', '90', { customerId: cust }), w.meta())
    expect(
      (await PartnerQuery.balance(w.t.pool, { type: 'CUSTOMER', partnerId: cust })).debt.toString(),
    ).toBe('20')
    await assertInvariants(w.t.pool)
  })
})

describe('quỹ & outbox', () => {
  it('bật chặn chi vượt tồn quỹ → CASH_OVERDRAFT', async () => {
    await expectDomain(
      w.engine.post(
        testIn,
        {
          branchId: w.b2,
          warehouseId: w.k21,
          lines: [{ lineId: line(), productId: w.products[0]!, qty: '1', value: '999999' }],
          paid: { fundId: w.cash2, amount: '999999' },
          cashLimit: true,
        },
        w.meta({ branchId: w.b2 }),
      ),
      'CASH_OVERDRAFT',
    )
  })

  it('outbox chỉ gửi sau commit; lỗi gửi → thử lại', async () => {
    await w.t.pool.query(`UPDATE outbox_events SET sent_at = now() WHERE sent_at IS NULL`)
    const got: OutboxMessage[] = []
    let fail = 1
    const d = new OutboxDispatcher({
      pool: w.t.pool,
      backoffBaseSeconds: 0,
      sink: {
        async send(m) {
          if (fail-- > 0) throw new Error('mạng lỗi')
          got.push(m)
        },
      },
    })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let saved!: () => void
    const savedP = new Promise<void>((r) => (saved = r))
    const p = w.products[11]!
    await w.engine.post(testIn, inDoc(p, '5', '5000'), w.meta())
    await w.t.pool.query(`UPDATE outbox_events SET sent_at = now() WHERE sent_at IS NULL`)
    const posting = w.engine.post(
      testOut,
      outDoc(p, '1', '1000', {
        pauseAfterSave: async () => {
          saved()
          await gate
        },
      }),
      w.meta(),
    )
    await savedP
    expect(await d.runOnce()).toEqual({ sent: 0, failed: 0 }) // giao dịch chưa commit → chưa thấy
    release()
    const r = await posting
    expect((await d.runOnce()).failed).toBe(1)
    expect((await d.runOnce()).sent).toBe(1)
    expect(got.map((m) => m.payload)).toEqual([expect.objectContaining({ docId: r.docId })])
    expect(await scalar(w, `SELECT attempts FROM outbox_events WHERE id = $1`, [got[0]!.id])).toBe('2')
  })

  it('thẻ kho phân trang theo (giờ, số thứ tự)', async () => {
    const p = w.products[12]!
    for (let i = 0; i < 5; i++) await w.engine.post(testIn, inDoc(p, '1', '1000'), w.meta())
    const from = new Date(Date.now() - 86400_000)
    const to = new Date(Date.now() + 86400_000)
    const a = await StockQuery.stockCard(w.t.pool, { productId: p, from, to, limit: 3 })
    const b = await StockQuery.stockCard(w.t.pool, {
      productId: p,
      from,
      to,
      limit: 3,
      cursor: a.nextCursor!,
    })
    expect(a.items).toHaveLength(3)
    expect(b.items).toHaveLength(2)
    expect(b.nextCursor).toBeNull()
    expect(b.items.at(-1)!.onHandAfter.toString()).toBe('5')
  })
})

describe('bộ kiểm bất biến', () => {
  it('phát hiện sai lệch (không tự sửa)', async () => {
    const p = w.products[13]!
    await w.engine.post(testIn, inDoc(p, '3', '3000'), w.meta())
    await w.t.pool.query(`UPDATE stock_balances SET on_hand = on_hand + 1 WHERE product_id = $1`, [p])
    await expect(assertInvariants(w.t.pool)).rejects.toThrow(/\[1\]/)
    await w.t.pool.query(`UPDATE stock_balances SET on_hand = on_hand - 1 WHERE product_id = $1`, [p])
    await w.t.pool.query(`UPDATE stock_movements SET unit_cost = unit_cost + 1 WHERE product_id = $1`, [p])
    await expect(assertInvariants(w.t.pool)).rejects.toThrow(/\[9\]/)
    await w.t.pool.query(`UPDATE stock_movements SET unit_cost = unit_cost - 1 WHERE product_id = $1`, [p])
    await assertInvariants(w.t.pool)
  })
})
