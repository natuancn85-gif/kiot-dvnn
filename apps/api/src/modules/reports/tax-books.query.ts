/**
 * CR-037: số liệu gốc cho sổ sách kế toán hộ kinh doanh + tờ khai thuế (module accounting dùng qua reports/index.ts).
 * Module reports là ngoại lệ được đọc bảng tổng hợp ngày / sổ quỹ (chỉ SELECT — hợp đồng mục 2, 4.3).
 *
 * - Doanh thu tính thuế = Σ thành tiền gồm thuế của hàng bán − hàng trả (gross − return_pre_tax − return_vat) theo
 *   `daily_product_stats` + thu khác của hóa đơn (SURCHARGE). QĐ-11 = B: hủy ghi âm ở ngày hủy → cộng sổ = báo cáo theo ngày.
 * - Giá vốn = cogs − return_cogs (chỉ khi người xem có cost.view — accounting kiểm).
 * - Sổ tiền: phiếu thu / chi (`cash_vouchers`) theo loại quỹ; phiếu hủy là dòng đảo mang giờ hủy (ghi âm cùng cột).
 */
import { Inject, Injectable } from '@nestjs/common'
import { DB_POOL, type DbPool } from '../../db.provider'

export interface RevenueByCategoryRow {
  date: string
  categoryId: string | null
  /** Doanh thu gồm thuế, đã trừ hàng trả. */
  revenue: string
  cogs: string
}
export interface CashBookLine {
  date: string
  txnTime: string
  code: string
  direction: 'IN' | 'OUT'
  /** Âm = dòng đảo của phiếu đã hủy. */
  amount: string
  typeName: string
  partnerName: string | null
  fundName: string
  sourceDocCode: string
  note: string | null
  reversal: boolean
}
export interface ExpenseLine {
  date: string
  code: string
  typeName: string
  amount: string
  partnerName: string | null
  note: string | null
}

const FUND_TYPES = { CASH: ['CASH'], BANK: ['BANK', 'WALLET'] } as const

@Injectable()
export class TaxBooksQuery {
  constructor(@Inject(DB_POOL) private readonly pool: DbPool) {}

  /** Doanh thu + giá vốn theo ngày × nhóm hàng của 1 chi nhánh (đã gộp hàng trả, hủy). */
  async revenueByDayCategory(branchId: string, from: string, to: string): Promise<RevenueByCategoryRow[]> {
    const r = await this.pool.query<{ d: string; c: string | null; rev: string; cogs: string }>(
      `SELECT s.business_date::text AS d, p.category_id AS c,
              SUM(s.gross_amount - s.return_pre_tax - s.return_vat)::text AS rev,
              SUM(s.cogs - s.return_cogs)::text AS cogs
       FROM daily_product_stats s JOIN products p ON p.id = s.product_id
       WHERE s.branch_id = $1 AND s.business_date BETWEEN $2 AND $3
       GROUP BY 1, 2 ORDER BY 1`,
      [branchId, from, to],
    )
    return r.rows.map((x) => ({ date: x.d, categoryId: x.c, revenue: x.rev, cogs: x.cogs }))
  }

  /** Thu khác của hóa đơn (phụ thu) theo ngày — là doanh thu tính thuế. */
  async surchargeByDay(
    branchId: string,
    from: string,
    to: string,
  ): Promise<{ date: string; amount: string }[]> {
    const r = await this.pool.query<{ d: string; v: string }>(
      `SELECT business_date::text AS d, SUM(amount)::text AS v FROM daily_branch_metrics
       WHERE branch_id = $1 AND business_date BETWEEN $2 AND $3 AND metric = 'SURCHARGE' GROUP BY 1 ORDER BY 1`,
      [branchId, from, to],
    )
    return r.rows.map((x) => ({ date: x.d, amount: x.v }))
  }

  /** Chi phí hạch toán vào kết quả kinh doanh (phiếu chi có đánh dấu), từng phiếu — dòng đảo ghi âm. */
  async expenses(branchId: string, from: string, to: string): Promise<ExpenseLine[]> {
    const r = await this.pool.query<Record<string, string | null>>(
      `SELECT v.business_date::text AS d, v.code, t.name AS type_name,
              (CASE WHEN v.reverses_voucher_id IS NULL THEN v.amount ELSE -v.amount END)::text AS amount,
              v.payer_payee_name AS partner, v.note
       FROM cash_vouchers v JOIN cash_voucher_types t ON t.id = v.voucher_type_id
       WHERE v.branch_id = $1 AND v.business_date BETWEEN $2 AND $3 AND v.business_result AND v.direction = 'OUT'
       ORDER BY v.txn_time, v.seq`,
      [branchId, from, to],
    )
    return r.rows.map((x) => ({
      date: x.d!,
      code: x.code!,
      typeName: x.type_name!,
      amount: x.amount!,
      partnerName: x.partner ?? null,
      note: x.note ?? null,
    }))
  }

  /** Sổ tiền: số dư đầu kỳ + phiếu thu / chi trong kỳ của quỹ tiền mặt (CASH) hoặc tài khoản ngân hàng / ví (BANK). */
  async cashBook(
    branchId: string,
    from: string,
    to: string,
    kind: 'CASH' | 'BANK',
  ): Promise<{ opening: string; lines: CashBookLine[] }> {
    const types = [...FUND_TYPES[kind]]
    const signed = `CASE WHEN v.direction = 'IN' THEN 1 ELSE -1 END * CASE WHEN v.reverses_voucher_id IS NULL THEN v.amount ELSE -v.amount END`
    const op = await this.pool.query<{ v: string | null }>(
      `SELECT SUM(${signed})::text AS v FROM cash_vouchers v JOIN cash_funds f ON f.id = v.fund_id
       WHERE v.branch_id = $1 AND f.type = ANY($2) AND v.business_date < $3`,
      [branchId, types, from],
    )
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT v.business_date::text AS d, v.txn_time, v.code, v.direction,
              (CASE WHEN v.reverses_voucher_id IS NULL THEN v.amount ELSE -v.amount END)::text AS amount,
              t.name AS type_name, v.payer_payee_name AS partner, f.name AS fund_name, v.source_doc_code, v.note,
              v.reverses_voucher_id IS NOT NULL AS reversal
       FROM cash_vouchers v JOIN cash_funds f ON f.id = v.fund_id JOIN cash_voucher_types t ON t.id = v.voucher_type_id
       WHERE v.branch_id = $1 AND f.type = ANY($2) AND v.business_date BETWEEN $3 AND $4
       ORDER BY v.txn_time, v.seq LIMIT 20000`,
      [branchId, types, from, to],
    )
    return {
      opening: op.rows[0]?.v ?? '0',
      lines: r.rows.map((x) => ({
        date: x.d as string,
        txnTime: (x.txn_time as Date).toISOString(),
        code: x.code as string,
        direction: x.direction as 'IN' | 'OUT',
        amount: x.amount as string,
        typeName: x.type_name as string,
        partnerName: (x.partner as string) ?? null,
        fundName: x.fund_name as string,
        sourceDocCode: x.source_doc_code as string,
        note: (x.note as string) ?? null,
        reversal: x.reversal as boolean,
      })),
    }
  }
}
