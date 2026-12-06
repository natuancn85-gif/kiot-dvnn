/**
 * Trả hàng nhập (S13, 05 C4b): theo phiếu nhập (giá trả mặc định = đơn giá nhập sau giảm giá dòng; SL ≤ đã nhập − đã trả;
 * chi phí nhập có cờ hoàn gợi ý theo tỷ lệ giá trị trả) hoặc trả nhanh (giá trả mặc định = giá vốn hiện tại).
 * Hủy = ghi đảo tại lúc hủy (QĐ-11 = B).
 */
import { createHash } from 'node:crypto'
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PaymentMethod, type PermissionKey } from '@kiot/contracts'
import { D, type Decimal, allocate, money, qty, toD } from '@kiot/domain-core'
import {
  CashQuery,
  type PostResult,
  type PostingEngine,
  StockQuery,
  serialsOfDoc,
} from '@kiot/posting-engine'
import { DB_POOL, type DbPool } from '../../db.provider'
import { FundsService } from '../cashbook'
import { CatalogQuery, serialsForLines } from '../catalog'
import { PartnerDirectory } from '../partners'
import {
  type AuthContext,
  POSTING_ENGINE,
  SettingsService,
  idList,
  assertOwnBackDoc,
  ownDocSql,
  textMatchSql,
} from '../platform'
import { PurchaseQuery } from './purchase.query'
import { type PurchaseReturnDoc, purchaseReturnDebtChange, purchaseReturnHandler } from './return.handler'

export interface PurchaseReturnInput {
  purchaseReceiptId?: string | null
  supplierId?: string | null
  warehouseId?: string | null
  lines: {
    purchaseReceiptLineId?: string | null
    productId?: string | null
    qty: string
    returnPrice?: string | null
    note?: string | null
    /** CR-035: Serial/IMEI trả NCC (chi nhánh bật quản lý serial). */
    serials?: string[] | null
  }[]
  /** Chi phí nhập NCC hoàn lại; trống = gợi ý theo tỷ lệ (theo phiếu nhập) / 0 (trả nhanh). */
  refundableCosts?: string | null
  /** NCC trả tiền ngay. */
  supplierPaid?: { amount: string; fundId: string; method?: PaymentMethod } | null
  note?: string | null
}

const detId = (key: string, i: number | string) => {
  const h = createHash('sha256').update(`${key}:${i}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const s = (v: Decimal | string) => toD(v).toString()
const nn = (v?: string | null) => (v === undefined || v === null || v === '' ? null : v)

@Injectable()
export class PurchaseReturnsService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly funds: FundsService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit(): void {
    this.engine.register(purchaseReturnHandler)
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }

  private async receipt(id: string) {
    const r = await this.pool.query(
      `SELECT id, code, branch_id, status, supplier_id, warehouse_id, total_goods::text, discount::text FROM purchase_receipts WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu nhập')
    return r.rows[0] as {
      id: string
      code: string
      branch_id: string
      status: string
      supplier_id: string | null
      warehouse_id: string
      total_goods: string
      discount: string
    }
  }

  private async receiptLines(id: string) {
    return (
      await this.pool.query<{
        id: string
        product_id: string
        base_product_id: string
        conversion_value: string
        qty: string
        qty_returned: string
        line_amount: string
        line_discount: string
        code: string
        name: string
        unit_name: string
        is_serial_tracked: boolean
      }>(
        `SELECT l.id, l.product_id, l.base_product_id, l.conversion_value::text, l.qty::text, l.qty_returned::text,
           l.line_amount::text, l.line_discount::text, p.code, p.full_name AS name, p.unit_name, p.is_serial_tracked
         FROM purchase_receipt_lines l JOIN products p ON p.id = l.product_id WHERE l.receipt_id = $1 ORDER BY l.line_no`,
        [id],
      )
    ).rows
  }

  /** Đơn giá nhập sau giảm giá dòng (giá trả mặc định). */
  private static netPrice(l: { line_amount: string; line_discount: string; qty: string }): Decimal {
    return toD(l.line_amount).minus(l.line_discount).div(l.qty).toDecimalPlaces(4)
  }

  /** Phiếu nhập + SL còn trả được + giá trả gợi ý + chi phí hoàn. */
  async returnable(a: AuthContext, receiptId: string) {
    const r = await this.receipt(receiptId)
    if (r.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu nhập thuộc chi nhánh khác')
    const costs = await this.refundableCostTotal(receiptId)
    return {
      receipt: {
        id: r.id,
        code: r.code,
        status: r.status,
        supplierId: r.supplier_id,
        warehouseId: r.warehouse_id,
      },
      refundableCostTotal: s(costs),
      lines: (await this.receiptLines(receiptId)).map((l) => ({
        purchaseReceiptLineId: l.id,
        productId: l.product_id,
        code: l.code,
        name: l.name,
        unitName: l.unit_name,
        qty: s(l.qty),
        qtyReturned: s(l.qty_returned),
        remaining: s(toD(l.qty).minus(l.qty_returned)),
        returnPrice: s(PurchaseReturnsService.netPrice(l)),
        conversionValue: s(l.conversion_value),
        isSerialTracked: l.is_serial_tracked === true,
      })),
    }
  }

  private async refundableCostTotal(receiptId: string): Promise<Decimal> {
    const r = await this.pool.query<{ v: string }>(
      `SELECT COALESCE(SUM(value), 0)::text AS v FROM purchase_receipt_costs WHERE receipt_id = $1 AND refundable AND is_supplier_expense`,
      [receiptId],
    )
    return toD(r.rows[0]!.v)
  }

  private async refundableCostLeft(receiptId: string): Promise<Decimal> {
    const total = await this.refundableCostTotal(receiptId)
    const r = await this.pool.query<{ v: string }>(
      `SELECT COALESCE(SUM(refundable_costs), 0)::text AS v FROM purchase_returns
        WHERE purchase_receipt_id = $1 AND status = 'COMPLETED'`,
      [receiptId],
    )
    const left = total.minus(r.rows[0]!.v)
    return left.isNegative() ? toD(0) : left
  }

  private async buildDoc(a: AuthContext, key: string, b: PurchaseReturnInput): Promise<PurchaseReturnDoc> {
    this.need(a, 'purchasing.return.create')
    const branchId = a.branchId!
    if (!b.lines?.length) throw new DomainError('VALIDATION_FAILED', 'Chọn hàng trả')
    const rec = b.purchaseReceiptId ? await this.receipt(b.purchaseReceiptId) : null
    if (rec) {
      if (rec.branch_id !== branchId)
        throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu nhập thuộc chi nhánh khác')
      if (rec.status !== 'COMPLETED')
        throw new DomainError('DOC_STATUS_INVALID', `Phiếu nhập ${rec.code} chưa nhập hàng / đã hủy`)
    }
    const supplierId = rec ? rec.supplier_id : (b.supplierId ?? null)
    if (!supplierId) throw new DomainError('VALIDATION_FAILED', 'Chọn nhà cung cấp')
    const supplier = await PartnerDirectory.requireForDocument(this.pool, 'SUPPLIER', supplierId, branchId)
    // CR-044 (thử 100 lần T4): trả nhanh không chọn kho → kho mặc định của chi nhánh.
    const warehouseId =
      b.warehouseId ??
      rec?.warehouse_id ??
      ((
        await this.pool.query<{ id: string }>(
          `SELECT id FROM warehouses WHERE branch_id = $1 AND is_default AND status = 'ACTIVE' LIMIT 1`,
          [branchId],
        )
      ).rows[0]?.id as string | undefined)
    if (!warehouseId) throw new DomainError('VALIDATION_FAILED', 'Chọn kho trả')
    const wh = await this.pool.query(`SELECT branch_id, status FROM warehouses WHERE id = $1`, [warehouseId])
    if (wh.rows[0]?.branch_id !== branchId || wh.rows[0]?.status !== 'ACTIVE')
      throw new DomainError('VALIDATION_FAILED', 'Kho trả không hợp lệ')
    const recLines = rec ? await this.receiptLines(rec.id) : []
    const products = rec
      ? null
      : await CatalogQuery.getProductsForDocument(
          this.pool,
          b.lines.map((x) => x.productId ?? ''),
          branchId,
        )
    const costs = rec
      ? null
      : new Map(
          (
            await StockQuery.branchCost(this.pool, {
              branchId,
              productIds: [...products!.values()].map((p) => p.baseProductId),
            })
          ).map((c) => [c.productId, c.avgCost]),
        )
    const lastPrices = rec
      ? null
      : await PurchaseQuery.lastPurchasePrices(
          this.pool,
          branchId,
          [...products!.values()].map((p) => p.baseProductId),
        )
    const seen = new Set<string>()
    const raw = b.lines.map((x, i) => {
      const q = qty(x.qty)
      if (!q.gt(0)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: số lượng phải > 0`)
      if (rec) {
        const l = recLines.find((y) => y.id === x.purchaseReceiptLineId)
        if (!l)
          throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: không thuộc phiếu nhập ${rec.code}`)
        if (seen.has(l.id)) throw new DomainError('VALIDATION_FAILED', `Dòng ${i + 1}: trùng dòng phiếu nhập`)
        seen.add(l.id)
        const rem = toD(l.qty).minus(l.qty_returned)
        if (q.gt(rem))
          throw new DomainError(
            'RETURN_EXCEEDS_SOLD',
            `${l.code}: chỉ còn trả được ${rem.toString()} ${l.unit_name}`,
            {
              purchaseReceiptLineId: l.id,
              remaining: rem.toString(),
            },
          )
        const net = PurchaseReturnsService.netPrice(l)
        const price = toD(nn(x.returnPrice) ?? net)
        // CR-058 (PRT1): giá trả không vượt giá nhập (sau giảm giá) của dòng phiếu nhập — gõ cao hơn làm méo giá vốn + nợ NCC.
        // Chỉ Chủ cửa hàng được trả giá cao hơn (NCC đền bù) — phần chênh vào điều chỉnh giá vốn như đặc tả.
        if (!a.isOwner && price.gt(net))
          throw new DomainError(
            'VALIDATION_FAILED',
            `${l.code}: giá trả ${s(price)} cao hơn giá nhập ${s(net)} của phiếu ${rec.code}`,
          )
        return {
          productId: l.product_id,
          baseProductId: l.base_product_id,
          conversionValue: l.conversion_value,
          q,
          price,
          receiptLineId: l.id as string | null,
          expect: l.qty_returned as string | null,
          note: x.note ?? null,
        }
      }
      const p = products!.get(x.productId ?? '')!
      if (p.type !== 'GOODS') throw new DomainError('VALIDATION_FAILED', `${p.code}: chỉ trả được hàng hóa`)
      const avg = costs!.get(p.baseProductId) ?? toD(0)
      const avgUnit = avg.times(p.conversionValue).toDecimalPlaces(4)
      const price = toD(nn(x.returnPrice) ?? avgUnit)
      // CR-058 (PRT1): trả không theo phiếu nhập — giá trả không vượt giá vốn hiện tại / giá nhập gần nhất (lấy số lớn hơn).
      const last = toD(lastPrices!.get(p.baseProductId) ?? 0).times(p.conversionValue)
      const cap = last.gt(avgUnit) ? last : avgUnit
      if (!a.isOwner && cap.gt(0) && price.gt(cap))
        throw new DomainError(
          'VALIDATION_FAILED',
          `${p.code}: giá trả ${s(price)} cao hơn giá vốn / giá nhập gần nhất (${s(cap)})`,
        )
      return {
        productId: p.id,
        baseProductId: p.baseProductId,
        conversionValue: s(p.conversionValue),
        q,
        price,
        receiptLineId: null,
        expect: null,
        note: x.note ?? null,
      }
    })
    if (raw.some((r) => r.price.isNegative()))
      throw new DomainError('VALIDATION_FAILED', 'Giá trả không được âm')
    const serials = await this.lineSerials(branchId, warehouseId, raw, b)
    const values = raw.map((r) => money(r.q.times(r.price)))
    const totalReturn = values.reduce<Decimal>((t, v) => t.plus(v), new D(0))
    // Chi phí nhập (trả NCC, có cờ hoàn) gợi ý theo tỷ lệ giá trị trả / giá trị hàng của phiếu nhập.
    let refundable = money(nn(b.refundableCosts) ?? 0)
    if (rec && nn(b.refundableCosts) === null) {
      const base = toD(rec.total_goods).minus(rec.discount)
      const total = await this.refundableCostTotal(rec.id)
      refundable = base.gt(0) ? money(total.times(totalReturn).div(base)) : money(0)
      const left = await this.refundableCostLeft(rec.id)
      if (refundable.gt(left)) refundable = money(left)
    }
    if (refundable.isNegative()) throw new DomainError('VALIDATION_FAILED', 'Chi phí hoàn không được âm')
    // CR-058 (PRT1): chi phí hoàn không vượt phần chi phí được hoàn CÒN LẠI của phiếu nhập (trừ các lần trả trước);
    // trả không theo phiếu nhập thì không có chi phí nào để hoàn.
    if (refundable.gt(0)) {
      const left = rec ? await this.refundableCostLeft(rec.id) : toD(0)
      if (refundable.gt(left))
        throw new DomainError(
          'VALIDATION_FAILED',
          rec
            ? `Chi phí hoàn tối đa còn ${s(money(left))} đ của phiếu ${rec.code}`
            : 'Trả không theo phiếu nhập thì không có chi phí nhập để hoàn',
        )
    }
    const allocCost = allocate(refundable, values)
    let payment: PurchaseReturnDoc['payment'] = null
    const paid = money(b.supplierPaid?.amount ?? 0)
    if (paid.gt(0)) {
      // CR-054: NCC trả lại tiền = phiếu thu quỹ → cần quyền lập phiếu thu + được dùng tài khoản đó.
      if (!a.isOwner && !a.permissions.has('cashbook.receipt.create'))
        throw new DomainError('PERMISSION_DENIED', 'Nhận tiền NCC trả lại cần quyền lập phiếu thu (Sổ quỹ)')
      const f = await this.funds.assertUsable(this.pool, b.supplierPaid!.fundId, branchId, a)
      payment = {
        fundId: f.id,
        method: b.supplierPaid!.method ?? (f.type === 'CASH' ? 'CASH' : 'BANK_TRANSFER'),
        voucherTypeId: await this.funds.systemType(
          this.pool,
          'SUPPLIER_REFUND',
          'Thu tiền NCC trả hàng',
          'IN',
        ),
      }
    }
    return {
      id: key,
      branchId,
      warehouseId,
      receiptId: rec?.id ?? null,
      supplierId,
      supplierName: supplier.name,
      lines: raw.map((r, i) => ({
        lineId: detId(key, i),
        productId: r.productId,
        baseProductId: r.baseProductId,
        conversionValue: s(r.conversionValue),
        qty: s(r.q),
        baseQty: s(qty(r.q.times(r.conversionValue))),
        receiptLineId: r.receiptLineId,
        expectQtyReturned: r.expect === null ? null : s(r.expect),
        returnPrice: s(r.price),
        returnValue: s(values[i]!),
        stockValue: s(values[i]!.plus(allocCost[i]!)),
        note: r.note,
        ...(serials[i] ? { serials: serials[i] } : {}),
      })),
      totalReturn: s(totalReturn),
      refundableCosts: s(refundable),
      supplierPaid: s(paid),
      payment,
      note: b.note ?? null,
      returnedBy: a.userId,
      clientUuid: key,
      createdBy: a.userId,
      source: a.deviceId ? 'pos' : 'web',
    }
  }

  /**
   * CR-035: serial trả NCC — chỉ khi chi nhánh bật. Trả theo phiếu nhập mà bỏ trống serial: serial nhập ở dòng đó còn trong kho
   * trả đúng bằng số lượng trả thì tự điền (như trả hàng bán).
   */
  private async lineSerials(
    branchId: string,
    warehouseId: string,
    raw: { productId: string; conversionValue: string | Decimal; q: Decimal; receiptLineId: string | null }[],
    b: PurchaseReturnInput,
  ): Promise<(string[] | null)[]> {
    if (!(await this.settings.get<boolean>('serial_tracking_enabled', branchId))) return raw.map(() => null)
    const ps = await CatalogQuery.getProductsForDocument(
      this.pool,
      raw.map((r) => r.productId),
      branchId,
    )
    const ins = []
    for (const [i, r] of raw.entries()) {
      const product = ps.get(r.productId)!
      const baseQty = r.q.times(r.conversionValue)
      let given = b.lines[i]?.serials ?? null
      if (!given?.length && r.receiptLineId && product.isSerialTracked) {
        const x = await this.pool.query<{ serial: string }>(
          `SELECT p.serial FROM doc_line_serials d JOIN product_serials p ON p.product_id = d.product_id AND p.serial = d.serial
           WHERE d.doc_type = 'PN' AND d.line_id = $1 AND d.reversed_at IS NULL AND p.status = 'IN_STOCK' AND p.warehouse_id = $2`,
          [r.receiptLineId, warehouseId],
        )
        if (x.rows.length && baseQty.eq(x.rows.length)) given = x.rows.map((y) => y.serial)
      }
      ins.push({ product, baseQty, serials: given })
    }
    return serialsForLines(true, ins)
  }

  async preview(a: AuthContext, b: PurchaseReturnInput) {
    const d = await this.buildDoc(a, '00000000-0000-4000-8000-000000000000', b)
    return {
      lines: d.lines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        returnPrice: l.returnPrice,
        returnValue: l.returnValue,
      })),
      totalReturn: d.totalReturn,
      refundableCosts: d.refundableCosts,
      supplierPaid: d.supplierPaid,
      debtChange: purchaseReturnDebtChange(d).toString(),
    }
  }

  async create(a: AuthContext, key: string, b: PurchaseReturnInput): Promise<PostResult> {
    const done = await this.pool.query<{ response: PostResult | null }>(
      `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND status = 'DONE'`,
      [key],
    )
    if (done.rows[0]?.response) return done.rows[0].response
    const doc = await this.buildDoc(a, key, b)
    return this.engine.post(purchaseReturnHandler, doc, {
      clientUuid: key,
      actorId: a.userId,
      branchId: a.branchId!,
      source: a.deviceId ? 'pos' : 'web',
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
  }

  async cancel(a: AuthContext, key: string, id: string, reason: string, cancelLinkedVouchers = true) {
    this.need(a, 'purchasing.return.cancel')
    const r = await this.pool.query(
      `SELECT branch_id, created_by, returned_by FROM purchase_returns WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu trả hàng nhập')
    if (r.rows[0].branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    assertOwnBackDoc(a, [r.rows[0].created_by, r.rows[0].returned_by], 'phiếu trả hàng nhập') // CR-059
    return this.engine.cancel('THN', id, { clientUuid: key, actorId: a.userId, reason, cancelLinkedVouchers })
  }

  async list(
    a: AuthContext,
    q: {
      from?: string
      to?: string
      status?: string
      q?: string
      supplierId?: string
      /** H10 (KV-061): người tạo, người trả. */
      createdBy?: string
      returnedBy?: string
      cursor?: string
      limit?: number
    },
  ) {
    const limit = Math.min(q.limit ?? 50, 200)
    const r = await this.pool.query(
      `SELECT r.id, r.code, r.status, r.txn_time, r.purchase_receipt_id, pr.code AS receipt_code, r.supplier_id, s.code AS supplier_code,
         s.name AS supplier_name, r.total_return::text, r.refundable_costs::text, r.supplier_paid::text, r.debt_change::text,
         uc.display_name AS created_by_name, ur.display_name AS returned_by_name,
         (SELECT COALESCE(trim_scale(SUM(l.qty)), 0)::text FROM purchase_return_lines l WHERE l.return_id = r.id) AS total_qty,
         (SELECT COUNT(DISTINCT l.product_id)::int FROM purchase_return_lines l WHERE l.return_id = r.id) AS item_count
       FROM purchase_returns r LEFT JOIN purchase_receipts pr ON pr.id = r.purchase_receipt_id LEFT JOIN suppliers s ON s.id = r.supplier_id
       LEFT JOIN users uc ON uc.id = r.created_by LEFT JOIN users ur ON ur.id = r.returned_by
       WHERE r.branch_id = $1
         AND ($2::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $2)
         AND ($3::date IS NULL OR (r.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $3)
         AND ($4::text IS NULL OR r.status = ANY(string_to_array($4, ',')))
         AND ($5::text IS NULL OR ${textMatchSql(['r.code', 's.name', 'pr.code'], '$5')})
         AND ($6::uuid[] IS NULL OR r.supplier_id = ANY($6))
         AND ($7::text IS NULL OR (r.txn_time, r.id) < (split_part($7, '|', 1)::timestamptz, split_part($7, '|', 2)::uuid))
         AND ($9::uuid[] IS NULL OR r.created_by = ANY($9))${ownDocSql(a, ['r.created_by', 'r.returned_by'])}
         AND ($10::uuid[] IS NULL OR r.returned_by = ANY($10))
       ORDER BY r.txn_time DESC, r.id DESC LIMIT $8`,
      [
        a.branchId,
        q.from ?? null,
        q.to ?? null,
        q.status || null,
        q.q || null,
        idList(q.supplierId),
        q.cursor ?? null,
        limit + 1,
        idList(q.createdBy),
        idList(q.returnedBy),
      ],
    )
    const rows = r.rows.slice(0, limit)
    const last = rows[rows.length - 1]
    return {
      items: rows.map((x) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        txnTime: (x.txn_time as Date).toISOString(),
        receipt: x.purchase_receipt_id
          ? { id: x.purchase_receipt_id as string, code: x.receipt_code as string }
          : null,
        supplier: x.supplier_id
          ? { id: x.supplier_id as string, code: x.supplier_code as string, name: x.supplier_name as string }
          : null,
        totalReturn: s(x.total_return),
        refundableCosts: s(x.refundable_costs),
        supplierPaid: s(x.supplier_paid),
        debtChange: s(x.debt_change),
        /** NCC cần trả = giá trị trả + chi phí được hoàn. */
        payable: s(toD(x.total_return).plus(x.refundable_costs)),
        totalQty: x.total_qty as string,
        itemCount: x.item_count as number,
        createdByName: (x.created_by_name as string) ?? null,
        returnedByName: (x.returned_by_name as string) ?? null,
      })),
      nextCursor:
        r.rows.length > limit && last ? `${(last.txn_time as Date).toISOString()}|${last.id}` : null,
    }
  }

  async get(a: AuthContext, id: string) {
    const r = await this.pool.query(
      `SELECT r.*, pr.code AS receipt_code, s.code AS supplier_code, s.name AS supplier_name,
         uc.display_name AS created_by_name, ur.display_name AS returned_by_name, w.name AS warehouse_name
       FROM purchase_returns r LEFT JOIN purchase_receipts pr ON pr.id = r.purchase_receipt_id LEFT JOIN suppliers s ON s.id = r.supplier_id
       LEFT JOIN users uc ON uc.id = r.created_by LEFT JOIN users ur ON ur.id = r.returned_by
       LEFT JOIN warehouses w ON w.id = r.warehouse_id
       WHERE r.id = $1`,
      [id],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu trả hàng nhập')
    if (x.branch_id !== a.branchId && !a.isOwner)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu thuộc chi nhánh khác')
    assertOwnBackDoc(a, [x.created_by, x.returned_by], 'phiếu trả hàng nhập') // CR-059
    const showCost = a.permissions.has('cost.view')
    const lines = await this.pool.query(
      `SELECT l.*, p.code AS pcode, p.full_name, p.unit_name FROM purchase_return_lines l JOIN products p ON p.id = l.product_id
       WHERE l.return_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const vouchers = await CashQuery.docVouchers(this.pool, { docType: 'THN', docId: id })
    const serials = await serialsOfDoc(this.pool, 'THN', id)
    return {
      id,
      code: x.code as string,
      status: x.status as string,
      txnTime: (x.txn_time as Date).toISOString(),
      warehouseId: x.warehouse_id as string,
      receipt: x.purchase_receipt_id
        ? { id: x.purchase_receipt_id as string, code: x.receipt_code as string }
        : null,
      supplier: x.supplier_id
        ? { id: x.supplier_id as string, code: x.supplier_code as string, name: x.supplier_name as string }
        : null,
      totalReturn: s(x.total_return),
      refundableCosts: s(x.refundable_costs),
      supplierPaid: s(x.supplier_paid),
      debtChange: s(x.debt_change),
      branchId: x.branch_id as string,
      warehouseName: (x.warehouse_name as string) ?? null,
      createdByName: (x.created_by_name as string) ?? null,
      returnedByName: (x.returned_by_name as string) ?? null,
      note: (x.note as string) ?? null,
      cancelledAt: x.cancelled_at ? (x.cancelled_at as Date).toISOString() : null,
      cancelReason: (x.cancel_reason as string) ?? null,
      lines: lines.rows.map((l) => ({
        id: l.id as string,
        lineNo: l.line_no as number,
        purchaseReceiptLineId: (l.purchase_receipt_line_id as string) ?? null,
        productId: l.product_id as string,
        productCode: l.pcode as string,
        productName: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.qty),
        returnPrice: s(l.return_price),
        returnValue: s(l.return_value),
        serials: serials.get(l.id as string) ?? null,
        ...(showCost
          ? { unitCost: s(l.unit_cost), valueChange: s(l.value_change), costAdjustment: s(l.cost_adjustment) }
          : {}),
      })),
      vouchers: vouchers.map((v) => ({
        id: v.id,
        code: v.code,
        direction: v.direction,
        amount: v.amount.toString(),
        txnTime: v.txnTime.toISOString(),
        isReversal: !!v.reversesVoucherId,
      })),
    }
  }
}
