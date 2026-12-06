/**
 * Kiểm kho KK (S14, 03 B4a): phiếu tạm (đếm nhiều lần, ghi đè / cộng thêm / khớp, lưu tồn lúc đếm), thêm theo nhóm hàng,
 * gộp phiếu (cộng dồn thực tế, lấy tồn lúc đếm sớm nhất), xem chứng từ xen ngang, hoàn thành (cân bằng kho qua bộ ghi sổ),
 * kiểm toàn bộ kho (hàng chưa đếm coi là 0), kiểm kho đầu kỳ (giá vốn nhập tay), hủy (QĐ-11 = B), sao chép.
 */
import { randomUUID } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Decimal, toD, unitCost } from '@kiot/domain-core'
import { type PostResult, type PostingEngine, StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { CatalogQuery, productMatchSql } from '../catalog'
import {
  AuditService,
  type AuthContext,
  NotificationService,
  POSTING_ENGINE,
  PlatformCodes,
  idList,
  textMatchSql,
  assertOwnBackDoc,
  ownDocSql,
} from '../platform'
import { detId, meta, need, prior, requireWarehouse, s } from './common'
import { type StocktakeDoc, type StocktakeDocLine, stocktakeHandler } from './stocktake.handler'

export interface CountInput {
  productId: string
  /** Số đếm theo đơn vị của hàng (thùng → đổi ra đơn vị cơ bản). null = xóa số đếm; bỏ trống = chỉ thêm dòng. */
  actualQty?: string | null
  /** OVERWRITE (mặc định): ghi đè, lấy lại tồn lúc đếm · ADD: cộng thêm (giữ tồn lúc đếm lần đầu) · MATCH: khớp số phần mềm. */
  mode?: 'OVERWRITE' | 'ADD' | 'MATCH'
  /** Chỉ phiếu đầu kỳ: giá vốn theo đơn vị của hàng. */
  openingUnitCost?: string | null
}
export interface StocktakeCreateInput {
  warehouseId: string
  isOpening?: boolean
  note?: string | null
  lines?: CountInput[]
}
export interface CompleteInput {
  countAll?: boolean
  blankLines?: 'ZERO' | 'DROP'
  /** Dòng vừa đếm lại lúc hoàn thành: tồn lúc đếm = tồn hiện tại. */
  recountLineIds?: string[]
}

type Row = Record<string, unknown> & {
  id: string
  code: string
  status: string
  branch_id: string
  warehouse_id: string
  is_opening: boolean
  draft_rev: number
}
type LineRow = {
  id: string
  line_no: number
  product_id: string
  snapshot_system_qty: string
  counted_at: Date | null
  counted_by: string | null
  actual_qty: string | null
  opening_unit_cost: string | null
  has_interleaved_docs: boolean
}

@Injectable()
export class StocktakesService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly codes: PlatformCodes,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
  ) {}

  onModuleInit(): void {
    this.engine.register(stocktakeHandler)
  }

  private async row(id: string, db: DbPool | DbClient = this.pool, lock = false): Promise<Row> {
    const r = await db.query(`SELECT * FROM stocktakes WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
    const x = r.rows[0] as Row | undefined
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu kiểm kho')
    return x
  }
  private own(a: AuthContext, x: { branch_id: string; created_by?: unknown }) {
    if (x.branch_id !== a.branchId) throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    assertOwnBackDoc(a, [x.created_by as string], 'phiếu kiểm kho') // CR-059
  }
  private draftOnly(x: Row) {
    if (x.status !== 'DRAFT')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã cân bằng kho hoặc đã hủy — không sửa được')
  }
  private async lines(db: DbPool | DbClient, id: string): Promise<LineRow[]> {
    const r = await db.query(
      `SELECT id, line_no, product_id, snapshot_system_qty::text, counted_at, counted_by, actual_qty::text,
         opening_unit_cost::text, has_interleaved_docs
       FROM stocktake_lines WHERE stocktake_id = $1 ORDER BY line_no`,
      [id],
    )
    return r.rows as LineRow[]
  }
  private async result(id: string): Promise<PostResult> {
    const x = await this.row(id)
    return {
      docId: id,
      code: x.code,
      status: x.status,
      version: 1,
      txnTime: (x.txn_time as Date).toISOString(),
      warnings: [],
    }
  }

  /** Đổi dòng nhập (đơn vị bất kỳ) về hàng đơn vị cơ bản. */
  private async resolve(db: DbPool | DbClient, a: AuthContext, items: CountInput[], isOpening: boolean) {
    if (!items.length) return []
    const products = await CatalogQuery.getProductsForDocument(
      db,
      items.map((i) => i.productId),
      a.branchId!,
    )
    // CR-058 (K1): giá vốn đầu kỳ gõ tay chỉ dành cho hàng CHƯA có tồn / giá vốn ở chi nhánh. Hàng đang bán mà nhập "đầu kỳ"
    // với giá tự gõ là đổi được giá vốn bình quân (tức đổi lợi nhuận báo cáo) → chỉ Chủ cửa hàng làm được.
    const priced = items.filter((i) => i.openingUnitCost !== undefined && i.openingUnitCost !== null)
    const used = new Set<string>()
    if (isOpening && priced.length && !a.isOwner)
      for (const c of await StockQuery.branchCost(db, {
        branchId: a.branchId!,
        productIds: [...new Set(priced.map((i) => products.get(i.productId)!.baseProductId))],
      }))
        if (!c.onHand.isZero() || !c.avgCost.isZero()) used.add(c.productId)
    return items.map((i, n) => {
      const p = products.get(i.productId)!
      if (p.deleted) throw new DomainError('VALIDATION_FAILED', `Dòng ${n + 1}: hàng ${p.code} đã bị xóa`)
      if (i.openingUnitCost !== undefined && i.openingUnitCost !== null && used.has(p.baseProductId))
        throw new DomainError(
          'PERMISSION_DENIED',
          `Dòng ${n + 1}: ${p.code} đã có tồn / giá vốn ở chi nhánh — giá vốn đầu kỳ chỉ nhập cho hàng chưa có giao dịch. Cần chỉnh giá vốn thì nhờ Chủ cửa hàng`,
        )
      if (p.type !== 'GOODS')
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${n + 1}: ${p.code} không phải hàng hóa (không quản lý tồn)`,
        )
      if (i.actualQty !== undefined && i.actualQty !== null && toD(i.actualQty).isNegative())
        throw new DomainError('VALIDATION_FAILED', `Dòng ${n + 1}: số thực tế không được âm`)
      if (i.openingUnitCost !== undefined && i.openingUnitCost !== null) {
        if (!isOpening)
          throw new DomainError('VALIDATION_FAILED', 'Chỉ phiếu kiểm kho đầu kỳ được nhập giá vốn')
        if (toD(i.openingUnitCost).isNegative())
          throw new DomainError('VALIDATION_FAILED', `Dòng ${n + 1}: giá vốn không được âm`)
      }
      const conv = toD(p.conversionValue)
      return {
        baseId: p.baseProductId,
        baseQty:
          i.actualQty === undefined || i.actualQty === null
            ? i.actualQty
            : toD(i.actualQty).times(conv).toDecimalPlaces(4).toString(),
        mode: i.mode ?? 'OVERWRITE',
        openingUnitCost:
          i.openingUnitCost === undefined || i.openingUnitCost === null
            ? i.openingUnitCost
            : unitCost(toD(i.openingUnitCost).div(conv)).toString(),
      }
    })
  }

  /** Ghi số đếm vào phiếu tạm (đã khóa đầu phiếu). */
  private async applyCounts(tx: DbClient, a: AuthContext, x: Row, items: CountInput[]) {
    const resolved = await this.resolve(tx, a, items, x.is_opening)
    if (!resolved.length) return
    const existing = new Map((await this.lines(tx, x.id)).map((l) => [l.product_id, l]))
    const cur = new Map(
      (
        await StockQuery.onHand(tx, {
          warehouseId: x.warehouse_id,
          productIds: [...new Set(resolved.map((r) => r.baseId))],
        })
      ).map((r) => [r.productId, r.onHand.toString()]),
    )
    let nextNo = Math.max(0, ...[...existing.values()].map((l) => l.line_no))
    // CR-058 (K2): sửa đè số đã đếm (của mình hay của người khác) → ghi lịch sử kèm số cũ.
    const changed: { productId: string; before: string | null; after: string | null; countedBy: unknown }[] =
      []
    for (const r of resolved) {
      const now = new Date()
      const current = cur.get(r.baseId) ?? '0'
      const line = existing.get(r.baseId)
      let actual = line?.actual_qty ?? null
      let snapshot = line?.snapshot_system_qty ?? '0'
      let countedAt = line?.counted_at ?? null
      let countedBy = line?.counted_by ?? null
      if (r.mode === 'MATCH') {
        actual = current
        snapshot = current
        countedAt = now
        countedBy = a.userId
      } else if (r.baseQty === null) {
        actual = null
        snapshot = '0'
        countedAt = null
        countedBy = null
      } else if (r.baseQty !== undefined) {
        if (r.mode === 'ADD' && actual !== null) actual = toD(actual).plus(r.baseQty).toString()
        else {
          actual = r.baseQty
          snapshot = current
          countedAt = now
          countedBy = a.userId
        }
      }
      const opening = r.openingUnitCost !== undefined ? r.openingUnitCost : (line?.opening_unit_cost ?? null)
      if (line && line.actual_qty !== null && (actual === null || !toD(actual).eq(line.actual_qty)))
        changed.push({
          productId: r.baseId,
          before: line.actual_qty,
          after: actual,
          countedBy: line.counted_by,
        })
      if (line)
        await tx.query(
          `UPDATE stocktake_lines SET actual_qty = $2, snapshot_system_qty = $3, counted_at = $4, counted_by = $5,
             opening_unit_cost = $6, diff_qty = COALESCE($2::numeric - $3::numeric, 0) WHERE id = $1`,
          [line.id, actual, snapshot, countedAt, countedBy, opening],
        )
      else {
        const id = randomUUID()
        await tx.query(
          `INSERT INTO stocktake_lines(id, stocktake_id, line_no, product_id, snapshot_system_qty, counted_at, counted_by,
             actual_qty, diff_qty, opening_unit_cost)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($8::numeric - $5::numeric, 0),$9)`,
          [id, x.id, ++nextNo, r.baseId, snapshot, countedAt, countedBy, actual, opening],
        )
        existing.set(r.baseId, {
          id,
          line_no: nextNo,
          product_id: r.baseId,
          snapshot_system_qty: snapshot,
          counted_at: countedAt,
          counted_by: countedBy,
          actual_qty: actual,
          opening_unit_cost: opening,
          has_interleaved_docs: false,
        })
      }
    }
    if (changed.length)
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: 'stocktake',
        entityId: x.id,
        entityCode: x.code,
        branchId: x.branch_id,
        before: {
          counts: changed
            .slice(0, 200)
            .map((c) => ({ productId: c.productId, qty: c.before, countedBy: c.countedBy })),
        },
        after: { counts: changed.slice(0, 200).map((c) => ({ productId: c.productId, qty: c.after })) },
      })
  }

  private async touch(tx: DbClient, id: string) {
    await tx.query(`UPDATE stocktakes SET draft_rev = draft_rev + 1, updated_at = now() WHERE id = $1`, [id])
  }

  // ───────────── Lệnh ─────────────

  /** Tạo phiếu: draft (phiếu tạm, có mã ngay) | complete (tạo và cân bằng kho luôn — tồn lúc đếm = tồn lúc ghi sổ). */
  async create(
    a: AuthContext,
    key: string,
    action: 'draft' | 'complete',
    b: StocktakeCreateInput,
  ): Promise<PostResult> {
    need(a, 'inventory.stocktake.create')
    if (b.isOpening) need(a, 'cost.view')
    await requireWarehouse(this.pool, a, b.warehouseId)
    if (action === 'complete') {
      need(a, 'inventory.stocktake.complete')
      const done = await prior(this.pool, key, 'KK')
      if (done) return done
      const lines = b.lines ?? []
      const resolved = await this.resolve(this.pool, a, lines, !!b.isOpening)
      const merged = new Map<string, StocktakeDocLine>()
      for (const [i, r] of resolved.entries()) {
        if (r.mode === 'MATCH' || r.baseQty === undefined || r.baseQty === null)
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: nhập số thực tế`)
        const old = merged.get(r.baseId)
        merged.set(r.baseId, {
          lineId: old?.lineId ?? detId(key, i),
          productId: r.baseId,
          snapshotQty: null,
          actualQty: old ? toD(old.actualQty).plus(r.baseQty).toString() : r.baseQty,
          countedAt: null,
          countedBy: a.userId,
          openingUnitCost: r.openingUnitCost ?? old?.openingUnitCost ?? null,
          isNew: true,
        })
      }
      const doc: StocktakeDoc = {
        id: key,
        branchId: a.branchId!,
        warehouseId: b.warehouseId,
        isOpening: !!b.isOpening,
        countAll: false,
        draftRev: null,
        lines: [...merged.values()],
        dropLineIds: [],
        mergedFrom: null,
        note: b.note ?? null,
        countedBy: a.userId,
        clientUuid: key,
        createdBy: a.userId,
        source: 'web',
      }
      return this.alert(a, doc.createdBy, await this.engine.post(stocktakeHandler, doc, meta(a, key)))
    }
    const old = await this.pool.query(`SELECT id FROM stocktakes WHERE client_uuid = $1`, [key])
    if (old.rows[0]) return this.result(old.rows[0].id as string)
    await withTx(this.pool, async (tx) => {
      const code = await this.codes.next(tx, 'KK')
      await tx.query(
        `INSERT INTO stocktakes(id, code, branch_id, status, txn_time, created_by, note, source, client_uuid, warehouse_id,
           is_opening, counted_by)
         VALUES ($1,$2,$3,'DRAFT',now(),$4,$5,'web',$1,$6,$7,$4)`,
        [key, code, a.branchId, a.userId, b.note ?? null, b.warehouseId, !!b.isOpening],
      )
      const x = await this.row(key, tx, true)
      await this.applyCounts(tx, a, x, b.lines ?? [])
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'CREATE',
        entityType: 'stocktake',
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
      })
    })
    return this.result(key)
  }

  /** Ghi số đếm (nhiều người cùng đếm: mỗi dòng cập nhật riêng, không ghi đè dòng của người khác). */
  async updateLines(a: AuthContext, id: string, items: CountInput[]) {
    need(a, 'inventory.stocktake.update')
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      this.draftOnly(x)
      if (items.some((i) => i.openingUnitCost !== undefined && i.openingUnitCost !== null))
        need(a, 'cost.view')
      await this.applyCounts(tx, a, x, items)
      await this.touch(tx, id)
    })
    return this.get(a, id)
  }

  async removeLine(a: AuthContext, id: string, productId: string) {
    need(a, 'inventory.stocktake.update')
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      this.draftOnly(x)
      await tx.query(`DELETE FROM stocktake_lines WHERE stocktake_id = $1 AND product_id = $2`, [
        id,
        productId,
      ])
      await this.touch(tx, id)
    })
    return this.get(a, id)
  }

  /** Thêm cả nhóm hàng (kể cả nhóm con) vào phiếu — dòng chưa đếm. */
  async addCategory(a: AuthContext, id: string, categoryId: string) {
    need(a, 'inventory.stocktake.update')
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      this.draftOnly(x)
      const r = await tx.query<{ id: string }>(
        `WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = $1 UNION ALL SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id)
         SELECT p.id FROM products p WHERE p.category_id IN (SELECT id FROM t) AND p.type = 'GOODS' AND p.master_unit_id IS NULL
           AND p.deleted_at IS NULL AND p.status = 'ACTIVE' ORDER BY p.code LIMIT 5000`,
        [categoryId],
      )
      const have = new Set((await this.lines(tx, id)).map((l) => l.product_id))
      await this.applyCounts(
        tx,
        a,
        x,
        r.rows.filter((p) => !have.has(p.id)).map((p) => ({ productId: p.id })),
      )
      await this.touch(tx, id)
    })
    return this.get(a, id)
  }

  /** Gộp phiếu tạm cùng kho: thực tế cộng dồn, tồn lúc đếm lấy lần đếm sớm nhất; phiếu cũ → Đã hủy (đã gộp). */
  async merge(a: AuthContext, key: string, ids: string[]): Promise<PostResult> {
    need(a, 'inventory.stocktake.merge')
    const uniq = [...new Set(ids)].sort()
    if (uniq.length < 2) throw new DomainError('VALIDATION_FAILED', 'Chọn ít nhất 2 phiếu tạm để gộp')
    const old = await this.pool.query(`SELECT id FROM stocktakes WHERE client_uuid = $1`, [key])
    if (old.rows[0]) return this.result(old.rows[0].id as string)
    await withTx(this.pool, async (tx) => {
      const heads: Row[] = []
      for (const i of uniq) heads.push(await this.row(i, tx, true))
      for (const h of heads) {
        this.own(a, h)
        if (h.status !== 'DRAFT')
          throw new DomainError('DOC_STATUS_INVALID', `Phiếu ${h.code} không còn là phiếu tạm`)
      }
      const first = heads[0]!
      if (heads.some((h) => h.warehouse_id !== first.warehouse_id))
        throw new DomainError('VALIDATION_FAILED', 'Không gộp phiếu của 2 kho khác nhau')
      if (heads.some((h) => h.is_opening !== first.is_opening))
        throw new DomainError('VALIDATION_FAILED', 'Không gộp phiếu đầu kỳ với phiếu thường')
      const all = (
        await tx.query(
          `SELECT id, product_id, snapshot_system_qty::text, counted_at, counted_by, actual_qty::text, opening_unit_cost::text,
             has_interleaved_docs, stocktake_id, line_no
           FROM stocktake_lines WHERE stocktake_id = ANY($1::uuid[])`,
          [uniq],
        )
      ).rows as (LineRow & { stocktake_id: string })[]
      const order = new Map(uniq.map((i, n) => [i, n]))
      all.sort((x, y) => order.get(x.stocktake_id)! - order.get(y.stocktake_id)! || x.line_no - y.line_no)
      const byProduct = new Map<string, (LineRow & { stocktake_id: string })[]>()
      for (const l of all) byProduct.set(l.product_id, [...(byProduct.get(l.product_id) ?? []), l])
      const merged = [...byProduct.entries()].map(([productId, ls]) => {
        const counted = ls
          .filter((l) => l.actual_qty !== null && l.counted_at !== null)
          .sort((x, y) => x.counted_at!.getTime() - y.counted_at!.getTime())
        const earliest = counted[0]
        const latest = counted[counted.length - 1]
        return {
          productId,
          actual: counted.length ? counted.reduce((t, l) => t.plus(l.actual_qty!), toD(0)).toString() : null,
          snapshot: earliest?.snapshot_system_qty ?? '0',
          countedAt: earliest?.counted_at ?? null,
          countedBy: earliest?.counted_by ?? null,
          latestAt: latest?.counted_at ?? null,
          opening: ls.find((l) => l.opening_unit_cost !== null)?.opening_unit_cost ?? null,
          flag:
            ls.some((l) => l.has_interleaved_docs) ||
            new Set(counted.map((l) => toD(l.snapshot_system_qty).toString())).size > 1,
        }
      })
      // Có chứng từ của hàng giữa lần đếm đầu và lần đếm cuối → tô nổi để đếm lại.
      const multi = merged.filter((m) => m.countedAt && m.latestAt && m.latestAt > m.countedAt)
      const moves = await StockQuery.movementsAfter(tx, {
        warehouseId: first.warehouse_id,
        items: multi.map((m) => ({ productId: m.productId, after: m.countedAt! })),
      })
      const latest = new Map(multi.map((m) => [m.productId, m.latestAt!]))
      for (const mv of moves)
        if (mv.txnTime <= latest.get(mv.productId)!)
          merged.find((m) => m.productId === mv.productId)!.flag = true
      const code = await this.codes.next(tx, 'KK')
      await tx.query(
        `INSERT INTO stocktakes(id, code, branch_id, status, txn_time, created_by, note, source, client_uuid, warehouse_id,
           is_opening, counted_by, merged_from)
         VALUES ($1,$2,$3,'DRAFT',now(),$4,$5,'web',$1,$6,$7,$4,$8)`,
        [
          key,
          code,
          a.branchId,
          a.userId,
          `Gộp từ ${heads.map((h) => h.code).join(', ')}`,
          first.warehouse_id,
          first.is_opening,
          uniq,
        ],
      )
      for (const [i, m] of merged.entries())
        await tx.query(
          `INSERT INTO stocktake_lines(id, stocktake_id, line_no, product_id, snapshot_system_qty, counted_at, counted_by,
             actual_qty, diff_qty, opening_unit_cost, has_interleaved_docs)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($8::numeric - $5::numeric, 0),$9,$10)`,
          [
            detId(key, i),
            key,
            i + 1,
            m.productId,
            m.snapshot,
            m.countedAt,
            m.countedBy,
            m.actual,
            m.opening,
            m.flag,
          ],
        )
      await tx.query(
        `UPDATE stocktakes SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, updated_at = now()
         WHERE id = ANY($1::uuid[])`,
        [uniq, a.userId, `Đã gộp vào ${code}`],
      )
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'CREATE',
        entityType: 'stocktake',
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
        after: { mergedFrom: heads.map((h) => h.code) },
      })
    })
    return this.result(key)
  }

  /** Trước khi hoàn thành: dòng có chứng từ xen giữa lúc đếm và bây giờ, số dòng trống, số hàng sẽ về 0 khi kiểm toàn bộ kho. */
  async interleaved(a: AuthContext, id: string) {
    need(a, 'inventory.stocktake.view')
    const x = await this.row(id)
    this.own(a, x)
    const lines = await this.lines(this.pool, id)
    const ids = lines.map((l) => l.product_id)
    const cur = new Map(
      (await StockQuery.onHand(this.pool, { warehouseId: x.warehouse_id, productIds: ids })).map((r) => [
        r.productId,
        r.onHand as Decimal,
      ]),
    )
    const counted = lines.filter((l) => l.actual_qty !== null && l.counted_at !== null)
    const moves = await StockQuery.movementsAfter(this.pool, {
      warehouseId: x.warehouse_id,
      items: counted.map((l) => ({ productId: l.product_id, after: l.counted_at! })),
      excludeDocId: id,
    })
    const info = await this.productInfo(ids)
    const inSlip = new Set(ids)
    const zero =
      x.status === 'DRAFT'
        ? (await StockQuery.nonZeroInWarehouse(this.pool, x.warehouse_id)).filter(
            (r) => !inSlip.has(r.productId),
          )
        : []
    return {
      lines: counted
        .map((l) => {
          const docs = moves.filter((m) => m.productId === l.product_id)
          const current = cur.get(l.product_id) ?? toD(0)
          return { l, docs, current }
        })
        .filter((v) => v.docs.length || !v.current.eq(v.l.snapshot_system_qty) || v.l.has_interleaved_docs)
        .map(({ l, docs, current }) => ({
          lineId: l.id,
          productId: l.product_id,
          productCode: info.get(l.product_id)?.code ?? '',
          productName: info.get(l.product_id)?.name ?? '',
          countedAt: l.counted_at!.toISOString(),
          snapshotQty: s(l.snapshot_system_qty)!,
          currentQty: current.toString(),
          actualQty: s(l.actual_qty)!,
          docs: docs.map((m) => ({
            docType: m.docType,
            docId: m.docId,
            docCode: m.docCode,
            txnTime: m.txnTime.toISOString(),
            qtyChange: m.qtyChange.toString(),
            isReversal: m.isReversal,
          })),
        })),
      blankCount: lines.filter((l) => l.actual_qty === null).length,
      countAllZeroCount: zero.length,
    }
  }

  /** CR-054: người khác Chủ cửa hàng cân bằng kho → báo Chủ cửa hàng + người duyệt + người lập (hết khi Chủ cửa hàng xem). */
  private async alert(a: AuthContext, createdBy: string | null, r: PostResult): Promise<PostResult> {
    if (a.isOwner) return r
    try {
      const t = await this.pool.query<{ branch_id: string; inc: string; dec: string }>(
        `SELECT branch_id, COALESCE(total_increase, 0)::text AS inc, COALESCE(total_decrease, 0)::text AS dec
         FROM stocktakes WHERE id = $1`,
        [r.docId],
      )
      const x = t.rows[0]
      if (x)
        await this.notify.ownerAlert(this.pool, {
          kind: 'STOCKTAKE',
          branchId: x.branch_id,
          actorId: a.userId,
          docType: 'KK',
          docId: r.docId,
          code: r.code,
          summary: `lệch tăng ${toD(x.inc).toString()}, lệch giảm ${toD(x.dec).abs().toString()}`,
          alsoUserIds: [createdBy],
        })
    } catch {
      /* không gửi được cảnh báo không làm hỏng phiếu đã ghi sổ */
    }
    return r
  }

  /** Hoàn thành = cân bằng kho (ghi số lệch theo tồn lúc đếm). */
  async complete(a: AuthContext, key: string, id: string, b: CompleteInput): Promise<PostResult> {
    need(a, 'inventory.stocktake.complete')
    const done = await prior(this.pool, key, 'KK')
    if (done) return done
    const x = await this.row(id)
    this.own(a, x)
    this.draftOnly(x)
    if (x.is_opening) need(a, 'cost.view')
    await requireWarehouse(this.pool, a, x.warehouse_id)
    const lines = await this.lines(this.pool, id)
    const blank = lines.filter((l) => l.actual_qty === null)
    if (blank.length && !b.blankLines)
      throw new DomainError(
        'VALIDATION_FAILED',
        `Còn ${blank.length} dòng chưa nhập số thực tế — chọn "coi là 0" hoặc "bỏ khỏi phiếu"`,
        { blankCount: blank.length },
      )
    const drop = b.blankLines === 'DROP'
    const recount = new Set(b.recountLineIds ?? [])
    const docLines: StocktakeDocLine[] = lines
      .filter((l) => !(drop && l.actual_qty === null))
      .map((l) => {
        const fresh = l.actual_qty === null || recount.has(l.id) || l.counted_at === null
        return {
          lineId: l.id,
          productId: l.product_id,
          snapshotQty: fresh ? null : s(l.snapshot_system_qty),
          actualQty: s(l.actual_qty) ?? '0',
          countedAt: fresh ? null : l.counted_at!.toISOString(),
          countedBy: l.counted_by ?? a.userId,
          openingUnitCost: s(l.opening_unit_cost),
          isNew: false,
        }
      })
    if (b.countAll) {
      const inSlip = new Set(docLines.map((l) => l.productId))
      for (const r of await StockQuery.nonZeroInWarehouse(this.pool, x.warehouse_id))
        if (!inSlip.has(r.productId))
          docLines.push({
            lineId: detId(key, `z:${r.productId}`),
            productId: r.productId,
            snapshotQty: null,
            actualQty: '0',
            countedAt: null,
            countedBy: null,
            openingUnitCost: null,
            isNew: true,
          })
    }
    if (!docLines.length) throw new DomainError('VALIDATION_FAILED', 'Phiếu kiểm kho cần ít nhất 1 dòng hàng')
    const doc: StocktakeDoc = {
      id,
      code: x.code,
      branchId: x.branch_id,
      warehouseId: x.warehouse_id,
      isOpening: x.is_opening,
      countAll: !!b.countAll,
      draftRev: x.draft_rev,
      lines: docLines,
      dropLineIds: drop ? blank.map((l) => l.id) : [],
      mergedFrom: (x.merged_from as string[] | null) ?? null,
      note: (x.note as string) ?? null,
      countedBy: (x.counted_by as string) ?? a.userId,
      clientUuid: x.client_uuid as string,
      createdBy: x.created_by as string,
      source: 'web',
    }
    return this.alert(a, doc.createdBy, await this.engine.post(stocktakeHandler, doc, meta(a, key)))
  }

  /** Hủy: phiếu tạm → chỉ đổi trạng thái; đã cân bằng → ghi đảo số lệch tại lúc hủy (thiếu tồn để trừ lại → chặn). */
  async cancel(a: AuthContext, key: string, id: string, reason: string): Promise<PostResult> {
    need(a, 'inventory.stocktake.cancel')
    const x = await this.row(id)
    this.own(a, x)
    if (x.status === 'DRAFT') {
      await withTx(this.pool, async (tx) => {
        await tx.query(
          `UPDATE stocktakes SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, updated_at = now()
           WHERE id = $1 AND status = 'DRAFT'`,
          [id, a.userId, reason],
        )
        await this.audit.write(tx, a, {
          module: 'inventory',
          action: 'CANCEL',
          entityType: 'stocktake',
          entityId: id,
          entityCode: x.code,
          branchId: a.branchId,
          after: { reason },
        })
      })
      return this.result(id)
    }
    const r = await this.engine.cancel('KK', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: false,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
    await this.pool.query(`UPDATE stocktakes SET cancelled_by = $2 WHERE id = $1 AND cancelled_by IS NULL`, [
      id,
      a.userId,
    ])
    return r
  }

  /** Sao chép → phiếu tạm mới cùng kho, cùng danh sách hàng (chưa đếm). */
  async copy(a: AuthContext, key: string, id: string): Promise<PostResult> {
    const x = await this.row(id)
    this.own(a, x)
    const lines = await this.lines(this.pool, id)
    return this.create(a, key, 'draft', {
      warehouseId: x.warehouse_id,
      isOpening: x.is_opening,
      note: (x.note as string) ?? null,
      lines: lines.map((l) => ({
        productId: l.product_id,
        ...(x.is_opening && l.opening_unit_cost !== null ? { openingUnitCost: s(l.opening_unit_cost) } : {}),
      })),
    })
  }

  async updateInfo(a: AuthContext, id: string, b: { note?: string | null }) {
    need(a, 'inventory.stocktake.update')
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      if (x.status === 'CANCELLED') throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã hủy')
      await tx.query(`UPDATE stocktakes SET note = $2, updated_at = now() WHERE id = $1`, [
        id,
        b.note ?? null,
      ])
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'UPDATE',
        entityType: 'stocktake',
        entityId: id,
        entityCode: x.code,
        branchId: a.branchId,
        before: { note: x.note },
        after: { note: b.note ?? null },
      })
    })
    return this.get(a, id)
  }

  // ───────────── Đọc ─────────────

  private async productInfo(ids: string[]) {
    const r = await this.pool.query<{ id: string; code: string; full_name: string; unit_name: string }>(
      `SELECT id, code, full_name, unit_name FROM products WHERE id = ANY($1::uuid[])`,
      [ids],
    )
    return new Map(r.rows.map((p) => [p.id, { code: p.code, name: p.full_name, unitName: p.unit_name }]))
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      warehouseId?: string
      /** H11 (KV-058): lọc người tạo. */
      createdBy?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    const r = await this.pool.query(
      `SELECT k.id, k.code, k.status, k.txn_time, k.balanced_at, k.is_opening, k.warehouse_id, w.name AS warehouse_name,
         k.total_actual::text, k.total_increase::text, k.total_decrease::text, k.total_diff_value::text, k.note,
         k.cancel_reason, u.display_name AS created_by_name, uk.display_name AS counted_by_name,
         (SELECT count(*)::int FROM stocktake_lines l WHERE l.stocktake_id = k.id) AS line_count
       FROM stocktakes k JOIN warehouses w ON w.id = k.warehouse_id LEFT JOIN users u ON u.id = k.created_by
       LEFT JOIN users uk ON uk.id = k.counted_by
       WHERE k.branch_id = $1
         AND ($2::date IS NULL OR (k.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (k.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR k.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['k.code', 'k.note'], '$5')}
              OR EXISTS (SELECT 1 FROM stocktake_lines l JOIN products p ON p.id = l.product_id
                         WHERE l.stocktake_id = k.id AND ${productMatchSql('p', '$5')}))
         AND ($6::uuid[] IS NULL OR k.warehouse_id = ANY($6))
         AND ($7::text IS NULL OR (k.txn_time, k.id) < (split_part($7, '|', 1)::timestamptz, split_part($7, '|', 2)::uuid))
         AND ($9::uuid[] IS NULL OR k.created_by = ANY($9))${ownDocSql(a, ['k.created_by'])}
       ORDER BY k.txn_time DESC, k.id DESC LIMIT $8`,
      [
        a.branchId,
        q.from ?? null,
        q.to ?? null,
        q.status || null,
        q.q || null,
        idList(q.warehouseId),
        q.cursor ?? null,
        limit + 1,
        idList(q.createdBy),
      ],
    )
    const showCost = a.permissions.has('cost.view')
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        txnTime: (x.txn_time as Date).toISOString(),
        balancedAt: x.balanced_at ? (x.balanced_at as Date).toISOString() : null,
        isOpening: x.is_opening as boolean,
        warehouseId: x.warehouse_id as string,
        warehouseName: x.warehouse_name as string,
        lineCount: x.line_count as number,
        totalActual: s(x.total_actual)!,
        totalIncrease: s(x.total_increase)!,
        totalDecrease: s(x.total_decrease)!,
        ...(showCost ? { totalDiffValue: s(x.total_diff_value)! } : {}),
        note: (x.note as string) ?? null,
        cancelReason: (x.cancel_reason as string) ?? null,
        createdByName: (x.created_by_name as string) ?? null,
        countedByName: (x.counted_by_name as string) ?? null,
      })),
      nextCursor:
        r.rows.length > limit && last
          ? `${(last.txn_time as Date).toISOString()}|${last.id as string}`
          : null,
    }
  }

  async get(a: AuthContext, id: string) {
    need(a, 'inventory.stocktake.view')
    const r = await this.pool.query(
      `SELECT k.*, w.name AS warehouse_name, u.display_name AS created_by_name, cu.display_name AS counted_by_name
       FROM stocktakes k JOIN warehouses w ON w.id = k.warehouse_id LEFT JOIN users u ON u.id = k.created_by
       LEFT JOIN users cu ON cu.id = k.counted_by WHERE k.id = $1`,
      [id],
    )
    const x = r.rows[0] as Row | undefined
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu kiểm kho')
    this.own(a, x)
    const showCost = a.permissions.has('cost.view')
    const lines = (
      await this.pool.query(
        `SELECT l.*, l.snapshot_system_qty::text AS snap, l.actual_qty::text AS actual, l.diff_qty::text AS diff,
           l.current_qty_at_balance::text AS cur_at, l.unit_cost::text AS ucost, l.diff_value::text AS dval,
           l.opening_unit_cost::text AS ocost, p.code, p.full_name, p.unit_name, cu.display_name AS counted_by_name
         FROM stocktake_lines l JOIN products p ON p.id = l.product_id LEFT JOIN users cu ON cu.id = l.counted_by
         WHERE l.stocktake_id = $1 ORDER BY l.line_no`,
        [id],
      )
    ).rows
    const draft = x.status === 'DRAFT'
    const ids = lines.map((l) => l.product_id as string)
    const cur = draft
      ? new Map(
          (await StockQuery.onHand(this.pool, { warehouseId: x.warehouse_id, productIds: ids })).map((r) => [
            r.productId,
            r.onHand.toString(),
          ]),
        )
      : new Map<string, string>()
    const cost =
      draft && showCost
        ? new Map(
            (await StockQuery.branchCost(this.pool, { branchId: x.branch_id, productIds: ids })).map((c) => [
              c.productId,
              c.avgCost,
            ]),
          )
        : new Map()
    const merged = (x.merged_from as string[] | null) ?? []
    const mergedCodes = merged.length
      ? (
          await this.pool.query<{ id: string; code: string }>(
            `SELECT id, code FROM stocktakes WHERE id = ANY($1::uuid[]) ORDER BY code`,
            [merged],
          )
        ).rows
      : []
    return {
      id,
      code: x.code,
      status: x.status,
      txnTime: (x.txn_time as Date).toISOString(),
      balancedAt: x.balanced_at ? (x.balanced_at as Date).toISOString() : null,
      isOpening: x.is_opening,
      countAll: x.count_all as boolean,
      warehouseId: x.warehouse_id,
      warehouseName: x.warehouse_name as string,
      note: (x.note as string) ?? null,
      draftRev: x.draft_rev,
      createdByName: (x.created_by_name as string) ?? null,
      countedByName: (x.counted_by_name as string) ?? null,
      mergedFrom: mergedCodes,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      totalActual: s(x.total_actual)!,
      totalIncrease: s(x.total_increase)!,
      totalDecrease: s(x.total_decrease)!,
      ...(showCost ? { totalDiffValue: s(x.total_diff_value)! } : {}),
      lines: lines.map((l) => {
        const actual = s(l.actual)
        const snapshot = s(l.snap)!
        const diff = draft ? (actual === null ? null : toD(actual).minus(snapshot).toString()) : s(l.diff)!
        const avg = cost.get(l.product_id as string) as Decimal | undefined
        return {
          id: l.id as string,
          lineNo: l.line_no as number,
          productId: l.product_id as string,
          productCode: l.code as string,
          productName: l.full_name as string,
          unitName: l.unit_name as string,
          /** Tồn lúc đếm. */
          snapshotQty: snapshot,
          /** Tồn hiện tại (phiếu tạm) / tồn lúc cân bằng (đã cân bằng). */
          currentQty: draft ? (cur.get(l.product_id as string) ?? '0') : s(l.cur_at),
          actualQty: actual,
          diffQty: diff,
          countedAt: l.counted_at ? (l.counted_at as Date).toISOString() : null,
          countedByName: (l.counted_by_name as string) ?? null,
          hasInterleavedDocs: l.has_interleaved_docs as boolean,
          ...(showCost
            ? {
                unitCost: draft ? (avg?.toString() ?? '0') : s(l.ucost)!,
                diffValue: draft
                  ? diff === null
                    ? null
                    : toD(diff)
                        .times(avg ?? 0)
                        .toDecimalPlaces(4)
                        .toString()
                  : s(l.dval)!,
                openingUnitCost: s(l.ocost),
              }
            : {}),
        }
      }),
    }
  }
}
