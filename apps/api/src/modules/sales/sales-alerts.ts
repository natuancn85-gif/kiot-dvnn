/**
 * CR-057: báo động cho Chủ cửa hàng khi nhân viên giảm giá / bán dưới giá / hoàn thu khác. Gửi sau khi chứng từ đã ghi sổ
 * (ngoài giao dịch); người làm là Chủ cửa hàng thì không báo. Lỗi gửi thông báo không làm hỏng chứng từ.
 */
import { Inject, Injectable } from '@nestjs/common'
import { type Decimal, D, money, toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool } from '../../db.provider'
import { type AuthContext, AuditService, NotificationService } from '../platform'
import type { SaleDoc } from './invoice.handler'

export interface ManualDiscount {
  /** Giảm giá tay trên dòng (không tính dòng khuyến mại). */
  line: Decimal
  /** Giảm giá tay trên cả hóa đơn (không tính khuyến mại hóa đơn). */
  doc: Decimal
  /** Bán dưới giá bảng giá: Σ (giá bảng giá − giá bán) × SL. Hóa đơn giao phiếu đặt giữ giá đã chốt → không tính. */
  priceCut: Decimal
  total: Decimal
}

/** Phần giảm do người bán tự nhập trên hóa đơn (khuyến mại của hệ thống không tính). */
export function manualDiscountOf(d: SaleDoc): ManualDiscount {
  let line = new D(0)
  let priceCut = new D(0)
  for (const l of d.lines) {
    if (l.promotionId) continue
    line = line.plus(l.lineDiscount)
    const cut = toD(l.basePrice).minus(l.unitPrice)
    if (cut.gt(0) && !d.orderId) priceCut = priceCut.plus(money(cut.times(l.qty)))
  }
  const doc = d.promotionId ? new D(0) : toD(d.totals.discount)
  return { line, doc, priceCut, total: line.plus(doc).plus(priceCut) }
}

/** CR-063: số hóa đơn tích điểm trong ngày của 1 khách thì báo Chủ cửa hàng. */
export const POINTS_ALERT_AT = 4

@Injectable()
export class SalesAlerts {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
  ) {}

  /**
   * CR-063: máy bán báo việc "in tạm tính" — in (ghi nhật ký), in rồi xóa giỏ hàng, in rồi lập hóa đơn thấp hơn số đã in
   * (hai việc sau báo Chủ cửa hàng: thu tiền theo phiếu tạm tính rồi không lập / lập thiếu hóa đơn).
   */
  async posEvent(
    a: AuthContext,
    b: {
      id: string
      kind: 'PROVISIONAL_PRINT' | 'CART_DISCARDED' | 'PAID_LESS'
      total: string
      finalTotal?: string | null
      invoiceCode?: string | null
      lines?: { code: string; name: string; qty: string }[]
    },
  ): Promise<void> {
    const total = money(b.total).toString()
    const final = b.finalTotal ? money(b.finalTotal).toString() : null
    await this.audit.write(this.pool, a, {
      module: 'sales',
      action: b.kind === 'PROVISIONAL_PRINT' ? 'PRINT' : b.kind === 'CART_DISCARDED' ? 'DELETE' : 'UPDATE',
      entityType: 'pos_cart',
      entityId: b.id,
      entityCode: b.invoiceCode ?? 'Tạm tính',
      after: {
        provisionalTotal: total,
        ...(final !== null ? { invoiceTotal: final } : {}),
        items: (b.lines ?? []).map((l) => `${l.code} ${l.name} × ${l.qty}`).join('; '),
      },
    })
    if (b.kind === 'PROVISIONAL_PRINT' || a.isOwner) return
    await this.notify
      .ownerAlert(this.pool, {
        kind: b.kind,
        branchId: a.branchId!,
        actorId: a.userId,
        docType: b.kind === 'PAID_LESS' ? 'HD' : 'CART',
        docId: b.id,
        code: b.invoiceCode ?? '',
        summary:
          b.kind === 'PAID_LESS'
            ? `đã in tạm tính ${total}đ nhưng hóa đơn chỉ ${final ?? '?'}đ`
            : `đã in tạm tính ${total}đ (${(b.lines ?? []).length} mặt hàng) rồi bỏ giỏ hàng, không lập hóa đơn`,
      })
      .catch(() => undefined)
  }

  /**
   * CR-063: 1 khách được tích điểm tới hóa đơn thứ `POINTS_ALERT_AT` trong ngày ở chi nhánh → báo Chủ cửa hàng (thu ngân gắn
   * tài khoản khách của mình / người quen vào hóa đơn khách lẻ để gom điểm). Mỗi khách mỗi ngày báo 1 lần.
   */
  async points(actorId: string, doc: SaleDoc): Promise<void> {
    try {
      if (!doc.customerId || !toD(doc.pointsEarned ?? '0').gt(0)) return
      const r = await this.pool.query<{ n: number; day: string; actor_owner: boolean }>(
        `SELECT count(*)::int AS n, to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
                COALESCE((SELECT is_owner FROM users WHERE id = $3), false) AS actor_owner
         FROM invoices i
         WHERE i.customer_id = $1 AND i.branch_id = $2 AND i.status = 'COMPLETED' AND i.points_earned > 0
           AND (i.txn_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
        [doc.customerId, doc.branchId, actorId],
      )
      const x = r.rows[0]
      if (!x || x.actor_owner || x.n !== POINTS_ALERT_AT) return
      await this.notify.ownerAlert(this.pool, {
        kind: 'POINTS_MANY',
        branchId: doc.branchId,
        actorId,
        docType: 'CUSTOMER',
        docId: `${doc.customerId}:${x.day}`,
        code: doc.customerName ?? '',
        summary: `khách này đã được tích điểm ${x.n} hóa đơn trong hôm nay — kiểm tra có gắn khách vào hóa đơn của khách lẻ để gom điểm không`,
      })
    } catch {
      // cảnh báo là phụ
    }
  }

  /** Gửi 1 thông báo cho mọi Chủ cửa hàng (người làm là Chủ cửa hàng thì thôi). */
  async send(
    template: string,
    branchId: string,
    actorId: string,
    data: Record<string, unknown>,
  ): Promise<void> {
    try {
      const u = await this.pool.query<{ id: string; is_owner: boolean; display_name: string | null }>(
        `SELECT id, is_owner, display_name FROM users
         WHERE (is_owner AND deleted_at IS NULL AND status = 'ACTIVE') OR id = $1`,
        [actorId],
      )
      const actor = u.rows.find((x) => x.id === actorId)
      if (actor?.is_owner) return
      const owners = u.rows.filter((x) => x.is_owner).map((x) => x.id)
      if (!owners.length) return
      await this.notify.send(this.pool, {
        template,
        branchId,
        userIds: owners,
        data: { ...data, by: actor?.display_name ?? null },
      })
    } catch {
      // thông báo là phụ — không làm hỏng chứng từ đã ghi
    }
  }

  /** Hóa đơn có giảm giá tay / bán dưới giá → báo Chủ cửa hàng. */
  async discount(
    actorId: string,
    doc: SaleDoc,
    r: { code: string; docId: string },
    offline = false,
  ): Promise<void> {
    await this.points(actorId, doc)
    const m = manualDiscountOf(doc)
    if (!m.total.gt(0)) return
    await this.send('sales.discount_given', doc.branchId, actorId, {
      code: r.code,
      invoiceId: r.docId,
      customerName: doc.customerName,
      lineDiscount: m.line.toString(),
      docDiscount: m.doc.toString(),
      priceCut: m.priceCut.toString(),
      total: m.total.toString(),
      payable: doc.totals.payable,
      offline,
    })
  }

  /** Phiếu trả có hoàn thu khác → báo Chủ cửa hàng. */
  async surchargeRefund(
    actorId: string,
    branchId: string,
    d: {
      code: string
      returnId: string
      invoiceCode: string | null
      amount: string
      customerName: string | null
    },
  ): Promise<void> {
    await this.send('sales.surcharge_refunded', branchId, actorId, d)
  }
}
