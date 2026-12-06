/**
 * Gói 5 (CR-023, KV-018, QĐ-06): đặt hàng khách. Lập phiếu đặt (giá tính như hóa đơn — `InvoicesService.quote`), thu cọc
 * (phiếu thu qua bộ ghi sổ), sửa dòng khi chưa giao, hủy (trả cọc — phiếu chi đảo tại ngày hủy), kết thúc, danh sách, chi tiết.
 * Lập hóa đơn từ phiếu đặt: `POST /sales/invoices` kèm `orderId` (tự trừ cọc — xem InvoicesService).
 */
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common'
import { DomainError, type PaymentMethod, type PermissionKey } from '@kiot/contracts'
import { GENERAL_PRICE_BOOK, money, toD } from '@kiot/domain-core'
import type { PostResult, PostingEngine } from '@kiot/posting-engine'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { FundsService } from '../cashbook'
import { CustomerQuery } from '../partners'
import {
  AuditService,
  assertOwnDoc,
  type AuthContext,
  POSTING_ENGINE,
  idList,
  seesOtherStaff,
  textMatchSql,
} from '../platform'
import { InvoicesService, type SaleLineInput, detId, nn, s } from './invoices.service'
import { type OrderDoc, type OrderLine, insertOrderLines, orderHandler } from './order.handler'

export interface OrderInput {
  warehouseId?: string | null
  customerId?: string | null
  priceBookId?: string | null
  soldBy?: string | null
  saleChannelId?: string | null
  expectedAt?: string | null
  receiverName?: string | null
  receiverPhone?: string | null
  deliveryAddress?: string | null
  note?: string | null
  lines: SaleLineInput[]
  discount?: string | null
  discountRatio?: string | null
  /** Tiền cọc (tùy chọn): tiền mặt → quỹ tiền mặt chi nhánh; khác → chọn tài khoản nhận. */
  deposit?: { method: PaymentMethod; amount: string; fundId?: string | null } | null
}

export type OrderState = 'OPEN' | 'DELIVERING' | 'COMPLETED' | 'CANCELLED'

export interface OrderSummaryDto {
  id: string
  code: string
  branchId: string
  status: 'OPEN' | 'COMPLETED' | 'CANCELLED'
  /** Hiển thị: OPEN + đã giao 1 phần → DELIVERING ("Đang giao"). */
  state: OrderState
  txnTime: string
  expectedAt: string | null
  customerId: string | null
  customerName: string | null
  customerCode: string | null
  total: string
  deposit: string
  depositUsed: string
  note: string | null
  createdByName: string | null
  phone: string | null
  invoiceCodes: string | null
  waitDays: number | null
}

export interface OrderDetailDto extends OrderSummaryDto {
  warehouseId: string
  priceBookId: string | null
  saleChannelId: string | null
  soldBy: string
  receiverName: string | null
  receiverPhone: string | null
  deliveryAddress: string | null
  totalGoods: string
  lineDiscountTotal: string
  discount: string
  discountRatio: string | null
  depositMethod: string | null
  updatedAt: string
  lines: {
    id: string
    productId: string
    code: string
    name: string
    unitName: string
    qty: string
    unitPrice: string
    lineAmount: string
    lineDiscount: string
    lineDiscountRatio: string | null
    promotionId: string | null
    deliveredQty: string
    note: string | null
  }[]
  invoices: { id: string; code: string; status: string; txnTime: string; total: string; deposit: string }[]
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v === null ? null : String(v))

@Injectable()
export class OrdersService implements OnModuleInit {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    @Inject(POSTING_ENGINE) private readonly engine: PostingEngine,
    private readonly invoices: InvoicesService,
    private readonly funds: FundsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.engine.register(orderHandler)
  }

  private need(a: AuthContext, ...keys: PermissionKey[]) {
    const missing = keys.filter((k) => !a.permissions.has(k))
    if (missing.length)
      throw new DomainError('PERMISSION_DENIED', 'Bạn không có quyền thực hiện thao tác này', { missing })
  }

  /** Tính phiếu đặt bằng cùng đường tính của hóa đơn (bảng giá, khuyến mại, giảm giá, thuế) — không làm tròn tiền mặt. */
  private async price(a: AuthContext, key: string, b: OrderInput) {
    if ((b.lines ?? []).length > 1000) throw new DomainError('VALIDATION_FAILED', 'Phiếu tối đa 1.000 dòng')
    const seen = new Set<string>()
    for (const l of b.lines ?? []) {
      if (l.promotionId && nn(l.lineDiscountRatio) === '100') continue
      if (seen.has(l.productId))
        throw new DomainError('VALIDATION_FAILED', 'Mỗi hàng chỉ 1 dòng trên phiếu đặt — gộp số lượng')
      seen.add(l.productId)
    }
    const { quote, input } = await this.invoices.quote(
      a,
      {
        customerId: b.customerId ?? null,
        priceBookId: b.priceBookId ?? null,
        lines: b.lines,
        discount: b.discount ?? null,
        discountRatio: b.discountRatio ?? null,
        payments: [],
      },
      false,
    )
    // Dòng tặng khuyến mại trùng hàng đã có → gộp không được (UNIQUE hàng trên phiếu đặt): báo rõ.
    const ids = quote.lines.map((x) => x.productId)
    if (new Set(ids).size !== ids.length)
      throw new DomainError(
        'VALIDATION_FAILED',
        'Hàng tặng khuyến mại trùng hàng đang đặt — bỏ dòng tặng hoặc lập 2 phiếu đặt',
      )
    const lines: OrderLine[] = quote.lines.map((x, i) => ({
      lineId: detId(key, `dh:${i}`),
      productId: x.productId,
      qty: x.qty,
      unitPrice: x.unitPrice,
      lineAmount: x.lineAmount,
      lineDiscount: x.lineDiscount,
      lineDiscountRatio:
        nn(input.lines[i]?.lineDiscount) === null ? nn(input.lines[i]?.lineDiscountRatio) : null,
      promotionId: x.promotionId ?? null,
      note: input.lines[i]?.note ?? null,
    }))
    return {
      lines,
      totals: {
        totalGoods: quote.totalGoods,
        lineDiscountTotal: quote.lineDiscountTotal,
        discount: quote.discount,
        discountRatio: nn(input.discount) === null ? nn(input.discountRatio) : null,
        total: quote.payable,
      },
    }
  }

  async create(a: AuthContext, key: string, b: OrderInput): Promise<PostResult> {
    this.need(a, 'sales.order.create')
    const done = await this.pool.query<{ response: PostResult | null }>(
      `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND doc_type = 'DH' AND status = 'DONE'`,
      [key],
    )
    if (done.rows[0]?.response) return done.rows[0].response
    if (b.soldBy && b.soldBy !== a.userId) this.need(a, 'sales.seller.change')
    const branchId = a.branchId!
    const warehouseId = await this.invoices.defaultWarehouse(branchId, b.warehouseId)
    const customer = b.customerId ? await CustomerQuery.getForSale(this.pool, b.customerId, branchId) : null
    if (customer && customer.status !== 'ACTIVE')
      throw new DomainError('VALIDATION_FAILED', `Khách ${customer.name} đã ngừng hoạt động`)
    const { lines, totals } = await this.price(a, key, b)
    let deposit: OrderDoc['deposit'] = null
    if (b.deposit && toD(nn(b.deposit.amount) ?? '0').gt(0)) {
      const m = b.deposit.method
      if (!['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'].includes(m))
        throw new DomainError('VALIDATION_FAILED', `Không nhận cọc bằng ${m}`)
      let fundId: string
      if (m === 'CASH') fundId = await this.funds.cashFund(this.pool, branchId)
      else {
        if (!b.deposit.fundId) throw new DomainError('VALIDATION_FAILED', `Chọn tài khoản nhận cọc (${m})`)
        fundId = (await this.funds.assertUsable(this.pool, b.deposit.fundId, branchId, a)).id
      }
      deposit = {
        amount: s(money(b.deposit.amount)),
        method: m,
        fundId,
        voucherTypeId: await this.funds.systemType(this.pool, 'ORDER_DEPOSIT', 'Thu tiền cọc đặt hàng', 'IN'),
      }
    }
    const doc: OrderDoc = {
      id: key,
      branchId,
      warehouseId,
      customerId: customer?.id ?? null,
      customerName: customer?.name ?? null,
      priceBookId: b.priceBookId && b.priceBookId !== GENERAL_PRICE_BOOK ? b.priceBookId : null,
      saleChannelId: b.saleChannelId ?? null,
      soldBy: b.soldBy ?? a.userId,
      expectedAt: nn(b.expectedAt),
      receiverName: nn(b.receiverName),
      receiverPhone: nn(b.receiverPhone),
      deliveryAddress: nn(b.deliveryAddress),
      note: nn(b.note),
      lines,
      totals,
      deposit,
      clientUuid: key,
      createdBy: a.userId,
      source: a.deviceId ? 'pos' : 'web',
    }
    return this.engine.post(orderHandler, doc, {
      clientUuid: key,
      actorId: a.userId,
      branchId,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
      source: doc.source,
    })
  }

  /** Sửa phiếu đặt (dòng hàng, giao hàng, ghi chú) khi còn mở và chưa giao — không đổi tiền cọc, cọc không vượt tổng mới. */
  async update(a: AuthContext, id: string, b: OrderInput): Promise<OrderDetailDto> {
    this.need(a, 'sales.order.update')
    const cur = await this.get(a, id)
    if (cur.branchId !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt thuộc chi nhánh khác')
    await this.assertOwn(a, id)
    // CR-044 (T7): kiểm trạng thái trước tiền (sửa phiếu đã hủy từng báo "Tổng tiền mới nhỏ hơn tiền cọc").
    if (cur.status !== 'OPEN')
      throw new DomainError(
        'DOC_STATUS_INVALID',
        `Phiếu đặt ${cur.code} ${cur.status === 'CANCELLED' ? 'đã hủy' : 'đã kết thúc'} — không sửa được`,
      )
    if ((b.customerId ?? null) !== cur.customerId)
      throw new DomainError('VALIDATION_FAILED', 'Không đổi khách của phiếu đặt — hủy và lập phiếu mới')
    const { lines, totals } = await this.price(a, `${id}:${Date.now()}`, b)
    if (toD(cur.deposit).gt(totals.total))
      throw new DomainError('VALIDATION_FAILED', 'Tổng tiền mới nhỏ hơn tiền cọc đã thu')
    await withTx(this.pool, async (tx) => {
      const u = await tx.query(
        `UPDATE orders SET total_goods = $2, line_discount_total = $3, discount = $4, discount_ratio = $5, total = $6,
           price_book_id = $7, expected_at = $8, receiver_name = $9, receiver_phone = CASE WHEN $10::text LIKE '%*%' THEN receiver_phone ELSE $10 END, delivery_address = $11, note = $12,
           updated_by = $13, updated_at = now()
         WHERE id = $1 AND status = 'OPEN' AND deposit_used = 0
           AND NOT EXISTS (SELECT 1 FROM order_lines WHERE order_id = $1 AND delivered_qty > 0)`,
        [
          id,
          totals.totalGoods,
          totals.lineDiscountTotal,
          totals.discount,
          totals.discountRatio,
          totals.total,
          b.priceBookId && b.priceBookId !== GENERAL_PRICE_BOOK ? b.priceBookId : null,
          nn(b.expectedAt),
          nn(b.receiverName),
          nn(b.receiverPhone),
          nn(b.deliveryAddress),
          nn(b.note),
          a.userId,
        ],
      )
      if (!u.rowCount)
        throw new DomainError(
          'DOC_STATUS_INVALID',
          'Phiếu đặt đã giao hàng / kết thúc / hủy — không sửa được',
        )
      await tx.query(`DELETE FROM order_lines WHERE order_id = $1`, [id])
      await insertOrderLines(tx, id, lines)
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'order',
        entityId: id,
        entityCode: cur.code,
        before: { total: cur.total, lines: cur.lines.length },
        after: { total: totals.total, lines: lines.length },
        branchId: cur.branchId,
      })
    })
    return this.get(a, id)
  }

  /** CR-050: sửa / hủy phiếu đặt của nhân viên khác cần quyền "Xem, chỉnh sửa giao dịch của nhân viên khác". */
  private async assertOwn(a: AuthContext, id: string) {
    const r = await this.pool.query<{ created_by: string | null; sold_by: string | null }>(
      `SELECT created_by, sold_by FROM orders WHERE id = $1`,
      [id],
    )
    assertOwnDoc(a, [r.rows[0]?.created_by, r.rows[0]?.sold_by], 'phiếu đặt hàng')
  }

  /** Hủy phiếu đặt: bộ ghi sổ đảo phiếu thu cọc tại ngày hủy (trả lại cọc). Đã có hóa đơn → chặn (onCancelled). */
  async cancel(a: AuthContext, key: string, id: string, reason: string): Promise<PostResult> {
    this.need(a, 'sales.order.cancel')
    const cur = await this.get(a, id)
    if (cur.branchId !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt thuộc chi nhánh khác')
    await this.assertOwn(a, id)
    const done = await this.pool.query<{ response: PostResult | null }>(
      `SELECT response FROM processed_client_events WHERE client_uuid = $1 AND status = 'DONE'`,
      [key],
    )
    if (done.rows[0]?.response) return done.rows[0].response
    if (cur.status !== 'OPEN')
      throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đặt đã kết thúc hoặc đã hủy')
    return this.engine.cancel('DH', id, {
      clientUuid: key,
      actorId: a.userId,
      reason,
      cancelLinkedVouchers: true,
      ...(a.deviceId ? { deviceId: a.deviceId } : {}),
    })
  }

  /** Kết thúc phiếu đặt đã giao một phần (không giao tiếp). Còn cọc chưa trừ → chặn (lập hóa đơn để trừ hết cọc). */
  async finish(a: AuthContext, id: string): Promise<OrderDetailDto> {
    this.need(a, 'sales.order.update')
    const cur = await this.get(a, id)
    if (cur.branchId !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt thuộc chi nhánh khác')
    await withTx(this.pool, async (tx) => {
      const u = await tx.query(
        `UPDATE orders SET status = 'COMPLETED', completed_at = now(), updated_by = $2, updated_at = now()
         WHERE id = $1 AND status = 'OPEN' AND deposit_used = deposit`,
        [id, a.userId],
      )
      if (!u.rowCount) {
        if (cur.status !== 'OPEN')
          throw new DomainError('DOC_STATUS_INVALID', 'Phiếu đặt đã kết thúc hoặc đã hủy')
        throw new DomainError(
          'VALIDATION_FAILED',
          `Còn ${toD(cur.deposit).minus(cur.depositUsed).toString()}đ tiền cọc chưa trừ — lập hóa đơn để trừ cọc, hoặc hủy phiếu đặt nếu chưa giao`,
        )
      }
      await this.audit.write(tx, a, {
        module: 'sales',
        action: 'UPDATE',
        entityType: 'order',
        entityId: id,
        entityCode: cur.code,
        after: { status: 'COMPLETED' },
        branchId: cur.branchId,
      })
    })
    return this.get(a, id)
  }

  private static readonly SELECT = `
    SELECT o.*, c.name AS customer_name, c.code AS customer_code, u.display_name AS created_by_name,
      COALESCE(o.receiver_phone, c.phone) AS contact_phone,
      ((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - (o.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date) AS wait_days,
      EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.delivered_qty > 0) AS delivering,
      (SELECT string_agg(i.code, ', ' ORDER BY i.txn_time) FROM invoices i
        WHERE i.order_id = o.id AND i.status <> 'CANCELLED') AS invoice_codes
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN users u ON u.id = o.created_by`

  private summary(r: Record<string, unknown>): OrderSummaryDto {
    // Chủ dự án 06/12: SĐT khách trên chứng từ không che.
    const tel = (v: unknown) => (v as string | null) ?? null
    const status = r.status as OrderSummaryDto['status']
    return {
      id: r.id as string,
      code: r.code as string,
      branchId: r.branch_id as string,
      status,
      state: status === 'OPEN' && r.delivering ? 'DELIVERING' : status,
      txnTime: iso(r.txn_time)!,
      expectedAt: iso(r.expected_at),
      customerId: (r.customer_id as string | null) ?? null,
      customerName: (r.customer_name as string | null) ?? null,
      customerCode: (r.customer_code as string | null) ?? null,
      total: s(r.total as string),
      deposit: s(r.deposit as string),
      depositUsed: s(r.deposit_used as string),
      note: (r.note as string | null) ?? null,
      createdByName: (r.created_by_name as string | null) ?? null,
      phone: tel(r.contact_phone),
      invoiceCodes: (r.invoice_codes as string | null) ?? null,
      /** H11 (KV-063): số ngày chờ = từ lúc đặt tới nay (phiếu còn xử lý), tính theo ngày giờ VN. */
      waitDays: status === 'OPEN' ? (r.wait_days as number) : null,
    }
  }

  async list(
    a: AuthContext,
    q: {
      status?: string
      q?: string
      from?: string
      to?: string
      customerId?: string
      /** Lọc nhiều điều kiện (như KiotViet): người tạo, người nhận đặt, kênh bán, phương thức cọc — mỗi ô 1 hoặc nhiều giá trị. */
      createdBy?: string
      soldBy?: string
      saleChannelId?: string
      method?: string
      limit?: number
    },
  ): Promise<OrderSummaryDto[]> {
    this.need(a, 'sales.order.view')
    const where = ['o.branch_id = $1']
    const params: unknown[] = [a.branchId]
    const add = (sql: string, v: unknown) => {
      params.push(v)
      where.push(sql.replace('?', `$${params.length}`))
    }
    // H11 (KV-063): chọn nhiều trạng thái (cách dấu phẩy) — ACTIVE = OPEN.
    const parts = (q.status ?? '').split(',').filter(Boolean)
    const conds: string[] = []
    for (const st of new Set(parts)) {
      if (st === 'DELIVERING')
        conds.push(
          `(o.status = 'OPEN' AND EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.delivered_qty > 0))`,
        )
      else if (st === 'OPEN_ONLY')
        conds.push(
          `(o.status = 'OPEN' AND NOT EXISTS (SELECT 1 FROM order_lines l WHERE l.order_id = o.id AND l.delivered_qty > 0))`,
        )
      else if (st === 'ACTIVE' || st === 'OPEN') conds.push(`o.status = 'OPEN'`)
      else if (st === 'COMPLETED' || st === 'CANCELLED') conds.push(`o.status = '${st}'`)
    }
    if (conds.length) where.push(`(${conds.join(' OR ')})`)
    if (q.customerId) add('o.customer_id = ?', q.customerId)
    // Ngày theo giờ Việt Nam, "đến ngày" tính trọn ngày (như các danh sách chứng từ khác).
    if (q.from) add(`(o.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ?::date`, q.from)
    if (q.to) add(`(o.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ?::date`, q.to)
    const createdBy = idList(q.createdBy)
    if (createdBy) add('o.created_by = ANY(?::uuid[])', createdBy)
    const soldBy = idList(q.soldBy)
    if (soldBy) add('o.sold_by = ANY(?::uuid[])', soldBy)
    // CR-050: không có quyền xem giao dịch của nhân viên khác → chỉ phiếu mình lập / mình bán; phiếu đang xử lý (OPEN)
    // vẫn hiện cho mọi người để thu ngân lập hóa đơn giao (sửa / hủy phiếu của người khác vẫn bị chặn).
    if (!seesOtherStaff(a)) {
      params.push(a.userId)
      where.push(`(o.status = 'OPEN' OR o.created_by = $${params.length} OR o.sold_by = $${params.length})`)
    }
    const channels = idList(q.saleChannelId)
    if (channels) add('o.sale_channel_id = ANY(?::uuid[])', channels)
    const methods = idList(q.method)
    if (methods) add('o.deposit_method = ANY(?::text[])', methods)
    if (q.q?.trim()) {
      params.push(q.q.trim())
      where.push(textMatchSql(['o.code', 'c.name', 'c.phone'], `$${params.length}::text`))
    }
    params.push(Math.min(q.limit ?? 200, 500))
    const r = await this.pool.query(
      `${OrdersService.SELECT} WHERE ${where.join(' AND ')} ORDER BY o.txn_time DESC LIMIT $${params.length}`,
      params,
    )
    return r.rows.map((x) => this.summary(x))
  }

  async get(a: AuthContext, id: string): Promise<OrderDetailDto> {
    this.need(a, 'sales.order.view')
    const r = await this.pool.query(`${OrdersService.SELECT} WHERE o.id = $1`, [id])
    const o = r.rows[0] as Record<string, unknown> | undefined
    if (!o) throw new DomainError('NOT_FOUND', 'Không tìm thấy phiếu đặt hàng')
    if (!a.isOwner && o.branch_id !== a.branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Phiếu đặt thuộc chi nhánh khác')
    // CR-061: cùng điều kiện với danh sách — phiếu của người khác chỉ mở được khi đang xử lý (để lập hóa đơn giao).
    if (o.status !== 'OPEN')
      assertOwnDoc(a, [o.created_by as string | null, o.sold_by as string | null], 'phiếu đặt hàng')
    const lines = await this.pool.query(
      `SELECT l.*, p.code, p.full_name, p.unit_name FROM order_lines l JOIN products p ON p.id = l.product_id
       WHERE l.order_id = $1 ORDER BY l.line_no`,
      [id],
    )
    const inv = await this.pool.query(
      `SELECT i.id, i.code, i.status, i.txn_time, i.total::text,
         COALESCE((SELECT SUM(amount) FROM invoice_payments WHERE invoice_id = i.id AND method = 'DEPOSIT'), 0)::text AS dep
       FROM invoices i WHERE i.order_id = $1 ORDER BY i.txn_time`,
      [id],
    )
    return {
      ...this.summary(o),
      warehouseId: o.warehouse_id as string,
      priceBookId: (o.price_book_id as string | null) ?? null,
      saleChannelId: (o.sale_channel_id as string | null) ?? null,
      soldBy: o.sold_by as string,
      receiverName: (o.receiver_name as string | null) ?? null,
      receiverPhone: (o.receiver_phone as string | null) ?? null,
      deliveryAddress: (o.delivery_address as string | null) ?? null,
      totalGoods: s(o.total_goods as string),
      lineDiscountTotal: s(o.line_discount_total as string),
      discount: s(o.discount as string),
      discountRatio: o.discount_ratio === null ? null : s(o.discount_ratio as string),
      depositMethod: (o.deposit_method as string | null) ?? null,
      updatedAt: iso(o.updated_at)!,
      lines: lines.rows.map((l: Record<string, unknown>) => ({
        id: l.id as string,
        productId: l.product_id as string,
        code: l.code as string,
        name: l.full_name as string,
        unitName: l.unit_name as string,
        qty: s(l.qty as string),
        unitPrice: s(l.unit_price as string),
        lineAmount: s(l.line_amount as string),
        lineDiscount: s(l.line_discount as string),
        lineDiscountRatio: l.line_discount_ratio === null ? null : s(l.line_discount_ratio as string),
        promotionId: (l.promotion_id as string | null) ?? null,
        deliveredQty: s(l.delivered_qty as string),
        note: (l.note as string | null) ?? null,
      })),
      invoices: inv.rows.map((x: Record<string, unknown>) => ({
        id: x.id as string,
        code: x.code as string,
        status: x.status as string,
        txnTime: iso(x.txn_time)!,
        total: s(x.total as string),
        deposit: s(x.dep as string),
      })),
    }
  }
}
