/**
 * Cảnh báo bán âm kho (S19 — 00 §11, QĐ-03). Hóa đơn offline luôn được nhận; dòng làm tồn < 0 → bộ ghi sổ phát
 * `stock.negative_after_sync` → tạo cảnh báo "Mới" + báo quản lý. Có chứng từ làm tồn ≥ 0 lại (`stock.recovered`)
 * → "Đã bù tồn". Quản lý ghi cách xử lý (gắn chứng từ liên quan) → "Đã xử lý".
 * Sự kiện gửi "ít nhất một lần" → chèn theo invoice_line_id (UNIQUE) ON CONFLICT DO NOTHING.
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import {
  AuditService,
  type AuthContext,
  type DeliveredEvent,
  EventBus,
  NotificationService,
  type Page,
  PlatformCodes,
  decodeCursor,
  newId,
  pageLimit,
  toPage,
} from '../platform'

export type NegativeAlertStatus = 'NEW' | 'RECOVERED' | 'RESOLVED'
export interface NegativeAlertDto {
  id: string
  code: string
  status: NegativeAlertStatus
  invoiceId: string
  invoiceCode: string
  branchId: string
  warehouseId: string
  warehouseName: string
  productId: string
  productCode: string
  productName: string
  qtySold: string
  onhandBefore: string
  onhandAfter: string
  /** Tồn hiện tại của hàng trong kho. */
  onHandNow: string
  soldAt: string
  syncedAt: string
  cashierName: string
  deviceCode: string | null
  resolvedAt: string | null
  resolvedByName: string | null
  resolutionNote: string | null
  relatedDocType: string | null
  relatedDocId: string | null
}

@Injectable()
export class NegativeAlertsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly bus: EventBus,
    private readonly codes: PlatformCodes,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.bus.on('stock.negative_after_sync', 'inventory.negative_alerts', (e) => this.onNegative(e))
    this.bus.on('stock.recovered', 'inventory.negative_alerts', (e) => this.onRecovered(e))
  }

  async onNegative(e: DeliveredEvent): Promise<void> {
    const p = e.payload as {
      invoiceId: string
      lineId: string
      warehouseId: string
      productId: string
      onhandBefore: string
      onhandAfter: string
    }
    const created = await withTx(this.pool, async (tx) => {
      const x = await tx.query<{
        branch_id: string
        txn_time: Date
        synced_at: Date | null
        cashier_id: string
        device_id: string | null
      }>(
        `SELECT i.branch_id, i.txn_time, i.synced_at, i.cashier_id, i.device_id
         FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.id = $1 AND i.id = $2`,
        [p.lineId, p.invoiceId],
      )
      const r = x.rows[0]
      if (!r) return null
      const exists = await tx.query(`SELECT 1 FROM negative_stock_alerts WHERE invoice_line_id = $1`, [
        p.lineId,
      ])
      if (exists.rowCount) return null
      // Sự kiện đến muộn mà kho đã được bù → tạo luôn ở trạng thái "Đã bù tồn".
      const now = await StockQuery.onHand(tx, { warehouseId: p.warehouseId, productIds: [p.productId] })
      const recovered = (now[0]?.onHand.gte(0) ?? false) as boolean
      const code = await this.codes.next(tx, 'CB')
      const ins = await tx.query(
        `INSERT INTO negative_stock_alerts(id, code, invoice_id, invoice_line_id, branch_id, warehouse_id, product_id, qty_sold,
           onhand_before, onhand_after, sold_at, synced_at, cashier_id, device_id, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::numeric - $9::numeric,$8,$9,$10,COALESCE($11, now()),$12,$13,$14)
         ON CONFLICT (invoice_line_id) DO NOTHING`,
        [
          newId(),
          code,
          p.invoiceId,
          p.lineId,
          r.branch_id,
          p.warehouseId,
          p.productId,
          p.onhandBefore,
          p.onhandAfter,
          r.txn_time,
          r.synced_at,
          r.cashier_id,
          r.device_id,
          recovered ? 'RECOVERED' : 'NEW',
        ],
      )
      return ins.rowCount ? { code, branchId: r.branch_id } : null
    })
    if (created)
      await this.notify.send(
        this.pool,
        {
          template: 'NEG_STOCK',
          branchId: created.branchId,
          permission: 'inventory.negative_alert.view',
          data: { code: created.code, invoiceId: p.invoiceId, productId: p.productId },
        },
        e.eventId,
      )
  }

  async onRecovered(e: DeliveredEvent): Promise<void> {
    const p = e.payload as { warehouseId: string; productId: string }
    await this.pool.query(
      `UPDATE negative_stock_alerts SET status = 'RECOVERED'
       WHERE warehouse_id = $1 AND product_id = $2 AND status = 'NEW'`,
      [p.warehouseId, p.productId],
    )
  }

  async list(
    a: AuthContext,
    q: { status?: string; cursor?: string; limit?: number },
  ): Promise<Page<NegativeAlertDto> & { counts: Record<NegativeAlertStatus, number> }> {
    const limit = pageLimit(q.limit)
    const cur = q.cursor ? decodeCursor<{ t: string; id: string }>(q.cursor) : null
    const r = await this.pool.query(
      `SELECT x.*, i.code AS invoice_code, w.name AS warehouse_name, p.code AS product_code, p.name AS product_name,
              u.display_name AS cashier_name, d.code AS device_code,
              ru.display_name AS resolved_by_name, x.qty_sold::text AS qty_sold_t, x.onhand_before::text AS before_t,
              x.onhand_after::text AS after_t
       FROM negative_stock_alerts x
       JOIN invoices i ON i.id = x.invoice_id
       JOIN warehouses w ON w.id = x.warehouse_id
       JOIN products p ON p.id = x.product_id
       JOIN users u ON u.id = x.cashier_id
       LEFT JOIN devices d ON d.id = x.device_id
       LEFT JOIN users ru ON ru.id = x.resolved_by
       WHERE x.branch_id = $1 AND ($2::text IS NULL OR x.status = $2)
         AND ($3::timestamptz IS NULL OR (x.created_at, x.id) < ($3, $4::uuid))
       ORDER BY x.created_at DESC, x.id DESC LIMIT $5`,
      [a.branchId, q.status ?? null, cur?.t ?? null, cur?.id ?? null, limit + 1],
    )
    const c = await this.pool.query<{ status: NegativeAlertStatus; n: number }>(
      `SELECT status, count(*)::int AS n FROM negative_stock_alerts WHERE branch_id = $1 GROUP BY status`,
      [a.branchId],
    )
    // Tồn hiện tại: đọc qua StockQuery (module không đọc thẳng bảng sổ).
    const stock = new Map<string, string>()
    const pids = [...new Set(r.rows.map((x) => x.product_id as string))]
    if (pids.length)
      for (const s of await StockQuery.onHand(this.pool, { branchId: a.branchId!, productIds: pids }))
        stock.set(`${s.warehouseId}|${s.productId}`, s.onHand.toString())
    const counts = { NEW: 0, RECOVERED: 0, RESOLVED: 0 }
    for (const x of c.rows) counts[x.status] = x.n
    const page = toPage(
      r.rows,
      limit,
      (x): NegativeAlertDto => ({
        id: x.id,
        code: x.code,
        status: x.status,
        invoiceId: x.invoice_id,
        invoiceCode: x.invoice_code,
        branchId: x.branch_id,
        warehouseId: x.warehouse_id,
        warehouseName: x.warehouse_name,
        productId: x.product_id,
        productCode: x.product_code,
        productName: x.product_name,
        qtySold: x.qty_sold_t,
        onhandBefore: x.before_t,
        onhandAfter: x.after_t,
        onHandNow: stock.get(`${x.warehouse_id}|${x.product_id}`) ?? '0',
        soldAt: (x.sold_at as Date).toISOString(),
        syncedAt: (x.synced_at as Date).toISOString(),
        cashierName: x.cashier_name,
        deviceCode: x.device_code,
        resolvedAt: x.resolved_at ? (x.resolved_at as Date).toISOString() : null,
        resolvedByName: x.resolved_by_name,
        resolutionNote: x.resolution_note,
        relatedDocType: x.related_doc_type,
        relatedDocId: x.related_doc_id,
      }),
      (x) => ({ t: (x.created_at as Date).toISOString(), id: x.id }),
    )
    return { ...page, counts }
  }

  /** Quản lý ghi cách xử lý → "Đã xử lý" (từ Mới hoặc Đã bù tồn). */
  async resolve(
    a: AuthContext,
    id: string,
    b: { note: string; relatedDocType?: string | null; relatedDocId?: string | null },
  ) {
    const r = await this.pool.query(
      `UPDATE negative_stock_alerts SET status = 'RESOLVED', resolved_by = $3, resolved_at = now(), resolution_note = $4,
         related_doc_type = $5, related_doc_id = $6
       WHERE id = $1 AND branch_id = $2 AND status <> 'RESOLVED'`,
      [id, a.branchId, a.userId, b.note, b.relatedDocType ?? null, b.relatedDocId ?? null],
    )
    if (!r.rowCount) {
      const x = await this.pool.query(`SELECT status, branch_id FROM negative_stock_alerts WHERE id = $1`, [
        id,
      ])
      if (!x.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy cảnh báo')
      if (x.rows[0].branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Cảnh báo thuộc chi nhánh khác')
      throw new DomainError('DOC_STATUS_INVALID', 'Cảnh báo đã xử lý rồi')
    }
    // CR-058 (NA1): xử lý cảnh báo bán âm kho có ghi lịch sử thao tác.
    await this.audit.write(this.pool, a, {
      module: 'inventory',
      action: 'UPDATE',
      entityType: 'negative_stock_alert',
      entityId: id,
      branchId: a.branchId,
      after: { status: 'RESOLVED', note: b.note, relatedDocType: b.relatedDocType ?? null },
    })
    return { id, status: 'RESOLVED' as const }
  }
}
