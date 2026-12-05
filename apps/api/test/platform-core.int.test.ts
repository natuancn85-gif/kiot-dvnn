/* eslint-disable @typescript-eslint/no-explicit-any -- test đọc JSON trả về */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DomainError } from '@kiot/contracts'
import { money, toD } from '@kiot/domain-core'
import {
  type DocumentHandler,
  type PostingEngine,
  type SavedDocRef,
  StockQuery,
  buildStockLines,
  emptyPlan,
} from '@kiot/posting-engine'
import { assertInvariants, testRedisUrl } from '@kiot/test-kit'
import {
  BranchHooks,
  NotificationService,
  OutboxRuntime,
  PlatformCancelPolicy,
  PlatformCodes,
  POSTING_ENGINE,
} from '../src/modules/platform'
import { bootApp, type TestApp } from './helpers'

let T: TestApp
let admin: string
let engine: PostingEngine
let productId: string
const hookCalls: string[] = []

/** Handler tối giản cho test: nhập kho có giá (giống phiếu nhập), mã có sẵn. */
interface InDoc {
  warehouseId: string
  productId: string
  qty: string
  value: string
  code: string
}
const IN_HANDLER: DocumentHandler<InDoc> = {
  docType: 'TEST_IN',
  validateStatic() {},
  lockKeys: (d) => ({ stock: [{ branchId: '', warehouseId: d.warehouseId, productId: d.productId }] }),
  buildLedgerPlan(d, snap) {
    const p = emptyPlan()
    p.stock = buildStockLines(snap, [
      {
        warehouseId: d.warehouseId,
        productId: d.productId,
        qty: d.qty,
        kind: 'IN_PRICED',
        value: d.value,
        docLineId: null,
      },
    ])
    return p
  },
  checkConstraints: () => [],
  async saveDocument() {},
  presetCode: (d) => d.code,
}

beforeAll(async () => {
  T = await bootApp()
  admin = await T.token('admin')
  T.app.get(BranchHooks).onCreated('test', async (_tx, b) => {
    hookCalls.push(b.code)
  })
  engine = T.app.get<PostingEngine>(POSTING_ENGINE)
  productId = (await T.t.pool.query(`SELECT id FROM products ORDER BY code LIMIT 1`)).rows[0].id
}, 180_000)
afterAll(async () => T?.close())

const whOf = async (branchId: string) =>
  (await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND is_default`, [branchId])).rows[0]
    .id as string

/** IN_HANDLER cần branchId đúng trong lockKeys. */
const inDoc = async (
  warehouseId: string,
  q = '10',
  v = '100000',
  code = 'TIN' + Math.random().toString(36).slice(2, 8),
) => {
  const b = (await T.t.pool.query(`SELECT branch_id FROM warehouses WHERE id = $1`, [warehouseId])).rows[0]
    .branch_id
  const h = {
    ...IN_HANDLER,
    lockKeys: (d: InDoc) => ({
      stock: [{ branchId: b, warehouseId: d.warehouseId, productId: d.productId }],
    }),
  }
  return { h, b, doc: { warehouseId, productId, qty: q, value: v, code } }
}

describe('Chi nhánh & kho (01 A2)', () => {
  it('tạo chi nhánh → có kho mặc định, chạy việc đăng ký, nhập kho được ngay (nghiệm thu 1)', async () => {
    const r = await T.api('POST', '/api/v1/platform/branches', {
      token: admin,
      branch: T.ids.b1,
      body: { code: 'cn3', name: 'Chi nhánh 3', phone: '0900000003', address: '3 Hùng Vương' },
    })
    expect(r.status).toBe(201)
    expect(r.body.code).toBe('CN3')
    expect(hookCalls).toContain('CN3')
    const w = await T.api('GET', '/api/v1/platform/warehouses', { token: admin, branch: r.body.id })
    expect(w.body.items).toHaveLength(1)
    expect(w.body.items[0]).toMatchObject({
      isDefault: true,
      allowsDirectSale: true,
      status: 'ACTIVE',
      id: r.body.defaultWarehouseId,
    })
    const me = await T.api('GET', '/api/v1/auth/me', { token: admin })
    expect(me.body.branches.map((b: any) => b.code)).toContain('CN3')
    const { h, b, doc } = await inDoc(r.body.defaultWarehouseId)
    const res = await engine.post(h, doc, {
      clientUuid: crypto.randomUUID(),
      actorId: T.ids.admin,
      branchId: b,
      source: 'web',
    })
    expect(res.status).toBe('POSTED')
    const oh = await StockQuery.onHand(T.t.pool, {
      warehouseId: r.body.defaultWarehouseId,
      productIds: [productId],
    })
    expect(oh[0]!.onHand.toString()).toBe('10')
    const dup = await T.api('POST', '/api/v1/platform/branches', {
      token: admin,
      branch: T.ids.b1,
      body: { code: 'CN3', name: 'Trùng' },
    })
    expect(dup.body.code).toBe('DUPLICATE_VALUE')
    await assertInvariants(T.t.pool)
  })

  it('không xóa được kho còn tồn ≠ 0 (nghiệm thu 3); kho trống xóa = ẩn; kho mặc định không xóa', async () => {
    const k2 = (
      await T.t.pool.query(`SELECT id FROM warehouses WHERE branch_id = $1 AND NOT is_default`, [T.ids.b1])
    ).rows[0].id
    const { h, b, doc } = await inDoc(k2, '1', '5000')
    await engine.post(h, doc, {
      clientUuid: crypto.randomUUID(),
      actorId: T.ids.admin,
      branchId: b,
      source: 'web',
    })
    const r = await T.api('DELETE', `/api/v1/platform/warehouses/${k2}`, { token: admin, branch: T.ids.b1 })
    expect(r.status).toBe(422)
    expect(r.body.code).toBe('WAREHOUSE_HAS_STOCK')
    const d = await T.api('DELETE', `/api/v1/platform/warehouses/${await whOf(T.ids.b1)}`, {
      token: admin,
      branch: T.ids.b1,
    })
    expect(d.body.code).toBe('VALIDATION_FAILED')
    const nw = await T.api('POST', '/api/v1/platform/warehouses', {
      token: admin,
      branch: T.ids.b1,
      body: { code: 'k9', name: 'Kho tạm' },
    })
    expect(nw.status).toBe(201)
    expect(
      (await T.api('DELETE', `/api/v1/platform/warehouses/${nw.body.id}`, { token: admin, branch: T.ids.b1 }))
        .status,
    ).toBe(204)
    expect(
      (await T.api('GET', `/api/v1/platform/warehouses/${nw.body.id}`, { token: admin, branch: T.ids.b1 }))
        .body.status,
    ).toBe('INACTIVE')
  })

  it('chi nhánh ngừng hoạt động: vẫn xem, không ghi', async () => {
    const r = await T.api('POST', '/api/v1/platform/branches', {
      token: admin,
      branch: T.ids.b1,
      body: { code: 'CN4', name: 'CN4' },
    })
    await T.api('POST', `/api/v1/platform/branches/${r.body.id}/deactivate`, {
      token: admin,
      branch: T.ids.b1,
    })
    expect(
      (await T.api('GET', '/api/v1/platform/warehouses', { token: admin, branch: r.body.id })).status,
    ).toBe(200)
    const w = await T.api('POST', '/api/v1/platform/warehouses', {
      token: admin,
      branch: r.body.id,
      body: { code: 'K2', name: 'x' },
    })
    expect(w.body.code).toBe('BRANCH_INACTIVE')
  })

  it('ngày khóa sổ: chỉ Chủ cửa hàng; có nhật ký; chứng từ trong kỳ khóa → PERIOD_LOCKED', async () => {
    const m = await T.token('quanly')
    const no = await T.api('PUT', `/api/v1/platform/branches/${T.ids.b2}/lock-date`, {
      token: m,
      branch: T.ids.b1,
      body: { lockDate: '2099-01-01' },
    })
    expect(no.status).toBe(403)
    const ok = await T.api('PUT', `/api/v1/platform/branches/${T.ids.b2}/lock-date`, {
      token: admin,
      branch: T.ids.b1,
      body: { lockDate: '2099-01-01' },
    })
    expect(ok.body.lockDate).toBe('2099-01-01')
    const { h, b, doc } = await inDoc(await whOf(T.ids.b2))
    await expect(
      engine.post(h, doc, {
        clientUuid: crypto.randomUUID(),
        actorId: T.ids.admin,
        branchId: b,
        source: 'web',
      }),
    ).rejects.toMatchObject({
      code: 'PERIOD_LOCKED',
    })
    await T.api('PUT', `/api/v1/platform/branches/${T.ids.b2}/lock-date`, {
      token: admin,
      branch: T.ids.b1,
      body: { lockDate: null },
    })
    const log = await T.t.pool.query(
      `SELECT before, after FROM audit_logs WHERE action = 'LOCK' AND entity_id = $1 ORDER BY id`,
      [T.ids.b2],
    )
    expect(log.rows.map((x) => x.after.lockDate)).toEqual(['2099-01-01', null])
  })
})

describe('Máy bán (QĐ-08)', () => {
  it('đăng ký → mã M001…; đăng nhập kèm máy; thu hồi → phiên máy bị chặn', async () => {
    const r = await T.api('POST', '/api/v1/platform/devices', {
      token: admin,
      branch: T.ids.b1,
      body: { name: 'Quầy 1' },
    })
    expect(r.status).toBe(201)
    expect(r.body.code).toMatch(/^M\d{3,5}$/)
    const l = await T.login('thungan', undefined, { deviceCode: r.body.code })
    expect(l.status).toBe(200)
    expect(l.body.device.code).toBe(r.body.code)
    const l2 = await T.login('thungan', undefined, { deviceCode: 'M999' })
    expect(l2.status).toBe(401)
    // Máy của CN2: thu ngân CN1 không dùng được.
    const d2 = await T.api('POST', '/api/v1/platform/devices', {
      token: admin,
      branch: T.ids.b2,
      body: { name: 'Quầy CN2' },
    })
    expect((await T.login('thungan', undefined, { deviceCode: d2.body.code })).body.code).toBe(
      'BRANCH_SCOPE_DENIED',
    )
    await T.api('POST', `/api/v1/platform/devices/${r.body.id}/revoke`, { token: admin, branch: T.ids.b1 })
    expect((await T.api('GET', '/api/v1/auth/me', { token: l.body.accessToken })).status).toBe(401)
  })
})

describe('Thiết lập (01 A3)', () => {
  it('đọc có mặc định; sửa → có nhật ký trước/sau; sai kiểu / sai phạm vi → VALIDATION_FAILED', async () => {
    const g = await T.api('GET', '/api/v1/platform/settings', { token: await T.token('thungan') })
    expect(g.body.items.find((x: any) => x.key === 'vat_enabled').value).toBe(false)
    const b = await T.api('GET', `/api/v1/platform/settings?scope=BRANCH&branchId=${T.ids.b1}`, {
      token: admin,
    })
    expect(b.body.items.find((x: any) => x.key === 'cash_rounding').value).toBe('NONE')
    const u = await T.api('PUT', '/api/v1/platform/settings', {
      token: admin,
      branch: T.ids.b1,
      body: [
        { scope: 'SYSTEM', key: 'return_days', value: 10 },
        { scope: 'BRANCH', branchId: T.ids.b1, key: 'cash_rounding', value: 'THOUSAND' },
      ],
    })
    expect(u.status).toBe(200)
    const log = await T.t.pool.query(
      `SELECT entity_code, before, after FROM audit_logs WHERE entity_type = 'setting' ORDER BY id`,
    )
    expect(log.rows).toEqual([
      { entity_code: 'return_days', before: { return_days: 7 }, after: { return_days: 10 } },
      {
        entity_code: 'cash_rounding',
        before: { cash_rounding: 'NONE' },
        after: { cash_rounding: 'THOUSAND' },
      },
    ])
    const svc = T.app.get((await import('../src/modules/platform')).SettingsService)
    expect(await svc.get('cash_rounding', T.ids.b1)).toBe('THOUSAND')
    expect(await svc.get('cash_rounding', T.ids.b2)).toBe('NONE')
    expect(await svc.get('transfer_overdue_days')).toBe(3)
    for (const bad of [
      [{ scope: 'SYSTEM', key: 'return_days', value: '10' }],
      [{ scope: 'SYSTEM', key: 'cash_rounding', value: 'NONE' }],
      [{ scope: 'SYSTEM', key: 'khong_co', value: 1 }],
      [{ scope: 'SYSTEM', key: 'code_rule', value: 'ABC' }],
    ]) {
      const r = await T.api('PUT', '/api/v1/platform/settings', { token: admin, branch: T.ids.b1, body: bad })
      expect(r.body.code, JSON.stringify(bad)).toBe('VALIDATION_FAILED')
    }
    expect((await T.t.pool.query(`SELECT 1 FROM audit_logs WHERE entity_type = 'setting'`)).rowCount).toBe(2)
  })
})

describe('Mã chứng từ (12 §3.2)', () => {
  it('100 lần sinh mã đồng thời không trùng', async () => {
    const codes = T.app.get(PlatformCodes)
    const out = await Promise.all(
      Array.from({ length: 100 }, async () => {
        const c = await T.t.pool.connect()
        try {
          await c.query('BEGIN')
          const v = await codes.next(c, 'HD')
          await c.query('COMMIT')
          return v
        } finally {
          c.release()
        }
      }),
    )
    expect(new Set(out).size).toBe(100)
    expect(out.every((c) => /^HD\d{6}$/.test(c))).toBe(true)
  })

  it('3 quy tắc mã theo thiết lập code_rule; danh mục luôn tuần tự', async () => {
    const codes = T.app.get(PlatformCodes)
    const gen = async (t: string) => {
      const c = await T.t.pool.connect()
      try {
        return await codes.next(c, t)
      } finally {
        c.release()
      }
    }
    await T.t.pool.query(`UPDATE settings SET value = '"TIME"' WHERE key = 'code_rule'`)
    expect(await gen('PN')).toMatch(/^PN\d{6}\d{6}$/)
    await T.t.pool.query(`UPDATE settings SET value = '"RANDOM"' WHERE key = 'code_rule'`)
    const rs = await Promise.all(Array.from({ length: 50 }, () => gen('PC')))
    expect(new Set(rs).size).toBe(50)
    expect(rs.every((c) => /^PC[2-9A-HJ-NP-Z]{7,}$/.test(c))).toBe(true)
    expect(await gen('SP')).toMatch(/^SP\d{6}$/)
    await T.t.pool.query(`UPDATE settings SET value = '"SEQUENTIAL"' WHERE key = 'code_rule'`)
  })
})

describe('Quyền hủy theo tuổi chứng từ (QĐ-11, 01 A1 nghiệm thu 6)', () => {
  const day = 86_400_000
  const ref = (createdBy: string, ageDays: number, branchId = T.ids.b1): SavedDocRef => ({
    docType: 'HD',
    docId: crypto.randomUUID(),
    code: 'HD000001',
    version: 1,
    branchId,
    txnTime: new Date(Date.now() - ageDays * day),
    status: 'POSTED',
    source: 'pos',
    createdBy,
  })
  const check = async (actor: string, doc: SavedDocRef) => {
    const p = T.app.get(PlatformCancelPolicy)
    const c = await T.t.pool.connect()
    try {
      await p.check(c, actor, doc, new Date())
      return 'OK'
    } catch (e) {
      return (e as DomainError).code
    } finally {
      c.release()
    }
  }

  it('thu ngân: chứng từ của mình hôm nay → được; hôm qua → CANCEL_NOT_ALLOWED_AGE; của người khác → PERMISSION_DENIED', async () => {
    expect(await check(T.ids.cashier, ref(T.ids.cashier, 0))).toBe('OK')
    expect(await check(T.ids.cashier, ref(T.ids.cashier, 1))).toBe('CANCEL_NOT_ALLOWED_AGE')
    expect(await check(T.ids.cashier, ref(T.ids.manager, 0))).toBe('PERMISSION_DENIED')
    expect(await check(T.ids.cashier, ref(T.ids.cashier, 0, T.ids.b2))).toBe('BRANCH_SCOPE_DENIED')
  })

  it('quản lý: 7 ngày → được; 8 ngày → chặn. Quản trị / chủ cửa hàng: 30 ngày → được', async () => {
    expect(await check(T.ids.manager, ref(T.ids.cashier, 7))).toBe('OK')
    expect(await check(T.ids.manager, ref(T.ids.cashier, 8))).toBe('CANCEL_NOT_ALLOWED_AGE')
    expect(await check(T.ids.admin, ref(T.ids.cashier, 30))).toBe('OK')
    const qt = await T.api('POST', '/api/v1/platform/users', {
      token: admin,
      branch: T.ids.b1,
      body: {
        username: 'quantri2',
        password: 'mat-khau-8',
        displayName: 'QT',
        branchRoles: [{ branchId: T.ids.b1, roleId: T.ids.roles['Quản trị'] }],
      },
    })
    expect(await check(qt.body.id, ref(T.ids.cashier, 30))).toBe('OK')
  })

  it('qua bộ ghi sổ: quản lý hủy chứng từ 8 ngày trước → CANCEL_NOT_ALLOWED_AGE; chủ cửa hàng → được', async () => {
    const { h, b, doc } = await inDoc(await whOf(T.ids.b1), '3', '30000')
    const res = await engine.post(h, doc, {
      clientUuid: crypto.randomUUID(),
      actorId: T.ids.manager,
      branchId: b,
      source: 'web',
    })
    await T.t.pool.query(
      `UPDATE posted_documents SET txn_time = txn_time - interval '8 days' WHERE doc_id = $1`,
      [res.docId],
    )
    await expect(
      engine.cancel('TEST_IN', res.docId, {
        clientUuid: crypto.randomUUID(),
        actorId: T.ids.manager,
        reason: 'thử',
        cancelLinkedVouchers: true,
      }),
    ).rejects.toMatchObject({ code: 'CANCEL_NOT_ALLOWED_AGE' })
    const ok = await engine.cancel('TEST_IN', res.docId, {
      clientUuid: crypto.randomUUID(),
      actorId: T.ids.admin,
      reason: 'thử',
      cancelLinkedVouchers: true,
    })
    expect(ok.status).toBe('CANCELLED')
    expect(toD(money('0')).isZero()).toBe(true)
  })
})

describe('Thông báo + outbox', () => {
  it('nhận sự kiện 2 lần cùng eventId → 1 thông báo; gửi theo quyền; đọc / chưa đọc', async () => {
    const n = T.app.get(NotificationService)
    const e = {
      eventId: '901',
      type: 'notification.requested',
      dedupeKey: null,
      payload: { template: 'TEST', data: { x: 1 }, userIds: [T.ids.cashier] },
    }
    expect(await n.handleEvent(e)).toBe(1)
    expect(await n.handleEvent(e)).toBe(0)
    const sent = await n.send(T.t.pool, {
      template: 'NEG_STOCK',
      branchId: T.ids.b1,
      permission: 'inventory.negative_alert.resolve',
    })
    expect(sent).toBeGreaterThanOrEqual(2) // chủ cửa hàng + quản lý CN1
    const tok = await T.token('thungan')
    const l = await T.api('GET', '/api/v1/platform/notifications?unread=true', { token: tok })
    expect(l.body.items).toHaveLength(1)
    expect(l.body.items[0].data).toEqual({ x: 1 })
    expect(l.body.unreadCount).toBe(1)
    expect(
      (await T.api('POST', `/api/v1/platform/notifications/${l.body.items[0].id}/read`, { token: tok }))
        .status,
    ).toBe(204)
    expect(
      (await T.api('GET', '/api/v1/platform/notifications?unread=true', { token: tok })).body.unreadCount,
    ).toBe(0)
  })

  it('sự kiện ghi trong giao dịch → qua BullMQ → thành thông báo', async () => {
    const rt = T.app.get(OutboxRuntime)
    const q = `outbox-test-${Date.now()}`
    rt.start(await testRedisUrl(), q, 100)
    const h: DocumentHandler<{ code: string }> = {
      docType: 'TEST_NOTE',
      validateStatic() {},
      lockKeys: () => ({ stock: [] }),
      buildLedgerPlan() {
        const p = emptyPlan()
        p.outbox.push({
          type: 'notification.requested',
          payload: { template: 'HELLO', userIds: [T.ids.manager] },
        })
        return p
      },
      checkConstraints: () => [],
      async saveDocument() {},
      presetCode: (d) => d.code,
    }
    await engine.post(
      h,
      { code: 'NOTE1' },
      { clientUuid: crypto.randomUUID(), actorId: T.ids.admin, branchId: T.ids.b1, source: 'web' },
    )
    let found = 0
    for (let i = 0; i < 100 && !found; i++) {
      await new Promise((r) => setTimeout(r, 100))
      found =
        (
          await T.t.pool.query(`SELECT 1 FROM notifications WHERE template = 'HELLO' AND user_id = $1`, [
            T.ids.manager,
          ])
        ).rowCount ?? 0
    }
    expect(found).toBe(1)
    await rt.onApplicationShutdown()
  })

  it('TM2 — không có Redis: sự kiện gửi thẳng trong tiến trình → thành thông báo', async () => {
    const rt = T.app.get(OutboxRuntime)
    rt.startDirect(100)
    const h: DocumentHandler<{ code: string }> = {
      docType: 'TEST_NOTE2',
      validateStatic() {},
      lockKeys: () => ({ stock: [] }),
      buildLedgerPlan() {
        const p = emptyPlan()
        p.outbox.push({
          type: 'notification.requested',
          payload: { template: 'HELLO_DIRECT', userIds: [T.ids.manager] },
        })
        return p
      },
      checkConstraints: () => [],
      async saveDocument() {},
      presetCode: (d) => d.code,
    }
    await engine.post(
      h,
      { code: 'NOTE2' },
      { clientUuid: crypto.randomUUID(), actorId: T.ids.admin, branchId: T.ids.b1, source: 'web' },
    )
    let found = 0
    for (let i = 0; i < 100 && !found; i++) {
      await new Promise((r) => setTimeout(r, 100))
      found =
        (
          await T.t.pool.query(
            `SELECT 1 FROM notifications WHERE template = 'HELLO_DIRECT' AND user_id = $1`,
            [T.ids.manager],
          )
        ).rowCount ?? 0
    }
    expect(found).toBe(1)
    await rt.onApplicationShutdown()
  })
})
