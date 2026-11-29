/**
 * Bất biến "chứng từ ↔ sổ" cho chứng từ sổ quỹ / công nợ (S08 — khối prompt: đăng ký bất biến 4, 5 cho PT, PC, CKTT, DCN).
 * 4a: CKTT / DCN khớp sổ công nợ.  5a: PT / PC (gồm chuyển quỹ) khớp sổ quỹ.
 * Chứng từ hoàn thành: đúng 1 dòng sổ gốc, đúng số tiền, không có dòng đảo; đã hủy: mọi dòng gốc có đúng 1 dòng đảo.
 * Module sau (S09 PN, S11 HD…) thêm kiểm tương tự vào đây.
 */
import type { InvariantCheck, InvariantProblem, Queryable } from '@kiot/posting-engine'

const rows = async (
  db: Queryable,
  invariant: string,
  message: string,
  sql: string,
): Promise<InvariantProblem[]> =>
  (await db.query<Record<string, unknown>>(sql)).rows.map((details) => ({ invariant, message, details }))

export const invariant5aCashDocs: InvariantCheck = {
  id: '5a',
  name: 'Phiếu thu/chi tay (kể cả chuyển quỹ) khớp sổ quỹ',
  async run(db) {
    return [
      ...(await rows(
        db,
        '5a',
        'Phiếu thu/chi không có đúng 1 dòng sổ quỹ gốc cùng quỹ, cùng chiều, cùng số tiền',
        `SELECT d.code, d.amount::text, count(v.id) AS n
         FROM cash_docs d
         LEFT JOIN cash_vouchers v ON v.source_doc_id = d.id AND v.reverses_voucher_id IS NULL AND v.fund_id = d.fund_id
           AND v.direction = CASE d.doc_type WHEN 'PT' THEN 'IN' ELSE 'OUT' END AND v.amount = d.amount
         GROUP BY d.id HAVING count(v.id) <> 1`,
      )),
      ...(await rows(
        db,
        '5a',
        'Trạng thái phiếu không khớp phiếu đảo (hoàn thành: không đảo; đã hủy: mọi dòng có 1 dòng đảo)',
        `SELECT d.code, d.status, v.code AS voucher, count(r.id) AS reversals
         FROM cash_docs d
         JOIN cash_vouchers v ON v.source_doc_id = d.id AND v.reverses_voucher_id IS NULL
         LEFT JOIN cash_vouchers r ON r.reverses_voucher_id = v.id
         GROUP BY d.id, v.id
         HAVING count(r.id) <> CASE d.status WHEN 'CANCELLED' THEN 1 ELSE 0 END`,
      )),
    ]
  },
}

export const invariant4aDebtDocs: InvariantCheck = {
  id: '4a',
  name: 'Chiết khấu thanh toán / điều chỉnh công nợ khớp sổ công nợ',
  async run(db) {
    const check = (table: string, expected: string, docType: string) =>
      rows(
        db,
        '4a',
        `${docType}: dòng sổ công nợ gốc ≠ giá trị chứng từ, hoặc trạng thái không khớp dòng đảo`,
        `SELECT d.code, d.status, (${expected})::text AS expected,
                COALESCE(SUM(l.amount_change) FILTER (WHERE l.reverses_entry_id IS NULL), 0)::text AS posted,
                COALESCE(SUM(l.amount_change) FILTER (WHERE l.reverses_entry_id IS NOT NULL), 0)::text AS reversed
         FROM ${table} d
         LEFT JOIN partner_ledger l ON l.doc_type = '${docType}' AND l.doc_id = d.id
           AND l.partner_type = d.partner_type AND l.partner_id = d.partner_id
         GROUP BY d.id
         HAVING COALESCE(SUM(l.amount_change) FILTER (WHERE l.reverses_entry_id IS NULL), 0) <> (${expected})
             OR COALESCE(SUM(l.amount_change) FILTER (WHERE l.reverses_entry_id IS NOT NULL), 0)
                <> CASE d.status WHEN 'CANCELLED' THEN -(${expected}) ELSE 0 END`,
      )
    return [
      ...(await check('payment_discounts', '-d.amount', 'CKTT')),
      ...(await check('debt_adjustments', 'd.delta', 'DCN')),
    ]
  },
}

export const docInvariants: InvariantCheck[] = [invariant4aDebtDocs, invariant5aCashDocs]
