/**
 * Tồn kho + thẻ kho đầy đủ (S14, 03 B3): tồn theo kho / chi nhánh, toàn chuỗi (các chi nhánh người dùng được xem),
 * khách đặt (0 ở GĐ1), tồn khả dụng, định mức; chi tiết theo chi nhánh → kho; thẻ kho lọc thời gian, loại chứng từ, dòng hủy.
 * Đọc sổ qua StockQuery (posting-engine). Giá vốn chỉ trả khi có quyền cost.view.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Decimal, toD } from '@kiot/domain-core'
import { StockQuery } from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../db.provider'
import { CatalogQuery, ProductsService, assertProductInScope, productsInScope } from '../catalog'
import { PartnerDirectory } from '../partners'
import { type AuthContext, PermissionService } from '../platform'

@Injectable()
export class StockService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly products: ProductsService,
    private readonly perms: PermissionService,
  ) {}

  /**
   * H11 (KV-059, KV-055): tồn + giá vốn của vài hàng ở chi nhánh đang làm (theo đơn vị của hàng — quy đổi từ hàng cơ bản),
   * cho dòng phiếu xuất hủy / xuất dùng nội bộ và bảng giá. Giá vốn chỉ trả khi có quyền `cost.view`. Chỉ đọc.
   */
  async hints(a: AuthContext, productIds: string[]) {
    // CR-061: chỉ hàng thuộc nhóm được xem; số tồn chỉ trả khi có quyền "Tồn kho".
    const scope = await productsInScope(this.pool, a, [...new Set(productIds)].slice(0, 200))
    const ids = [...scope]
    if (!ids.length) return { items: [] }
    const showStock = a.isOwner || a.permissions.has('inventory.stock.view')
    const prods = await this.pool.query<{ id: string; base: string; conv: string }>(
      `SELECT id, COALESCE(master_unit_id, id) AS base, conversion_value::text AS conv FROM products WHERE id = ANY($1)`,
      [ids],
    )
    const bases = [...new Set(prods.rows.map((x) => x.base))]
    const cost = await StockQuery.branchCost(this.pool, { branchId: a.branchId!, productIds: bases })
    const by = new Map(cost.map((c) => [c.productId, c]))
    const showCost = a.permissions.has('cost.view')
    return {
      items: prods.rows.map((x) => {
        const c = by.get(x.base)
        return {
          productId: x.id,
          ...(showStock
            ? {
                onHand: toD(c?.onHand.toString() ?? 0)
                  .div(x.conv)
                  .toDecimalPlaces(4)
                  .toString(),
              }
            : {}),
          ...(showCost
            ? {
                unitCost: toD(c?.avgCost.toString() ?? 0)
                  .times(x.conv)
                  .toDecimalPlaces(2)
                  .toString(),
              }
            : {}),
        }
      }),
    }
  }

  /** Chi nhánh người dùng được xem (chủ cửa hàng: tất cả). */
  private async allowedBranches(a: AuthContext): Promise<Set<string> | null> {
    if (a.isOwner) return null
    const r = await this.pool.query<{ branch_id: string }>(
      `SELECT DISTINCT branch_id FROM user_branch_roles WHERE user_id = $1`,
      [a.userId],
    )
    return new Set(r.rows.map((x) => x.branch_id))
  }

  /** Danh sách tồn (đơn vị cơ bản) của chi nhánh đang làm việc / 1 kho, kèm tồn toàn chuỗi. */
  async list(
    a: AuthContext,
    q: {
      q?: string
      categoryId?: string
      warehouseId?: string
      stock?: 'in' | 'out' | 'below_min' | 'above_max'
      cursor?: string
      limit?: string
    },
  ) {
    if (q.warehouseId) {
      const w = await this.pool.query(`SELECT branch_id FROM warehouses WHERE id = $1`, [q.warehouseId])
      if (w.rows[0]?.branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh khác')
    }
    const page = await this.products.list(a, {
      ...(q.q ? { q: q.q } : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.stock ? { stock: q.stock } : {}),
      ...(q.cursor ? { cursor: q.cursor } : {}),
      ...(q.limit ? { limit: q.limit } : {}),
      type: 'GOODS',
      status: 'ALL',
    })
    const ids = page.items.map((p) => p.id)
    const rows = await StockQuery.onHand(this.pool, { productIds: ids })
    const allowed = await this.allowedBranches(a)
    const showCost = a.permissions.has('cost.view')
    const zero = () => ({ onHand: toD(0), reserved: toD(0), chain: toD(0) })
    const agg = new Map<string, ReturnType<typeof zero>>()
    for (const r of rows) {
      if (allowed && !allowed.has(r.branchId)) continue
      const cur = agg.get(r.productId) ?? zero()
      cur.chain = cur.chain.plus(r.onHand)
      if (q.warehouseId ? r.warehouseId === q.warehouseId : r.branchId === a.branchId) {
        cur.onHand = cur.onHand.plus(r.onHand)
        cur.reserved = cur.reserved.plus(r.reserved)
      }
      agg.set(r.productId, cur)
    }
    return {
      items: page.items.map((p) => {
        const g = agg.get(p.id) ?? zero()
        const value = toD(p.cost ?? '0').times(g.onHand)
        return {
          productId: p.id,
          code: p.code,
          name: p.fullName,
          unitName: p.unitName,
          categoryName: p.categoryName ?? null,
          status: p.status,
          onHand: g.onHand.toString(),
          reserved: g.reserved.toString(),
          available: g.onHand.minus(g.reserved).toString(),
          chainOnHand: g.chain.toString(),
          minQty: p.minQty,
          maxQty: p.maxQty,
          belowMin: p.minQty !== null && g.onHand.lt(p.minQty),
          aboveMax: p.maxQty !== null && g.onHand.gt(p.maxQty),
          ...(showCost ? { cost: p.cost ?? '0', value: value.toDecimalPlaces(0).toString() } : {}),
        }
      }),
      nextCursor: page.nextCursor,
    }
  }

  /** Tồn 1 hàng theo chi nhánh → kho (các chi nhánh người dùng được xem). Hàng đơn vị quy đổi → hàng cơ bản. */
  async breakdown(a: AuthContext, productId: string) {
    await assertProductInScope(this.pool, a, productId) // CR-061
    const p = (await CatalogQuery.getProductsForDocument(this.pool, [productId], a.branchId!)).get(productId)!
    const baseId = p.baseProductId
    const rows = await StockQuery.onHand(this.pool, { productIds: [baseId] })
    const allowed = await this.allowedBranches(a)
    const wh = await this.pool.query<{ id: string; name: string; branch_id: string; branch_name: string }>(
      `SELECT w.id, w.name, w.branch_id, b.name AS branch_name FROM warehouses w JOIN branches b ON b.id = w.branch_id
       ORDER BY b.name, w.name`,
    )
    const branches = [...new Set(rows.map((r) => r.branchId))].filter((b) => !allowed || allowed.has(b))
    const costs = new Map<string, { avgCost: Decimal; value: Decimal; isRecalculating: boolean }>()
    // CR-058 (C1): giá vốn từng chi nhánh theo quyền xem giá vốn ở CHÍNH chi nhánh đó.
    for (const b of branches) {
      const showCost =
        a.isOwner || b === a.branchId
          ? a.permissions.has('cost.view')
          : (await this.perms.branchAccess(this.pool, a.userId, b, false)).permissions.has('cost.view')
      if (showCost)
        for (const c of await StockQuery.branchCost(this.pool, { branchId: b, productIds: [baseId] }))
          costs.set(b, c)
    }
    const base = (await CatalogQuery.getProductsForDocument(this.pool, [baseId], a.branchId!)).get(baseId)!
    const mm = (
      await this.pool.query<{ min_qty: string | null; max_qty: string | null }>(
        `SELECT min_qty::text, max_qty::text FROM products WHERE id = $1`,
        [baseId],
      )
    ).rows[0]
    const byWh = new Map(rows.map((r) => [r.warehouseId, r]))
    const out = branches.map((b) => {
      const ws = wh.rows.filter((w) => w.branch_id === b && byWh.has(w.id))
      const sum = (f: (r: (typeof rows)[number]) => Decimal) =>
        ws.reduce((t, w) => t.plus(f(byWh.get(w.id)!)), toD(0))
      const c = costs.get(b)
      return {
        branchId: b,
        branchName: wh.rows.find((w) => w.branch_id === b)?.branch_name ?? '',
        onHand: sum((r) => r.onHand).toString(),
        reserved: sum((r) => r.reserved).toString(),
        ...(c
          ? { avgCost: c.avgCost.toString(), value: c.value.toString(), isRecalculating: c.isRecalculating }
          : {}),
        warehouses: ws.map((w) => {
          const r = byWh.get(w.id)!
          return {
            warehouseId: w.id,
            warehouseName: w.name,
            onHand: r.onHand.toString(),
            reserved: r.reserved.toString(),
            available: r.onHand.minus(r.reserved).toString(),
          }
        }),
      }
    })
    return {
      productId: baseId,
      code: base.code,
      name: base.fullName,
      unitName: base.unitName,
      minQty: mm?.min_qty ? toD(mm.min_qty).toString() : null,
      maxQty: mm?.max_qty ? toD(mm.max_qty).toString() : null,
      chainOnHand: out.reduce((t, b) => t.plus(b.onHand), toD(0)).toString(),
      branches: out,
    }
  }

  /** Thẻ kho (đơn vị cơ bản): chi nhánh đang làm việc hoặc 1 kho; lọc thời gian, loại chứng từ, dòng hủy chứng từ. */
  async stockCard(
    a: AuthContext,
    q: {
      productId: string
      warehouseId?: string
      from?: string
      to?: string
      docTypes?: string
      reversals?: 'only' | 'exclude'
      cursor?: string
      limit?: string
    },
  ) {
    await assertProductInScope(this.pool, a, q.productId) // CR-061
    const p = (await CatalogQuery.getProductsForDocument(this.pool, [q.productId], a.branchId!)).get(
      q.productId,
    )!
    if (q.warehouseId) {
      const w = await this.pool.query(`SELECT branch_id FROM warehouses WHERE id = $1`, [q.warehouseId])
      if (w.rows[0]?.branch_id !== a.branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Kho thuộc chi nhánh khác')
    }
    const page = await StockQuery.stockCard(this.pool, {
      productId: p.baseProductId,
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : { branchId: a.branchId! }),
      from: new Date(q.from ?? '2000-01-01T00:00:00Z'),
      to: new Date(q.to ?? '2100-01-01T00:00:00Z'),
      ...(q.cursor ? { cursor: q.cursor } : {}),
      ...(q.limit ? { limit: Number.parseInt(q.limit, 10) } : {}),
      ...(q.docTypes ? { docTypes: q.docTypes.split(',').filter(Boolean) } : {}),
      ...(q.reversals ? { reversals: q.reversals === 'only' } : {}),
    })
    const partners = new Map<string, { code: string; name: string } | null>()
    for (const m of page.items)
      if (m.partnerId && (m.partnerType === 'CUSTOMER' || m.partnerType === 'SUPPLIER')) {
        const k = `${m.partnerType}|${m.partnerId}`
        if (!partners.has(k)) {
          const x = await PartnerDirectory.get(this.pool, m.partnerType, m.partnerId)
          partners.set(k, x ? { code: x.code, name: x.name } : null)
        }
      }
    const wh = await this.pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM warehouses WHERE branch_id = $1`,
      [a.branchId],
    )
    const whName = new Map(wh.rows.map((w) => [w.id, w.name]))
    const showCost = a.permissions.has('cost.view')
    return {
      productId: p.baseProductId,
      items: page.items.map((m) => ({
        id: m.id,
        txnTime: m.txnTime.toISOString(),
        docType: m.docType,
        docId: m.docId,
        docCode: m.docCode,
        warehouseId: m.warehouseId,
        warehouseName: whName.get(m.warehouseId) ?? '',
        qtyChange: m.qtyChange.toString(),
        onHandAfter: m.onHandAfter.toString(),
        isReversal: m.isReversal,
        partnerType: m.partnerType,
        partnerId: m.partnerId,
        partnerName: (m.partnerId && partners.get(`${m.partnerType}|${m.partnerId}`)?.name) || null,
        ...(showCost
          ? {
              unitCost: m.unitCost.toString(),
              valueChange: m.valueChange.toString(),
              costAdjustment: m.costAdjustment.toString(),
            }
          : {}),
      })),
      nextCursor: page.nextCursor,
    }
  }
}
