/**
 * CR-057: báo động cho Chủ cửa hàng khi nhân viên giảm giá / bán dưới giá / hoàn thu khác. Gửi sau khi chứng từ đã ghi sổ
 * (ngoài giao dịch); người làm là Chủ cửa hàng thì không báo. Lỗi gửi thông báo không làm hỏng chứng từ.
 */
import { Inject, Injectable } from '@nestjs/common'
import { type Decimal, D, money, toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool } from '../../db.provider'
import { NotificationService } from '../platform'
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

@Injectable()
export class SalesAlerts {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly notify: NotificationService,
  ) {}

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
