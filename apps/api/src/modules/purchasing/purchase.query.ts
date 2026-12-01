/** Hàm đọc công khai của nhập hàng (S09) cho module khác: giá nhập cuối, lịch sử nhập của NCC. */
import { type Decimal, toD } from '@kiot/domain-core'
import type { Queryable } from '@kiot/posting-engine'

export interface SupplierReceiptRow {
  id: string
  code: string
  txnTime: Date
  status: string
  totalPayable: string
  paid: string
  debt: string
}

export const PurchaseQuery = {
  /**
   * Giá nhập cuối 1 ĐƠN VỊ CƠ BẢN (đơn giá ÷ hệ số) theo hàng × chi nhánh, từ phiếu đã nhập gần nhất
   * (bỏ dòng giá 0 — hàng tặng). Bảng giá nguồn "giá nhập cuối" dùng hàm này (05 C4a [ĐX]).
   */
  async lastPurchasePrices(
    db: Queryable,
    branchId: string,
    baseProductIds: readonly string[],
  ): Promise<Map<string, Decimal>> {
    if (!baseProductIds.length) return new Map()
    const r = await db.query<{ id: string; p: string }>(
      `SELECT DISTINCT ON (l.base_product_id) l.base_product_id AS id, round(l.unit_price / l.conversion_value, 4)::text AS p
       FROM purchase_receipt_lines l JOIN purchase_receipts r ON r.id = l.receipt_id
       WHERE r.branch_id = $1 AND r.status = 'COMPLETED' AND l.base_product_id = ANY($2::uuid[]) AND l.unit_price > 0
       ORDER BY l.base_product_id, r.txn_time DESC, l.line_no DESC`,
      [branchId, baseProductIds],
    )
    return new Map(r.rows.map((x) => [x.id, toD(x.p)]))
  },

  /** Lịch sử nhập hàng của 1 NCC (tab "Lịch sử nhập/trả hàng"), mới nhất trước. */
  async supplierReceipts(db: Queryable, supplierId: string, limit = 100): Promise<SupplierReceiptRow[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT id, code, txn_time, status, total_payable::text, paid::text, debt::text FROM purchase_receipts
       WHERE supplier_id = $1 AND status <> 'DRAFT' ORDER BY txn_time DESC LIMIT $2`,
      [supplierId, limit],
    )
    return r.rows.map((x) => ({
      id: x.id as string,
      code: x.code as string,
      txnTime: x.txn_time as Date,
      status: x.status as string,
      totalPayable: toD(x.total_payable as string).toString(),
      paid: toD(x.paid as string).toString(),
      debt: toD(x.debt as string).toString(),
    }))
  },
}
