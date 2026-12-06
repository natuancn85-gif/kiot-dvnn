/**
 * CR-035 (KV-069): xem serial / IMEI của hàng (tab Serial trong chi tiết hàng) + khai báo serial cho hàng đang tồn
 * (hàng chuyển từ KiotViet / có tồn từ trước khi bật Serial) — không ghi sổ kho, chỉ gắn serial cho số đang tồn.
 */
import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { StockQuery, applyDocSerials, chuanSerial } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { CatalogQuery } from '../catalog'
import { AuditService, type AuthContext, SettingsService } from '../platform'
import { requireWarehouse } from './common'

export interface SerialRow {
  serial: string
  status: string
  warehouseId: string | null
  warehouseName: string | null
  branchId: string | null
  lastDocType: string | null
  lastDocCode: string | null
  updatedAt: string
}

/**
 * CR-058 (SR1): serial chỉ hiện trong chi nhánh đang làm (Chủ cửa hàng xem hết) — serial đang ở kho của chi nhánh,
 * hoặc đã ra khỏi kho (bán / trả NCC) bằng chứng từ của chi nhánh.
 */
const MINE = `($4::uuid IS NULL OR w.branch_id = $4 OR (s.warehouse_id IS NULL AND EXISTS (
  SELECT 1 FROM posted_documents d WHERE d.doc_type = s.last_doc_type AND d.doc_id = s.last_doc_id AND d.branch_id = $4)))`

@Injectable()
export class SerialsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async list(
    a: AuthContext,
    q: { productId: string; status?: string | null; q?: string | null },
  ): Promise<{ items: SerialRow[]; counts: Record<string, number> }> {
    const products = await CatalogQuery.getProductsForDocument(this.pool, [q.productId], a.branchId!)
    const p = products.get(q.productId)!
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT s.serial, s.status, s.warehouse_id, w.name AS wname, w.branch_id, s.last_doc_type,
              (SELECT code FROM posted_documents d WHERE d.doc_type = s.last_doc_type AND d.doc_id = s.last_doc_id) AS last_code,
              s.updated_at
       FROM product_serials s LEFT JOIN warehouses w ON w.id = s.warehouse_id
       WHERE s.product_id = $1 AND ($2::text IS NULL OR s.status = $2) AND ($3::text IS NULL OR s.serial ILIKE '%' || $3 || '%')
         AND ${MINE}
       ORDER BY s.status = 'IN_STOCK' DESC, s.updated_at DESC LIMIT 1000`,
      [p.baseProductId, q.status || null, q.q?.trim() || null, a.isOwner ? null : a.branchId],
    )
    const c = await this.pool.query<{ status: string; n: number }>(
      `SELECT s.status, count(*)::int AS n FROM product_serials s LEFT JOIN warehouses w ON w.id = s.warehouse_id
        WHERE s.product_id = $1 AND ${MINE.replaceAll('$4', '$2')} GROUP BY s.status`,
      [p.baseProductId, a.isOwner ? null : a.branchId],
    )
    return {
      items: r.rows.map((x) => ({
        serial: x.serial as string,
        status: x.status as string,
        warehouseId: (x.warehouse_id as string) ?? null,
        warehouseName: (x.wname as string) ?? null,
        branchId: (x.branch_id as string) ?? null,
        lastDocType: (x.last_doc_type as string) ?? null,
        lastDocCode: (x.last_code as string) ?? null,
        updatedAt: (x.updated_at as Date).toISOString(),
      })),
      counts: Object.fromEntries(c.rows.map((x) => [x.status, x.n])),
    }
  }

  /** Khai báo serial cho hàng đang tồn trong kho: tổng serial trong kho không vượt số tồn. */
  async declare(a: AuthContext, b: { warehouseId: string; productId: string; serials: string[] }) {
    await requireWarehouse(this.pool, a, b.warehouseId)
    if (!(await this.settings.get<boolean>('serial_tracking_enabled', a.branchId!)))
      throw new DomainError('VALIDATION_FAILED', 'Chi nhánh chưa bật quản lý Serial/IMEI trong Thiết lập')
    const p = (await CatalogQuery.getProductsForDocument(this.pool, [b.productId], a.branchId!)).get(
      b.productId,
    )!
    if (!p.isSerialTracked)
      throw new DomainError('VALIDATION_FAILED', `Hàng ${p.code} không quản lý Serial/IMEI`)
    const serials = chuanSerial(b.serials)
    if (!serials.length) throw new DomainError('VALIDATION_FAILED', 'Nhập ít nhất 1 serial')
    const id = randomUUID()
    await withTx(this.pool, async (tx) => {
      // Khóa số tồn của hàng trong kho để 2 người khai báo cùng lúc không vượt tồn.
      await tx.query(`SELECT 1 FROM stock_balances WHERE warehouse_id = $1 AND product_id = $2 FOR UPDATE`, [
        b.warehouseId,
        p.baseProductId,
      ])
      const on = (
        await StockQuery.onHand(tx, { warehouseId: b.warehouseId, productIds: [p.baseProductId] })
      )[0]
      const co = (
        await tx.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM product_serials WHERE product_id = $1 AND warehouse_id = $2 AND status = 'IN_STOCK'`,
          [p.baseProductId, b.warehouseId],
        )
      ).rows[0]!.n
      const ton = on?.onHand ?? null
      if (!ton || ton.lt(co + serials.length)) {
        const con = ton ? ton.floor().minus(co) : null
        throw new DomainError(
          'VALIDATION_FAILED',
          `Kho đang tồn ${ton?.toString() ?? '0'}, đã có ${co} serial — chỉ khai báo thêm được ${
            con && con.gt(0) ? con.toString() : '0'
          } serial`,
        )
      }
      await applyDocSerials(tx, { docType: 'KBS', docId: id }, [
        {
          lineId: null,
          productId: p.baseProductId,
          serials,
          from: null,
          to: { status: 'IN_STOCK', warehouseId: b.warehouseId },
        },
      ])
      await this.audit.write(tx, a, {
        module: 'inventory',
        action: 'CREATE',
        entityType: 'product_serials',
        entityId: p.baseProductId,
        entityCode: p.code,
        branchId: a.branchId,
        after: { warehouseId: b.warehouseId, serials },
      })
    })
    return { declared: serials.length }
  }
}
