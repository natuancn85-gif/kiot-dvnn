/**
 * Đọc khuyến mại / voucher cho module khác (sales) — chỉ SELECT. Khuyến mại tính bằng `applyPromotions` (domain-core) ở cả máy
 * bán và máy chủ.
 */
import { DomainError } from '@kiot/contracts'
import { type Decimal, type Promotion, toD } from '@kiot/domain-core'
import type { DbClient, DbPool } from '../../db.provider'

type Db = DbPool | DbClient

export const toPromotion = (r: Record<string, unknown>): Promotion => ({
  id: r.id as string,
  code: r.code as string,
  name: r.name as string,
  kind: r.kind as Promotion['kind'],
  status: r.status as Promotion['status'],
  startAt: r.start_at ? (r.start_at as Date).toISOString() : null,
  endAt: r.end_at ? (r.end_at as Date).toISOString() : null,
  branchIds: (r.branch_ids as string[] | null) ?? null,
  customerGroupIds: (r.customer_group_ids as string[] | null) ?? null,
  rules: (r.rules as Promotion['rules']) ?? {},
})

export interface VoucherForSale {
  id: string
  code: string
  value: Decimal
  minInvoiceTotal: Decimal
  campaignName: string
}

export const PromotionQuery = {
  /** Mọi chương trình đang bật (máy chủ lọc tiếp bằng activePromotions theo giờ / chi nhánh / nhóm khách). */
  async enabled(db: Db): Promise<Promotion[]> {
    const r = await db.query(`SELECT * FROM promotions WHERE status = 'ACTIVE' ORDER BY code`)
    return r.rows.map(toPromotion)
  },

  /** CR-063: chương trình theo id (kể cả đã tắt / hết hạn) — tính lại quà tặng của hóa đơn cũ khi trả hàng. */
  async byIds(db: Db, ids: string[]): Promise<Promotion[]> {
    if (!ids.length) return []
    const r = await db.query(`SELECT * FROM promotions WHERE id = ANY($1::uuid[]) ORDER BY code`, [ids])
    return r.rows.map(toPromotion)
  },

  /** Kiểm mã voucher dùng được ở chi nhánh lúc này (chưa khóa — khóa bằng UPDATE có điều kiện khi ghi hóa đơn). */
  async voucherForSale(
    db: Db,
    code: string,
    branchId: string,
    now: Date,
    /** Sửa hóa đơn: voucher đang dùng ở chính bản cũ vẫn hợp lệ (bản cũ hủy trước trong cùng giao dịch). */
    usedByInvoiceId?: string | null,
  ): Promise<VoucherForSale> {
    const r = await db.query(
      `SELECT v.id, v.code, v.status, v.used_invoice_id, c.value::text, c.min_invoice_total::text AS min, c.name, c.status AS cst,
              c.start_at, c.end_at, c.branch_ids
       FROM vouchers v JOIN voucher_campaigns c ON c.id = v.campaign_id WHERE upper(v.code) = upper($1)`,
      [code.trim()],
    )
    const v = r.rows[0]
    if (!v) throw new DomainError('VOUCHER_INVALID', `Không có voucher ${code}`)
    const reuse = v.status === 'USED' && !!usedByInvoiceId && v.used_invoice_id === usedByInvoiceId
    if (v.status === 'USED' && !reuse) throw new DomainError('VOUCHER_INVALID', `Voucher ${v.code} đã dùng`)
    if ((v.status !== 'ISSUED' && !reuse) || v.cst !== 'ACTIVE')
      throw new DomainError('VOUCHER_INVALID', `Voucher ${v.code} đã bị hủy / ngừng`)
    if ((v.start_at && (v.start_at as Date) > now) || (v.end_at && (v.end_at as Date) < now))
      throw new DomainError('VOUCHER_INVALID', `Voucher ${v.code} chưa đến hạn hoặc đã hết hạn`)
    const br = v.branch_ids as string[] | null
    if (br?.length && !br.includes(branchId))
      throw new DomainError('VOUCHER_INVALID', `Voucher ${v.code} không dùng được ở chi nhánh này`)
    return {
      id: v.id as string,
      code: v.code as string,
      value: toD(v.value as string),
      minInvoiceTotal: toD(v.min as string),
      campaignName: v.name as string,
    }
  },
}
