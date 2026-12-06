/**
 * Đồng bộ danh mục xuống máy bán — gia tăng theo mốc xid8 (12 §6.5, S11).
 * - Đầu phiên chốt **mốc trên** = pg_snapshot_xmin(pg_current_snapshot()) một lần: mọi giao dịch dưới mốc chắc chắn đã kết thúc,
 *   nên giao dịch lấy txid trước nhưng commit sau không bị bỏ sót (nó nằm ≥ mốc trên → vào phiên sau).
 * - Tải theo con trỏ (txid, khóa chính) tăng dần trong [mốc cũ, mốc trên), ≤ 1.000 dòng / lần.
 * - Xóa cứng → sync_tombstones (trigger); xóa mềm là một lần cập nhật nên tự nằm trong luồng thay đổi.
 * - Chỉ khi tải hết mới gọi finish → lưu mốc mới = mốc trên. Đứt giữa chừng → lần sau tải lại từ mốc cũ (trùng thì ghi đè).
 * Dữ liệu NUMERIC giữ dạng chuỗi (đọc thẳng từ pg).
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { SYNC_TABLES } from '@kiot/db-schema'
import { DB_POOL, type DbPool } from '../../db.provider'
import { type AuthContext, newId, PermissionService } from '../platform'

export type SyncEntity = (typeof SYNC_TABLES)[number]

/**
 * Lọc theo chi nhánh của máy ($2 = branch_id). Bảng giá + dòng giá gửi đủ cả chuỗi (máy tự lọc theo phạm vi áp dụng):
 * lọc ở máy chủ sẽ bỏ sót dòng giá cũ khi bảng giá được mở thêm cho chi nhánh (dòng giá không đổi txid).
 */
const BRANCH_FILTER: Partial<Record<SyncEntity, string>> = {
  warehouses: `t.branch_id = $2::uuid`,
  user_branch_roles: `t.branch_id = $2`,
  user_permission_overrides: `t.branch_id = $2`,
  settings: `(t.branch_id IS NULL OR t.branch_id = $2)`,
  product_branch_status: `t.branch_id = $2`,
  customers: `t.branch_id = $2`,
  customer_stats: `t.branch_id = $2`,
  customer_group_members: `EXISTS (SELECT 1 FROM customers c WHERE c.id = t.customer_id AND c.branch_id = $2)`,
  cash_funds: `(t.branch_id IS NULL OR t.branch_id = $2)`,
  cash_fund_branches: `t.branch_id = $2`,
  stock_balances: `t.branch_id = $2`,
}

const SELL_PERMS = ['sales.invoice.create', 'sales.order.create', 'sales.return.create'] as const

export interface SyncSession {
  sessionId: string
  deviceId: string
  branchId: string
  lowerTxid: string
  upperTxid: string
  entities: readonly SyncEntity[]
  /** S19: mã máy (đặt mã HDO-<mã máy>-<số>) + số thứ tự hóa đơn offline lớn nhất máy chủ đã nhận
   *  (máy bị xóa dữ liệu trình duyệt vẫn đánh số tiếp, không trùng). */
  deviceCode: string
  lastDeviceSeq: number
}
export interface ChangesPage {
  entity: SyncEntity
  /** Cột khóa chính — máy bán dùng để ghi đè / xóa. */
  keyColumns: string[]
  items: Record<string, unknown>[]
  /** Dòng đã xóa cứng (chỉ có ở trang đầu): khóa của dòng cũ. Áp trước items. */
  tombstones: { key: Record<string, unknown>; txid: string }[]
  nextCursor: string | null
}

@Injectable()
export class CatalogSyncService {
  private keys = new Map<string, string[]>()

  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly perms: PermissionService,
  ) {}

  private async keyColumns(entity: SyncEntity): Promise<string[]> {
    const hit = this.keys.get(entity)
    if (hit) return hit
    const r = await this.pool.query<{ attname: string }>(
      `SELECT a.attname FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary
       ORDER BY array_position(i.indkey::int2[], a.attnum)`,
      [entity],
    )
    const cols = r.rows.map((x) => x.attname)
    this.keys.set(entity, cols)
    return cols
  }

  private async device(a: AuthContext, deviceId?: string | null) {
    const id = a.deviceId ?? deviceId
    if (!id) throw new DomainError('VALIDATION_FAILED', 'Chỉ máy bán đã đăng ký mới đồng bộ danh mục')
    if (a.deviceId && deviceId && deviceId !== a.deviceId)
      throw new DomainError('VALIDATION_FAILED', 'Mã máy không khớp phiên đăng nhập')
    const r = await this.pool.query<{
      id: string
      branch_id: string
      status: string
      code: string
      last_device_seq: string
    }>(
      `SELECT id, branch_id, status, code, last_device_seq::text AS last_device_seq FROM devices WHERE id = $1`,
      [id],
    )
    const d = r.rows[0]
    if (!d || d.status !== 'ACTIVE')
      throw new DomainError('UNAUTHENTICATED', 'Máy bán không hợp lệ hoặc đã bị thu hồi')
    if (!a.isOwner && a.branchId && a.branchId !== d.branch_id)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Máy bán thuộc chi nhánh khác')
    // Rà bảo mật 04/12/2026: gọi không kèm X-Branch-Id vẫn phải thuộc chi nhánh của máy (không đọc danh mục / khách chi nhánh khác).
    if (!a.isOwner && !(await this.perms.branchAccess(this.pool, a.userId, d.branch_id, false)).member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Máy bán thuộc chi nhánh bạn không làm việc')
    await this.assertSeller(a, d.branch_id)
    return d
  }

  /**
   * CR-059: đồng bộ danh mục (có khách hàng, SĐT, công nợ của chi nhánh) chỉ cho người được bán hàng ở chi nhánh đó — tài khoản
   * không có quyền bán (vd. chỉ xem tồn kho) không tải được danh sách khách qua đường này.
   */
  private async assertSeller(a: AuthContext, branchId: string): Promise<void> {
    if (a.isOwner) return
    const perms =
      branchId === a.branchId
        ? a.permissions
        : (await this.perms.branchAccess(this.pool, a.userId, branchId, false)).permissions
    if (!SELL_PERMS.some((k) => perms.has(k)))
      throw new DomainError(
        'PERMISSION_DENIED',
        'Cần quyền bán hàng (lập hóa đơn, đặt hàng hoặc trả hàng) để dùng máy bán',
      )
  }

  /** Mở phiên: chốt mốc trên 1 lần. fromTxid trống = tải toàn bộ (lần đầu). */
  async start(
    a: AuthContext,
    b: { deviceId?: string | null; fromTxid?: string | null },
  ): Promise<SyncSession> {
    const d = await this.device(a, b.deviceId)
    if (b.fromTxid && !/^\d{1,20}$/.test(b.fromTxid))
      throw new DomainError('VALIDATION_FAILED', 'Mốc đồng bộ không hợp lệ')
    const id = newId()
    const r = await this.pool.query<{ upper: string; lower: string }>(
      `INSERT INTO sync_sessions(id, device_id, branch_id, lower_txid, upper_txid)
       VALUES ($1, $2, $3, $4::xid8, pg_snapshot_xmin(pg_current_snapshot()))
       RETURNING upper_txid::text AS upper, lower_txid::text AS lower`,
      [id, d.id, d.branch_id, b.fromTxid || '0'],
    )
    const x = r.rows[0]!
    if (BigInt(x.lower) > BigInt(x.upper))
      throw new DomainError('VALIDATION_FAILED', 'Mốc đồng bộ của máy lớn hơn máy chủ')
    return {
      sessionId: id,
      deviceId: d.id,
      branchId: d.branch_id,
      lowerTxid: x.lower,
      upperTxid: x.upper,
      entities: SYNC_TABLES,
      deviceCode: d.code,
      lastDeviceSeq: Number.parseInt(d.last_device_seq, 10),
    }
  }

  private async session(a: AuthContext, id: string) {
    const r = await this.pool.query<{
      id: string
      device_id: string
      branch_id: string
      lower: string
      upper: string
      finished_at: Date | null
    }>(
      `SELECT id, device_id, branch_id, lower_txid::text AS lower, upper_txid::text AS upper, finished_at FROM sync_sessions WHERE id = $1`,
      [id],
    )
    const s = r.rows[0]
    if (!s) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiên đồng bộ')
    if (a.deviceId && s.device_id !== a.deviceId)
      throw new DomainError('PERMISSION_DENIED', 'Phiên đồng bộ của máy khác')
    if (!a.isOwner && !(await this.perms.branchAccess(this.pool, a.userId, s.branch_id, false)).member)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiên đồng bộ của chi nhánh bạn không làm việc')
    await this.assertSeller(a, s.branch_id)
    return s
  }

  async changes(
    a: AuthContext,
    sessionId: string,
    q: { entity: string; cursor?: string | null; limit?: number },
  ): Promise<ChangesPage> {
    const s = await this.session(a, sessionId)
    if (!(SYNC_TABLES as readonly string[]).includes(q.entity))
      throw new DomainError('VALIDATION_FAILED', `Không đồng bộ bảng ${q.entity}`)
    const entity = q.entity as SyncEntity
    const limit = Math.min(Math.max(q.limit ?? 1000, 1), 1000)
    const keys = await this.keyColumns(entity)
    // $2 luôn được nhắc tới (kiểu uuid) kể cả bảng không lọc chi nhánh.
    const filter = BRANCH_FILTER[entity] ?? '$2::uuid IS NOT NULL'
    // Con trỏ = [txid, ...khóa] (JSON base64url) — so sánh bộ (txid, khóa::text) để thứ tự ổn định.
    let cur: string[] | null = null
    if (q.cursor) {
      try {
        cur = JSON.parse(Buffer.from(q.cursor, 'base64url').toString('utf8')) as string[]
      } catch {
        throw new DomainError('VALIDATION_FAILED', 'Con trỏ không hợp lệ')
      }
      if (!Array.isArray(cur) || cur.length !== keys.length + 1)
        throw new DomainError('VALIDATION_FAILED', 'Con trỏ không hợp lệ')
    }
    const keyExpr = keys.map((k) => `t.${k}::text`)
    const params: unknown[] = [s.lower, s.branch_id, s.upper, limit + 1]
    let cursorSql = ''
    if (cur) {
      const ph = cur.map((v, i) => {
        params.push(v)
        return i === 0 ? `$${params.length}::xid8` : `$${params.length}`
      })
      cursorSql = `AND (t.txid, ${keyExpr.join(', ')}) > (${ph.join(', ')})`
    }
    const r = await this.pool.query(
      `SELECT t.*, t.txid::text AS txid FROM ${entity} t
       WHERE t.txid >= $1::xid8 AND t.txid < $3::xid8 AND ${filter} ${cursorSql}
       ORDER BY t.txid, ${keyExpr.join(', ')} LIMIT $4`,
      params,
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    const nextCursor =
      r.rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.txid, ...keys.map((k) => String(last[k]))])).toString('base64url')
        : null
    let tombstones: ChangesPage['tombstones'] = []
    if (!cur) {
      const t = await this.pool.query<{ entity_key: Record<string, unknown>; txid: string }>(
        `SELECT entity_key, txid::text AS txid FROM sync_tombstones
         WHERE entity = $1 AND txid >= $2::xid8 AND txid < $3::xid8 AND (branch_id IS NULL OR branch_id = $4)
         ORDER BY txid, id`,
        [entity, s.lower, s.upper, s.branch_id],
      )
      tombstones = t.rows.map((x) => ({
        key: Object.fromEntries(keys.map((k) => [k, x.entity_key[k]])),
        txid: x.txid,
      }))
    }
    return { entity, keyColumns: keys, items: rows, tombstones, nextCursor }
  }

  /** Tải hết → lưu mốc mới = mốc trên (cho từng bảng). */
  async finish(a: AuthContext, sessionId: string): Promise<{ upperTxid: string }> {
    const s = await this.session(a, sessionId)
    await this.pool.query(
      `WITH f AS (UPDATE sync_sessions SET finished_at = now() WHERE id = $1)
       INSERT INTO device_sync_cursors(device_id, entity, last_txid)
       SELECT $2, e, $3::xid8 FROM unnest($4::text[]) e
       ON CONFLICT (device_id, entity) DO UPDATE SET last_txid = EXCLUDED.last_txid, updated_at = now()`,
      [s.id, s.device_id, s.upper, [...SYNC_TABLES]],
    )
    await this.pool.query(`UPDATE devices SET last_seen_at = now() WHERE id = $1`, [s.device_id])
    return { upperTxid: s.upper }
  }
}
