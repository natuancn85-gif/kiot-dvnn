/**
 * Đặt hàng nhập (DHN — CR-065): phiếu đặt hàng gửi nhà cung cấp. KHÔNG ghi sổ — không đổi tồn, giá vốn, công nợ, quỹ.
 * Trạng thái: Phiếu tạm (DRAFT) → Đã xác nhận NCC (CONFIRMED) → Hoàn thành (COMPLETED) | Đã hủy (CANCELLED).
 * Phiếu nhập tạo từ phiếu đặt mang `purchase_order_id`; số đã nhập = Σ dòng các phiếu nhập ĐÃ HOÀN THÀNH của phiếu đặt, cùng
 * mặt hàng (tính lúc đọc → hủy phiếu nhập thì số đã nhập tự giảm). Nhập vượt số đặt không chặn (hàng về nhiều hơn vẫn nhập được).
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { lineAmountOf, sum, toD } from '@kiot/domain-core'
import { DB_POOL, type DbClient, type DbPool, withTx } from '../../db.provider'
import { CatalogQuery, productMatchSql } from '../catalog'
import { PartnerDirectory } from '../partners'
import {
  AuditService,
  type AuthContext,
  PlatformCodes,
  assertOwnBackDoc,
  idList,
  ownDocSql,
  textMatchSql,
} from '../platform'

export interface PurchaseOrderLineInput {
  productId: string
  qty: string
  unitPrice?: string | null
  note?: string | null
}
export interface PurchaseOrderInput {
  supplierId?: string | null
  /** Ngày dự kiến nhập, 'YYYY-MM-DD'. */
  expectedDate?: string | null
  note?: string | null
  lines: PurchaseOrderLineInput[]
}
export type PurchaseOrderStatus = 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED'
/** Tình trạng nhập: chưa nhập / nhập một phần / đã nhập đủ. */
export type ReceiveState = 'NONE' | 'PARTIAL' | 'FULL'

const MAX_LINES = 1000
const TZ = `'Asia/Ho_Chi_Minh'`
/** Số đã nhập theo (phiếu đặt, mặt hàng): chỉ phiếu nhập đã hoàn thành. */
const RECEIVED = `(SELECT r.purchase_order_id AS order_id, l.product_id, SUM(l.qty) AS qty
  FROM purchase_receipts r JOIN purchase_receipt_lines l ON l.receipt_id = r.id
  WHERE r.purchase_order_id IS NOT NULL AND r.status = 'COMPLETED' GROUP BY 1, 2)`
/** Tổng đặt / tổng đã nhập (đã nhập mỗi hàng tính tối đa bằng số đặt) của từng phiếu. */
const PROGRESS = `(SELECT pl.order_id, SUM(pl.qty) AS ordered, SUM(LEAST(pl.qty, COALESCE(rc.qty, 0))) AS received
  FROM (SELECT order_id, product_id, SUM(qty) AS qty FROM purchase_order_lines GROUP BY 1, 2) pl
  LEFT JOIN ${RECEIVED} rc ON rc.order_id = pl.order_id AND rc.product_id = pl.product_id GROUP BY 1)`

const state = (ordered: unknown, received: unknown): ReceiveState => {
  const r = toD((received as string) ?? '0')
  return r.lte(0) ? 'NONE' : r.gte(toD((ordered as string) ?? '0')) ? 'FULL' : 'PARTIAL'
}
const str = (v: unknown) => toD((v as string) ?? '0').toString()

@Injectable()
export class PurchaseOrdersService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly audit: AuditService,
    private readonly codes: PlatformCodes,
  ) {}

  private async row(id: string, db: DbPool | DbClient = this.pool, lock = false) {
    const r = await db.query(`SELECT * FROM purchase_orders WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id])
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu đặt hàng nhập')
    return x as Record<string, unknown> & {
      id: string
      code: string
      status: PurchaseOrderStatus
      branch_id: string
    }
  }
  private own(a: AuthContext, x: { branch_id: string; created_by?: unknown }) {
    if (x.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt hàng nhập thuộc chi nhánh khác')
    // CR-059: không có quyền xem giao dịch của nhân viên khác → chỉ thao tác phiếu của mình.
    assertOwnBackDoc(a, [x.created_by as string], 'phiếu đặt hàng nhập')
  }

  /** Kiểm nội dung + tính thành tiền dòng (làm tròn thành tiền dòng trước — luật cứng). */
  private async build(a: AuthContext, b: PurchaseOrderInput) {
    const branchId = a.branchId!
    if (b.supplierId) await PartnerDirectory.requireForDocument(this.pool, 'SUPPLIER', b.supplierId, branchId)
    if (!b.lines.length)
      throw new DomainError('VALIDATION_FAILED', 'Phiếu đặt hàng nhập cần ít nhất 1 dòng hàng')
    if (b.lines.length > MAX_LINES)
      throw new DomainError('VALIDATION_FAILED', `Phiếu tối đa ${MAX_LINES} dòng hàng`)
    const products = await CatalogQuery.getProductsForDocument(
      this.pool,
      b.lines.map((l) => l.productId),
      branchId,
    )
    const lines = b.lines.map((l, i) => {
      const p = products.get(l.productId)!
      if (p.deleted) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: hàng ${p.code} đã bị xóa`)
      if (p.type !== 'GOODS')
        throw new DomainError(
          'VALIDATION_FAILED',
          `Dòng ${i + 1}: ${p.code} là dịch vụ / combo — không nhập kho`,
        )
      const qty = toD(l.qty)
      const price = toD(l.unitPrice || '0')
      if (qty.lte(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải lớn hơn 0`)
      if (price.lt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: giá nhập không được âm`)
      return {
        productId: l.productId,
        qty: qty.toString(),
        unitPrice: price.toString(),
        lineAmount: lineAmountOf(qty, price),
        note: l.note?.trim() || null,
      }
    })
    return { lines, total: sum(lines.map((l) => l.lineAmount)).toString() }
  }

  private async writeLines(tx: DbClient, id: string, lines: Awaited<ReturnType<typeof this.build>>['lines']) {
    await tx.query(`DELETE FROM purchase_order_lines WHERE order_id = $1`, [id])
    for (const [i, l] of lines.entries())
      await tx.query(
        `INSERT INTO purchase_order_lines(id, order_id, line_no, product_id, qty, unit_price, line_amount, note)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)`,
        [id, i + 1, l.productId, l.qty, l.unitPrice, l.lineAmount.toString(), l.note],
      )
  }

  /** Tạo phiếu: action = draft (phiếu tạm) | confirm (đã xác nhận với NCC). Gửi lại cùng khóa → trả phiếu đã tạo. */
  async create(a: AuthContext, key: string, action: 'draft' | 'confirm', b: PurchaseOrderInput) {
    const old = await this.pool.query(`SELECT id FROM purchase_orders WHERE client_uuid = $1`, [key])
    if (old.rows[0]) return this.get(a, old.rows[0].id as string)
    const doc = await this.build(a, b)
    await withTx(this.pool, async (tx) => {
      const code = await this.codes.next(tx, 'DHN')
      await tx.query(
        `INSERT INTO purchase_orders(id, code, branch_id, supplier_id, status, expected_date, note, total, created_by,
           updated_by, client_uuid)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$1)`,
        [
          key,
          code,
          a.branchId,
          b.supplierId ?? null,
          action === 'confirm' ? 'CONFIRMED' : 'DRAFT',
          b.expectedDate || null,
          b.note?.trim() || null,
          doc.total,
          a.userId,
        ],
      )
      await this.writeLines(tx, key, doc.lines)
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'CREATE',
        entityType: 'purchase_order',
        entityId: key,
        entityCode: code,
        branchId: a.branchId,
        after: { ...b, status: action === 'confirm' ? 'CONFIRMED' : 'DRAFT' },
      })
    })
    return this.get(a, key)
  }

  /** Sửa phiếu tạm / đã xác nhận (ghi đè toàn bộ). Phiếu đã hoàn thành / đã hủy không sửa. */
  async update(a: AuthContext, id: string, b: PurchaseOrderInput) {
    const doc = await this.build(a, b)
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      if (x.status !== 'DRAFT' && x.status !== 'CONFIRMED')
        throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đã hoàn thành hoặc đã hủy, không sửa được')
      await tx.query(
        `UPDATE purchase_orders SET supplier_id = $2, expected_date = $3, note = $4, total = $5, updated_by = $6,
           updated_at = now() WHERE id = $1`,
        [id, b.supplierId ?? null, b.expectedDate || null, b.note?.trim() || null, doc.total, a.userId],
      )
      await this.writeLines(tx, id, doc.lines)
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: 'UPDATE',
        entityType: 'purchase_order',
        entityId: id,
        entityCode: x.code,
        branchId: x.branch_id,
        before: {
          supplierId: x.supplier_id,
          expectedDate: x.expected_date,
          note: x.note,
          total: str(x.total),
        },
        after: b,
      })
    })
    return this.get(a, id)
  }

  /** Đổi trạng thái: xác nhận (DRAFT → CONFIRMED), kết thúc (CONFIRMED → COMPLETED), hủy (chưa có phiếu nhập còn hiệu lực). */
  async setStatus(a: AuthContext, id: string, to: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED', reason?: string) {
    await withTx(this.pool, async (tx) => {
      const x = await this.row(id, tx, true)
      this.own(a, x)
      if (x.status === to) return
      const ok =
        (to === 'CONFIRMED' && x.status === 'DRAFT') ||
        (to === 'COMPLETED' && x.status === 'CONFIRMED') ||
        (to === 'CANCELLED' && (x.status === 'DRAFT' || x.status === 'CONFIRMED'))
      if (!ok) throw new DomainError('DOC_STATUS_INVALID', 'Trạng thái phiếu không cho phép thao tác này')
      if (to === 'CANCELLED') {
        const used = await tx.query(
          `SELECT code FROM purchase_receipts WHERE purchase_order_id = $1 AND status <> 'CANCELLED' LIMIT 1`,
          [id],
        )
        if (used.rows[0])
          throw new DomainError(
            'DOC_STATUS_INVALID',
            `Phiếu đặt đã có phiếu nhập ${used.rows[0].code as string} — hủy phiếu nhập trước, hoặc bấm Kết thúc`,
          )
      }
      await tx.query(
        `UPDATE purchase_orders SET status = $2, updated_by = $3, updated_at = now(),
           completed_at = CASE WHEN $2 = 'COMPLETED' THEN now() ELSE completed_at END,
           cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN now() END,
           cancelled_by = CASE WHEN $2 = 'CANCELLED' THEN $3::uuid END,
           cancel_reason = CASE WHEN $2 = 'CANCELLED' THEN $4 END
         WHERE id = $1`,
        [id, to, a.userId, reason?.trim() || null],
      )
      await this.audit.write(tx, a, {
        module: 'purchasing',
        action: to === 'CANCELLED' ? 'CANCEL' : 'UPDATE',
        entityType: 'purchase_order',
        entityId: id,
        entityCode: x.code,
        branchId: x.branch_id,
        before: { status: x.status },
        after: { status: to, ...(reason ? { reason } : {}) },
      })
    })
    return this.get(a, id)
  }

  /**
   * Phiếu nhập sắp tạo từ phiếu đặt: phiếu đặt phải cùng chi nhánh, chưa hủy / chưa kết thúc (gọi TRƯỚC khi ghi phiếu nhập).
   */
  async assertReceivable(a: AuthContext, orderId: string): Promise<void> {
    const x = await this.row(orderId)
    this.own(a, x)
    if (x.status === 'CANCELLED' || x.status === 'COMPLETED')
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `Phiếu đặt ${x.code} đã ${x.status === 'CANCELLED' ? 'hủy' : 'kết thúc'}`,
      )
  }

  /** Gắn phiếu nhập vào phiếu đặt (gọi SAU khi phiếu nhập đã ghi); phiếu tạm → tự chuyển "Đã xác nhận NCC". Gọi lại không đổi gì. */
  async linkReceipt(a: AuthContext, orderId: string, receiptId: string): Promise<void> {
    await withTx(this.pool, async (tx) => {
      const x = await this.row(orderId, tx, true)
      await tx.query(
        `UPDATE purchase_receipts SET purchase_order_id = $2 WHERE id = $1 AND branch_id = $3 AND purchase_order_id IS NULL`,
        [receiptId, orderId, x.branch_id],
      )
      if (x.status === 'DRAFT')
        await tx.query(
          `UPDATE purchase_orders SET status = 'CONFIRMED', updated_by = $2, updated_at = now() WHERE id = $1`,
          [orderId, a.userId],
        )
    })
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      supplierId?: string
      createdBy?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    const where = `FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id LEFT JOIN users u ON u.id = o.created_by
       LEFT JOIN ${PROGRESS} g ON g.order_id = o.id
       WHERE o.branch_id = $1
         AND ($2::date IS NULL OR (o.txn_time AT TIME ZONE ${TZ})::date >= $2)
         AND ($3::date IS NULL OR (o.txn_time AT TIME ZONE ${TZ})::date <= $3)
         AND ($4::text IS NULL OR o.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['o.code', 's.name', 's.code'], '$5')}
              OR EXISTS (SELECT 1 FROM purchase_order_lines l JOIN products p ON p.id = l.product_id
                         WHERE l.order_id = o.id AND ${productMatchSql('p', '$5')}))
         AND ($6::uuid[] IS NULL OR o.supplier_id = ANY($6))
         AND ($7::uuid[] IS NULL OR o.created_by = ANY($7))${ownDocSql(a, ['o.created_by'])}`
    const params = [
      a.branchId,
      q.from ?? null,
      q.to ?? null,
      q.status || null,
      q.q?.trim() || null,
      idList(q.supplierId),
      idList(q.createdBy),
    ]
    const r = await this.pool.query(
      `SELECT o.id, o.code, o.status, o.txn_time, o.expected_date::text AS expected_date, o.supplier_id, s.code AS supplier_code,
         s.name AS supplier_name, o.total::text AS total, o.created_by, u.display_name AS created_by_name, o.note,
         COALESCE(g.ordered, 0)::text AS ordered, COALESCE(g.received, 0)::text AS received
       ${where}
         AND ($8::text IS NULL OR (o.txn_time, o.id) < (split_part($8, '|', 1)::timestamptz, split_part($8, '|', 2)::uuid))
       ORDER BY o.txn_time DESC, o.id DESC LIMIT $9`,
      [...params, q.cursor ?? null, limit + 1],
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    const head = q.cursor
      ? null
      : (
          await this.pool.query(
            `SELECT COUNT(*)::int AS n, COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'CANCELLED'), 0)::text AS total ${where}`,
            params,
          )
        ).rows[0]
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as PurchaseOrderStatus,
        txnTime: (x.txn_time as Date).toISOString(),
        expectedDate: (x.expected_date as string) ?? null,
        supplierId: (x.supplier_id as string) ?? null,
        supplierCode: (x.supplier_code as string) ?? null,
        supplierName: (x.supplier_name as string) ?? null,
        totalGoods: str(x.total),
        orderedQty: str(x.ordered),
        receivedQty: str(x.received),
        receiveState: state(x.ordered, x.received),
        createdBy: x.created_by as string,
        createdByName: (x.created_by_name as string) ?? null,
        note: (x.note as string) ?? null,
      })),
      nextCursor:
        r.rows.length > limit && last
          ? `${(last.txn_time as Date).toISOString()}|${last.id as string}`
          : null,
      ...(head ? { total: head.n as number, sums: { totalGoods: str(head.total) } } : {}),
    }
  }

  async get(a: AuthContext, id: string) {
    const x = await this.row(id)
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt hàng nhập thuộc chi nhánh khác')
    assertOwnBackDoc(a, [x.created_by as string], 'phiếu đặt hàng nhập')
    const sup = x.supplier_id
      ? await PartnerDirectory.get(this.pool, 'SUPPLIER', x.supplier_id as string)
      : null
    const lines = await this.pool.query(
      `SELECT l.product_id, l.qty::text AS q, l.unit_price::text AS up, l.line_amount::text AS la, l.note,
         p.code AS product_code, p.full_name AS product_name, p.unit_name, COALESCE(rc.qty, 0)::text AS received
       FROM purchase_order_lines l JOIN products p ON p.id = l.product_id
       LEFT JOIN ${RECEIVED} rc ON rc.order_id = l.order_id AND rc.product_id = l.product_id
       WHERE l.order_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const receipts = await this.pool.query(
      `SELECT id, code, status, txn_time FROM purchase_receipts WHERE purchase_order_id = $1 ORDER BY txn_time, id`,
      [id],
    )
    const by = (
      await this.pool.query(`SELECT id, display_name FROM users WHERE id = ANY($1::uuid[])`, [
        [x.created_by, x.cancelled_by].filter(Boolean),
      ])
    ).rows
    const name = (uid: unknown) => (by.find((u) => u.id === uid)?.display_name as string) ?? null
    const ordered = sum(lines.rows.map((l) => toD(l.q as string)))
    const received = sum(
      lines.rows.map((l) => {
        const r = toD(l.received as string)
        const o = toD(l.q as string)
        return r.gt(o) ? o : r
      }),
    )
    return {
      id,
      code: x.code,
      status: x.status,
      updatedAt: (x.updated_at as Date).toISOString(),
      txnTime: (x.txn_time as Date).toISOString(),
      branchId: x.branch_id,
      expectedDate: x.expected_date
        ? (await this.pool.query(`SELECT $1::date::text AS d`, [x.expected_date])).rows[0].d
        : null,
      supplier: sup ? { id: sup.id, code: sup.code, name: sup.name } : null,
      note: (x.note as string) ?? null,
      createdBy: x.created_by as string,
      createdByName: name(x.created_by),
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelledByName: name(x.cancelled_by),
      cancelReason: (x.cancel_reason as string) ?? null,
      totalGoods: str(x.total),
      orderedQty: ordered.toString(),
      receivedQty: received.toString(),
      receiveState: state(ordered.toString(), received.toString()),
      lines: lines.rows.map((l) => ({
        productId: l.product_id as string,
        productCode: l.product_code as string,
        productName: l.product_name as string,
        unitName: (l.unit_name as string) ?? null,
        qty: str(l.q),
        receivedQty: str(l.received),
        unitPrice: str(l.up),
        lineAmount: str(l.la),
        note: (l.note as string) ?? null,
      })),
      receipts: receipts.rows.map((r) => ({
        id: r.id as string,
        code: r.code as string,
        status: r.status as string,
        txnTime: (r.txn_time as Date).toISOString(),
      })),
    }
  }
}
