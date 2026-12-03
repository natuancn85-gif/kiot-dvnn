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

/** 6 (12 §8): số trên hóa đơn tự khớp — dòng, tổng, thanh toán. */
export const invariant6Invoice: InvariantCheck = {
  id: '6',
  name: 'Hóa đơn: line_amount = làm tròn(giá × SL), chưa thuế + thuế = sau thuế, tổng = Σ dòng + thu khác, thanh toán + nợ = cần trả',
  async run(db) {
    return [
      ...(await rows(
        db,
        '6',
        'Dòng hóa đơn sai làm tròn / tách thuế',
        `SELECT i.code, l.line_no, l.qty::text, l.unit_price::text, l.line_amount::text, l.pre_tax_amount::text,
                l.vat_amount::text, l.gross_amount::text
         FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
         WHERE l.line_amount <> round(l.unit_price * l.qty, 0) OR l.pre_tax_amount + l.vat_amount <> l.gross_amount
            OR l.net_amount <> l.line_amount - l.line_discount - l.allocated_doc_discount`,
      )),
      ...(await rows(
        db,
        '6',
        'Tổng hóa đơn ≠ Σ dòng + thu khác + làm tròn, hoặc thanh toán + nợ ≠ cần trả',
        `SELECT i.code, i.total::text, i.gross_total::text, s.gross::text, i.surcharge_total::text, i.cash_rounding::text,
                i.paid::text, i.debt::text, COALESCE(p.paid, 0)::text AS payments
         FROM invoices i
         JOIN (SELECT invoice_id, SUM(gross_amount) AS gross, SUM(pre_tax_amount) AS pre, SUM(vat_amount) AS vat
               FROM invoice_lines GROUP BY invoice_id) s ON s.invoice_id = i.id
         LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM invoice_payments GROUP BY invoice_id) p ON p.invoice_id = i.id
         LEFT JOIN (SELECT invoice_id, SUM(amount) AS sur FROM invoice_surcharges GROUP BY invoice_id) x ON x.invoice_id = i.id
         WHERE i.gross_total <> s.gross OR i.pre_tax_total <> s.pre OR i.vat_total <> s.vat
            OR i.surcharge_total <> COALESCE(x.sur, 0)
            OR i.total <> s.gross + i.surcharge_total + i.cash_rounding
            OR i.paid <> COALESCE(p.paid, 0) OR i.debt <> GREATEST(i.total - i.paid, 0)`,
      )),
    ]
  },
}

/** 6a: hóa đơn ↔ sổ (kho, quỹ, công nợ) — bản gốc đúng số, đã hủy thì kho có đủ dòng đảo. */
export const invariant6aInvoiceLedger: InvariantCheck = {
  id: '6a',
  name: 'Hóa đơn khớp sổ kho / quỹ / công nợ',
  async run(db) {
    return [
      ...(await rows(
        db,
        '6a',
        'Sổ kho của hóa đơn ≠ SL bán (theo đơn vị cơ bản / thành phần combo), hoặc trạng thái không khớp dòng đảo',
        `WITH want AS (
           SELECT l.invoice_id, SUM(CASE WHEN c.id IS NULL THEN l.base_qty ELSE c.qty_base END) AS q
           FROM invoice_lines l JOIN products p ON p.id = l.product_id
           LEFT JOIN invoice_line_components c ON c.invoice_line_id = l.id
           WHERE p.type <> 'SERVICE' GROUP BY l.invoice_id)
         SELECT i.code, i.status, COALESCE(w.q, 0)::text AS want,
                COALESCE(SUM(m.qty_change) FILTER (WHERE m.reverses_movement_id IS NULL), 0)::text AS posted,
                COALESCE(SUM(m.qty_change) FILTER (WHERE m.reverses_movement_id IS NOT NULL), 0)::text AS reversed
         FROM invoices i LEFT JOIN want w ON w.invoice_id = i.id
         LEFT JOIN stock_movements m ON m.doc_type = 'HD' AND m.doc_id = i.id
         GROUP BY i.id, w.q
         HAVING COALESCE(SUM(m.qty_change) FILTER (WHERE m.reverses_movement_id IS NULL), 0) <> -COALESCE(w.q, 0)
             OR COALESCE(SUM(m.qty_change) FILTER (WHERE m.reverses_movement_id IS NOT NULL), 0)
                <> CASE i.status WHEN 'CANCELLED' THEN COALESCE(w.q, 0) ELSE 0 END`,
      )),
      ...(await rows(
        db,
        '6a',
        'Phiếu thu gốc của hóa đơn ≠ đã trả (trừ voucher — không qua quỹ), hoặc công nợ gốc ≠ cần trả − đã trả',
        `SELECT i.code, i.paid::text, i.total::text,
                COALESCE((SELECT SUM(v.amount) FROM cash_vouchers v
                          WHERE v.source_doc_type = 'HD' AND v.source_doc_id = i.id AND v.reverses_voucher_id IS NULL), 0)::text AS vouchers,
                COALESCE((SELECT SUM(l.amount_change) FROM partner_ledger l
                          WHERE l.doc_type = 'HD' AND l.doc_id = i.id AND l.reverses_entry_id IS NULL), 0)::text AS ledger
         FROM invoices i
         WHERE COALESCE((SELECT SUM(v.amount) FROM cash_vouchers v
                         WHERE v.source_doc_type = 'HD' AND v.source_doc_id = i.id AND v.reverses_voucher_id IS NULL), 0)
               <> i.paid - COALESCE((SELECT SUM(p.amount) FROM invoice_payments p
                                     WHERE p.invoice_id = i.id AND p.fund_id IS NULL), 0)
            OR COALESCE((SELECT SUM(l.amount_change) FROM partner_ledger l
                         WHERE l.doc_type = 'HD' AND l.doc_id = i.id AND l.reverses_entry_id IS NULL), 0)
               <> CASE WHEN i.customer_id IS NULL THEN 0 ELSE i.total - i.paid END`,
      )),
    ]
  },
}

/** 7b (12 §8 mục 7): doanh thu thuần theo chi nhánh-ngày (Bán hàng) = Σ theo hàng-ngày (Hàng hóa). */
export const invariant7bRevenue: InvariantCheck = {
  id: '7b',
  name: 'Doanh thu chưa thuế: tổng hợp chi nhánh = tổng hợp theo hàng',
  async run(db) {
    return rows(
      db,
      '7b',
      'daily_branch_metrics REVENUE_PRE_TAX ≠ Σ daily_product_stats.revenue_pre_tax',
      `WITH b AS (SELECT business_date, branch_id, SUM(amount) AS v FROM daily_branch_metrics
                  WHERE metric = 'REVENUE_PRE_TAX' GROUP BY 1, 2),
            p AS (SELECT business_date, branch_id, SUM(revenue_pre_tax) AS v FROM daily_product_stats GROUP BY 1, 2)
       SELECT COALESCE(b.business_date, p.business_date)::text AS date, COALESCE(b.v, 0)::text AS branch, COALESCE(p.v, 0)::text AS product
       FROM b FULL JOIN p ON p.business_date = b.business_date AND p.branch_id = b.branch_id
       WHERE COALESCE(b.v, 0) <> COALESCE(p.v, 0)`,
    )
  },
}

/**
 * 7c (12 §8 mục 7, phần báo cáo chéo — S17): chỉ số ngày của hóa đơn / phiếu trả = số trên chính chứng từ, đúng ngày:
 * +1 ở ngày gốc (txn_time), −1 ở ngày hủy (cancelled_at) — QĐ-11 = B. Cùng bất biến 7 (tổng hợp ngày = Σ chỉ số theo
 * chứng từ) → báo cáo Cuối ngày / Tổng quan = cộng từ chứng từ.
 */
const TZ = `'Asia/Ho_Chi_Minh'`
const crossCheck = (docSql: string, cnt: string, val: string) => `
  WITH docs AS (${docSql}),
  ev AS (
    SELECT branch_id, (txn_time AT TIME ZONE ${TZ})::date AS d, 1 AS c, v FROM docs
    UNION ALL
    SELECT branch_id, (cancelled_at AT TIME ZONE ${TZ})::date, -1, -v FROM docs WHERE status = 'CANCELLED'),
  e AS (SELECT branch_id, d, SUM(c) AS c, SUM(v) AS v FROM ev GROUP BY 1, 2),
  b AS (SELECT m.branch_id, m.business_date AS d,
               COALESCE(SUM(m.amount) FILTER (WHERE m.metric = '${cnt}'), 0) AS c,
               COALESCE(SUM(m.amount) FILTER (WHERE m.metric = '${val}'), 0) AS v
        FROM posted_doc_metrics m JOIN docs ON docs.doc_type = m.doc_type AND docs.id = m.doc_id
        WHERE m.target = 'BRANCH' AND m.metric IN ('${cnt}', '${val}') GROUP BY 1, 2)
  SELECT COALESCE(e.d, b.d)::text AS date, COALESCE(e.branch_id, b.branch_id) AS branch_id,
         COALESCE(e.c, 0)::text AS docs_count, COALESCE(b.c, 0)::text AS daily_count,
         COALESCE(e.v, 0)::text AS docs_value, COALESCE(b.v, 0)::text AS daily_value
  FROM e FULL JOIN b ON b.branch_id = e.branch_id AND b.d = e.d
  WHERE COALESCE(e.c, 0) <> COALESCE(b.c, 0) OR COALESCE(e.v, 0) <> COALESCE(b.v, 0)`

export const invariant7cCrossReport: InvariantCheck = {
  id: '7c',
  name: 'Tổng hợp ngày chi nhánh = cộng từ hóa đơn / phiếu trả (ngày gốc +, ngày hủy −)',
  async run(db) {
    return [
      ...(await rows(
        db,
        '7c',
        'INVOICE_COUNT / REVENUE_PRE_TAX ≠ cộng từ hóa đơn',
        crossCheck(
          `SELECT i.id, p.doc_type, p.branch_id, p.txn_time, p.cancelled_at, p.status, i.pre_tax_total AS v
           FROM invoices i JOIN posted_documents p ON p.doc_type = i.doc_type AND p.doc_id = i.id`,
          'INVOICE_COUNT',
          'REVENUE_PRE_TAX',
        ),
      )),
      ...(await rows(
        db,
        '7c',
        'RETURN_COUNT / RETURN_VALUE ≠ cộng từ phiếu trả hàng',
        crossCheck(
          `SELECT r.id, p.doc_type, p.branch_id, p.txn_time, p.cancelled_at, p.status,
                  (SELECT COALESCE(SUM(l.refund_pre_tax), 0) FROM sales_return_lines l WHERE l.sales_return_id = r.id) AS v
           FROM sales_returns r JOIN posted_documents p ON p.doc_type = 'TH' AND p.doc_id = r.id`,
          'RETURN_COUNT',
          'RETURN_VALUE',
        ),
      )),
    ]
  },
}

/** 10 (12 §8): SL thành phần trên sổ kho của dòng combo = SL combo × định mức đã đóng băng. */
export const invariant10Combo: InvariantCheck = {
  id: '10',
  name: 'Combo: sổ kho thành phần = SL combo × qty_per_combo đóng băng',
  async run(db) {
    return rows(
      db,
      '10',
      'Thành phần combo trên sổ kho lệch định mức đóng băng',
      `SELECT l.id AS line_id, c.component_product_id, (l.base_qty * c.qty_per_combo)::text AS want, c.qty_base::text,
              COALESCE(SUM(m.qty_change), 0)::text AS posted
       FROM invoice_line_components c JOIN invoice_lines l ON l.id = c.invoice_line_id
       LEFT JOIN stock_movements m ON m.doc_type = 'HD' AND m.doc_line_id = l.id AND m.product_id = c.component_product_id
         AND m.reverses_movement_id IS NULL
       GROUP BY l.id, c.id
       HAVING round(l.base_qty * c.qty_per_combo, 4) <> c.qty_base OR COALESCE(SUM(m.qty_change), 0) <> -c.qty_base`,
    )
  },
}

/**
 * 12 — Chứng từ kho nội bộ (S14, CR-010): giá trị dòng = Σ giá trị sổ kho của dòng (kiểm kho: có dấu; xuất: dương),
 * tổng đầu phiếu = Σ dòng; kiểm kho: lệch dòng đã cân bằng = Σ SL sổ kho của dòng.
 */
export const invariant12InventoryDocs: InvariantCheck = {
  id: '12',
  name: 'Kiểm kho / xuất hủy / xuất dùng nội bộ: giá trị dòng & tổng phiếu khớp sổ kho',
  async run(db) {
    const lines = await rows(
      db,
      '12',
      'Giá trị / số lệch dòng chứng từ kho lệch sổ kho',
      `SELECT 'KK' AS t, l.id, l.diff_qty::text AS qty, l.diff_value::text AS val,
              COALESCE(SUM(m.qty_change), 0)::text AS posted_qty, COALESCE(SUM(m.value_change), 0)::text AS posted_val
       FROM stocktake_lines l JOIN stocktakes k ON k.id = l.stocktake_id AND k.status <> 'DRAFT' AND k.posted_at IS NOT NULL
       LEFT JOIN stock_movements m ON m.doc_type = 'KK' AND m.doc_line_id = l.id AND m.reverses_movement_id IS NULL
       GROUP BY l.id HAVING COALESCE(SUM(m.qty_change), 0) <> l.diff_qty OR COALESCE(SUM(m.value_change), 0) <> l.diff_value
       UNION ALL
       SELECT 'XH', l.id, l.base_qty::text, l.value::text, COALESCE(SUM(m.qty_change), 0)::text, COALESCE(SUM(m.value_change), 0)::text
       FROM disposal_lines l JOIN disposals d ON d.id = l.disposal_id AND d.posted_at IS NOT NULL
       LEFT JOIN stock_movements m ON m.doc_type = 'XH' AND m.doc_line_id = l.id AND m.reverses_movement_id IS NULL
       GROUP BY l.id HAVING COALESCE(SUM(m.qty_change), 0) <> -l.base_qty OR COALESCE(SUM(m.value_change), 0) <> -l.value
       UNION ALL
       SELECT 'XD', l.id, l.base_qty::text, l.value::text, COALESCE(SUM(m.qty_change), 0)::text, COALESCE(SUM(m.value_change), 0)::text
       FROM internal_issue_lines l JOIN internal_issues d ON d.id = l.internal_issue_id AND d.posted_at IS NOT NULL
       LEFT JOIN stock_movements m ON m.doc_type = 'XD' AND m.doc_line_id = l.id AND m.reverses_movement_id IS NULL
       GROUP BY l.id HAVING COALESCE(SUM(m.qty_change), 0) <> -l.base_qty OR COALESCE(SUM(m.value_change), 0) <> -l.value`,
    )
    const heads = await rows(
      db,
      '12',
      'Tổng giá trị đầu phiếu kho lệch Σ dòng',
      `SELECT 'KK' AS t, k.id, k.total_diff_value::text AS total, COALESCE(SUM(l.diff_value), 0)::text AS sum
       FROM stocktakes k LEFT JOIN stocktake_lines l ON l.stocktake_id = k.id WHERE k.posted_at IS NOT NULL
       GROUP BY k.id HAVING k.total_diff_value <> COALESCE(SUM(l.diff_value), 0)
       UNION ALL
       SELECT 'XH', d.id, d.total_value::text, COALESCE(SUM(l.value), 0)::text
       FROM disposals d LEFT JOIN disposal_lines l ON l.disposal_id = d.id WHERE d.posted_at IS NOT NULL
       GROUP BY d.id HAVING d.total_value <> COALESCE(SUM(l.value), 0)
       UNION ALL
       SELECT 'XD', d.id, d.total_value::text, COALESCE(SUM(l.value), 0)::text
       FROM internal_issues d LEFT JOIN internal_issue_lines l ON l.internal_issue_id = d.id WHERE d.posted_at IS NOT NULL
       GROUP BY d.id HAVING d.total_value <> COALESCE(SUM(l.value), 0)`,
    )
    return [...lines, ...heads]
  },
}

/** 13 (Gói 3 — CR-021): điểm khách = Σ sổ điểm; điểm hóa đơn = Σ điểm dòng; sổ điểm gốc của hóa đơn = tích − đổi. */
export const invariant13Points: InvariantCheck = {
  id: '13',
  name: 'Điểm tích lũy khớp sổ điểm',
  async run(db) {
    return [
      ...(await rows(
        db,
        '13',
        'Điểm khách ≠ Σ sổ điểm',
        `SELECT s.customer_id, s.points::text, COALESCE(l.p, 0)::text AS ledger
         FROM customer_stats s LEFT JOIN (SELECT customer_id, SUM(points_change) AS p FROM point_ledger GROUP BY customer_id) l
           ON l.customer_id = s.customer_id
         WHERE s.points <> COALESCE(l.p, 0)`,
      )),
      ...(await rows(
        db,
        '13',
        'Điểm hóa đơn ≠ Σ điểm dòng, hoặc sổ điểm gốc ≠ tích − đổi',
        `SELECT i.code, i.points_earned::text, i.points_used::text
         FROM invoices i
         WHERE i.points_earned <> (SELECT COALESCE(SUM(points_earned), 0) FROM invoice_lines WHERE invoice_id = i.id)
            OR i.points_earned - i.points_used <> COALESCE((SELECT SUM(points_change) FROM point_ledger
                 WHERE doc_type IN ('HD','HDO') AND doc_id = i.id AND reverses_entry_id IS NULL), 0)`,
      )),
    ]
  },
}

/**
 * 14 (Gói 5 — CR-023): phiếu đặt hàng ↔ hóa đơn ↔ sổ quỹ. Cọc đã trừ = Σ thanh toán DEPOSIT của hóa đơn chưa hủy;
 * SL đã giao = Σ SL hóa đơn chưa hủy cùng hàng; phiếu thu cọc gốc = tiền cọc, đã hủy → có phiếu đảo.
 */
export const invariant14Orders: InvariantCheck = {
  id: '14',
  name: 'Phiếu đặt hàng khớp hóa đơn (cọc đã trừ, SL đã giao) và sổ quỹ (phiếu thu cọc)',
  async run(db) {
    return [
      ...(await rows(
        db,
        '14',
        'Cọc đã trừ của phiếu đặt ≠ Σ thanh toán bằng cọc của hóa đơn chưa hủy',
        `SELECT o.code, o.deposit_used::text, COALESCE(x.s, 0)::text AS paid
         FROM orders o LEFT JOIN (
           SELECT i.order_id, SUM(p.amount) AS s FROM invoices i JOIN invoice_payments p ON p.invoice_id = i.id
           WHERE p.method = 'DEPOSIT' AND i.status <> 'CANCELLED' GROUP BY i.order_id) x ON x.order_id = o.id
         WHERE o.deposit_used <> COALESCE(x.s, 0)`,
      )),
      ...(await rows(
        db,
        '14',
        'Thanh toán bằng cọc ở hóa đơn không có phiếu đặt',
        `SELECT i.code FROM invoices i JOIN invoice_payments p ON p.invoice_id = i.id
         WHERE p.method = 'DEPOSIT' AND i.order_id IS NULL`,
      )),
      ...(await rows(
        db,
        '14',
        'SL đã giao của dòng phiếu đặt ≠ Σ SL hóa đơn chưa hủy cùng hàng',
        `SELECT o.code, l.product_id, l.delivered_qty::text, COALESCE(x.q, 0)::text AS invoiced
         FROM order_lines l JOIN orders o ON o.id = l.order_id LEFT JOIN (
           SELECT i.order_id, il.product_id, SUM(il.qty) AS q FROM invoices i JOIN invoice_lines il ON il.invoice_id = i.id
           WHERE i.status <> 'CANCELLED' AND i.order_id IS NOT NULL GROUP BY i.order_id, il.product_id) x
           ON x.order_id = l.order_id AND x.product_id = l.product_id
         WHERE l.delivered_qty <> COALESCE(x.q, 0)`,
      )),
      ...(await rows(
        db,
        '14',
        'Phiếu thu cọc gốc ≠ tiền cọc, hoặc trạng thái phiếu đặt không khớp phiếu đảo',
        `SELECT o.code, o.status, o.deposit::text,
                COALESCE(SUM(v.amount) FILTER (WHERE v.reverses_voucher_id IS NULL), 0)::text AS posted,
                COALESCE(SUM(v.amount) FILTER (WHERE v.reverses_voucher_id IS NOT NULL), 0)::text AS reversed
         FROM orders o LEFT JOIN cash_vouchers v ON v.source_doc_type = 'DH' AND v.source_doc_id = o.id
         GROUP BY o.id
         HAVING COALESCE(SUM(v.amount) FILTER (WHERE v.reverses_voucher_id IS NULL AND v.direction = 'IN'), 0) <> o.deposit
             OR COALESCE(SUM(v.amount) FILTER (WHERE v.reverses_voucher_id IS NOT NULL), 0)
                <> CASE o.status WHEN 'CANCELLED' THEN o.deposit ELSE 0 END`,
      )),
    ]
  },
}

export const docInvariants: InvariantCheck[] = [
  invariant13Points,
  invariant14Orders,
  invariant4aDebtDocs,
  invariant5aCashDocs,
  invariant6Invoice,
  invariant6aInvoiceLedger,
  invariant7bRevenue,
  invariant7cCrossReport,
  invariant10Combo,
  invariant12InventoryDocs,
]
