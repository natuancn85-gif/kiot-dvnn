/**
 * Báo cáo lát 2 (S17; đặc tả 10 H1; 12 §7): Tổng quan, Cuối ngày, Chứng từ đã hủy, Bán hàng (tối thiểu).
 *
 * - Chỉ đọc. Module `reports` là ngoại lệ được đọc thẳng bảng sổ / tổng hợp ngày (hợp đồng mục 2, 4.3).
 * - Số tổng đọc từ bảng tổng hợp ngày (`daily_branch_metrics`, `daily_product_stats`); danh sách chứng từ đọc từ
 *   `posted_doc_metrics` + `posted_documents` (cùng nguồn với tổng hợp ngày → cộng danh sách = số tổng).
 * - QĐ-11 = B: chứng từ bị hủy vẫn tính ở ngày gốc; ngày hủy ghi số âm (dòng đảo có `reverses_id`, giờ = `cancelled_at`).
 * - Doanh thu thuần = Σ pre_tax bán − Σ pre_tax hàng trả (12 §1.3). Giá vốn / lợi nhuận chỉ khi có cost.view.
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import { type Decimal, D, businessDate, roundMoney, toD } from '@kiot/domain-core'
import { DB_POOL, type DbPool } from '../../db.provider'
import {
  type AuthContext,
  PermissionService,
  decodeCursor,
  pageLimit,
  textMatchSql,
  toPage,
} from '../platform'
import { productMatchSql } from '../catalog'
import { type ReportScope, resolveScope } from './scope'

const TZ = `'Asia/Ho_Chi_Minh'`
const DAY = /^\d{4}-\d{2}-\d{2}$/
const s = (v: Decimal) => v.toString()
const n = (v: unknown) => toD((v as string | null) ?? '0')

export interface PeriodSummary {
  /** Doanh thu bán (chưa thuế, sau giảm giá). */
  revenue: string
  /** Giá trị hàng trả (chưa thuế). */
  returnValue: string
  netRevenue: string
  invoiceCount: string
  returnCount: string
  cancelledCount: string
  discount: string
  surcharge: string
  /** Chỉ khi có quyền cost.view. */
  cogs?: string
  grossProfit?: string
}

function addDays(d: string, k: number): string {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + k)
  return t.toISOString().slice(0, 10)
}
/** Lọc hàng cho báo cáo: từ khóa (như ô tìm hàng — CR-031) + nhóm hàng gồm nhóm con. Thêm tham số vào `params`. */
function productFilter(params: unknown[], q?: string, categoryId?: string): string {
  const out: string[] = []
  if (q?.trim()) {
    params.push(q.trim())
    out.push(productMatchSql('p', `$${params.length}`))
  }
  if (categoryId) {
    params.push(categoryId)
    out.push(`p.category_id IN (WITH RECURSIVE c AS (SELECT id FROM categories WHERE id = $${params.length}::uuid
       UNION ALL SELECT k.id FROM categories k JOIN c ON k.parent_id = c.id) SELECT id FROM c)`)
  }
  return out.map((x) => ` AND ${x}`).join('')
}

/** Khách thuộc nhóm khách (KV-067 — lọc nhóm ở báo cáo). */
const CUSTOMER_IN_GROUP = (param: string) =>
  `SELECT gm.customer_id::text FROM customer_group_members gm WHERE gm.group_id = ${param}::uuid AND NOT gm.removed`

function checkDay(d: string | undefined, name: string): string {
  if (d === undefined) return businessDate(new Date())
  if (!DAY.test(d) || Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()))
    throw new DomainError('VALIDATION_FAILED', `${name} sai dạng`)
  return d
}

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly perms: PermissionService,
  ) {}

  scope(a: AuthContext, perm: string, branchIds?: string): Promise<ReportScope> {
    return resolveScope(this.pool, this.perms, a, perm, branchIds)
  }

  /**
   * CR-059: quyền "xem giao dịch bán hàng của nhân viên khác" xét ở TỪNG chi nhánh của báo cáo (không lấy theo chi nhánh đang
   * làm) — thiếu ở 1 chi nhánh thì báo cáo chỉ gồm số liệu của mình.
   */
  async seesOtherStaff(a: AuthContext, sc: ReportScope): Promise<boolean> {
    if (a.isOwner) return true
    for (const b of sc.branchIds) {
      const perms =
        b === a.branchId
          ? a.permissions
          : (await this.perms.branchAccess(this.pool, a.userId, b, false)).permissions
      if (!perms.has('sales.other_staff.view')) return false
    }
    return true
  }

  /** S18: còn yêu cầu tính lại giá vốn chạy nền ở chi nhánh trong phạm vi → giá vốn / lợi nhuận có thể chưa cuối cùng. */
  private async recalculating(sc: ReportScope): Promise<boolean> {
    const r = await this.pool.query(`SELECT 1 FROM cost_recalc_queue WHERE branch_id = ANY($1) LIMIT 1`, [
      sc.branchIds,
    ])
    return !!r.rowCount
  }

  // ───────────────────────── tổng hợp kỳ ─────────────────────────
  async summary(sc: ReportScope, from: string, to: string): Promise<PeriodSummary> {
    const r = await this.pool.query<{ metric: string; v: string }>(
      `SELECT metric, SUM(amount)::text AS v FROM daily_branch_metrics
       WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3 GROUP BY metric`,
      [sc.branchIds, from, to],
    )
    const m = new Map(r.rows.map((x) => [x.metric, toD(x.v)]))
    const g = (k: string) => m.get(k) ?? new D(0)
    const revenue = g('REVENUE_PRE_TAX')
    const ret = g('RETURN_VALUE')
    const net = revenue.minus(ret)
    const out: PeriodSummary = {
      revenue: s(revenue),
      returnValue: s(ret),
      netRevenue: s(net),
      invoiceCount: s(g('INVOICE_COUNT')),
      returnCount: s(g('RETURN_COUNT')),
      cancelledCount: s(g('CANCELLED_COUNT')),
      discount: s(g('DISCOUNT')),
      surcharge: s(g('SURCHARGE')),
    }
    if (sc.cost) {
      const c = await this.pool.query<{ v: string | null }>(
        `SELECT (SUM(cogs) - SUM(return_cogs))::text AS v FROM daily_product_stats
         WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3`,
        [sc.branchIds, from, to],
      )
      const cogs = n(c.rows[0]?.v)
      out.cogs = s(cogs)
      out.grossProfit = s(net.minus(cogs))
    }
    return out
  }

  // ───────────────────────── Tổng quan ─────────────────────────
  async dashboard(sc: ReportScope, date?: string, pick?: { from?: string; to?: string }) {
    const d = checkDay(date, 'date')
    const y = addDays(d, -1)
    const monthStart = `${d.slice(0, 8)}01`
    // CR-043: khoảng ngày chọn trên trang (from–to). Không gửi → tháng này đến hôm nay, so với tháng trước như cũ.
    const custom = !!(pick?.from || pick?.to)
    const rFrom = custom ? checkDay(pick?.from ?? pick?.to, 'from') : monthStart
    const rTo = custom ? checkDay(pick?.to ?? pick?.from, 'to') : d
    if (rFrom > rTo) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
    // Cả 2 mốc là 00:00 UTC nên hiệu chia hết cho 1 ngày.
    const len = (Date.parse(`${rTo}T00:00:00Z`) - Date.parse(`${rFrom}T00:00:00Z`)) / 86_400_000 + 1
    if (len > 366) throw new DomainError('VALIDATION_FAILED', 'Khoảng ngày tối đa 366 ngày')
    const pTo = addDays(rFrom, -1)
    const pFrom = custom ? addDays(rFrom, -len) : `${pTo.slice(0, 8)}01`
    const [today, yesterday, month, prevPeriod] = await Promise.all([
      this.summary(sc, d, d),
      this.summary(sc, y, y),
      this.summary(sc, rFrom, rTo),
      custom ? this.summary(sc, pFrom, pTo) : Promise.resolve(null),
    ])
    const hourly = await this.pool.query<{
      h: number
      rev: string | null
      ret: string | null
      cnt: string | null
    }>(
      `SELECT EXTRACT(HOUR FROM (CASE WHEN m.reverses_id IS NULL THEN p.txn_time ELSE p.cancelled_at END) AT TIME ZONE ${TZ})::int AS h,
              SUM(m.amount) FILTER (WHERE m.metric = 'REVENUE_PRE_TAX')::text AS rev,
              SUM(m.amount) FILTER (WHERE m.metric = 'RETURN_VALUE')::text AS ret,
              SUM(m.amount) FILTER (WHERE m.metric = 'INVOICE_COUNT')::text AS cnt
       FROM posted_doc_metrics m JOIN posted_documents p ON p.doc_type = m.doc_type AND p.doc_id = m.doc_id
       WHERE m.target = 'BRANCH' AND m.branch_id = ANY($1) AND m.business_date BETWEEN $2 AND $3
         AND m.metric IN ('REVENUE_PRE_TAX', 'RETURN_VALUE', 'INVOICE_COUNT')
       GROUP BY 1 ORDER BY 1`,
      [sc.branchIds, custom ? rFrom : d, custom ? rTo : d],
    )
    const daily = await this.pool.query<{ d: string; rev: string | null; ret: string | null }>(
      `SELECT business_date::text AS d,
              SUM(amount) FILTER (WHERE metric = 'REVENUE_PRE_TAX')::text AS rev,
              SUM(amount) FILTER (WHERE metric = 'RETURN_VALUE')::text AS ret
       FROM daily_branch_metrics WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3
       GROUP BY 1 ORDER BY 1`,
      [sc.branchIds, rFrom, rTo],
    )
    const top = await this.pool.query<{ id: string; code: string; name: string; qty: string; rev: string }>(
      `SELECT p.id, p.code, p.name, (SUM(t.qty_sold) - SUM(t.qty_returned))::text AS qty,
              (SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax))::text AS rev
       FROM daily_product_stats t JOIN products p ON p.id = t.product_id
       WHERE t.branch_id = ANY($1) AND t.business_date BETWEEN $2 AND $3
       GROUP BY p.id, p.code, p.name
       HAVING SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax) <> 0 OR SUM(t.qty_sold) - SUM(t.qty_returned) <> 0
       ORDER BY SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax) DESC, p.code LIMIT 10`,
      [sc.branchIds, rFrom, rTo],
    )
    const disc = await this.pool.query<{
      transfer_id: string
      code: string
      from_name: string
      to_name: string
      note: string
      reported_at: Date
    }>(
      `SELECT t.id AS transfer_id, t.code, fb.name AS from_name, tb.name AS to_name, x.note, x.reported_at
       FROM transfer_discrepancies x JOIN transfers t ON t.id = x.transfer_id
       JOIN branches fb ON fb.id = t.branch_id JOIN branches tb ON tb.id = t.to_branch_id
       WHERE x.status = 'OPEN' AND (t.branch_id = ANY($1) OR t.to_branch_id = ANY($1))
       ORDER BY x.reported_at DESC LIMIT 20`,
      [sc.branchIds],
    )
    const over = await this.pool.query<{
      id: string
      code: string
      name: string
      branch_name: string
      debt: string
      debt_limit: string
    }>(
      `SELECT c.id, c.code, c.name, b.name AS branch_name, s.debt::text, c.debt_limit::text
       FROM customers c JOIN customer_stats s ON s.customer_id = c.id JOIN branches b ON b.id = c.branch_id
       WHERE c.branch_id = ANY($1) AND c.deleted_at IS NULL AND c.debt_limit IS NOT NULL AND s.debt > c.debt_limit
       ORDER BY s.debt - c.debt_limit DESC LIMIT 20`,
      [sc.branchIds],
    )
    // KV-042: top 10 khách mua nhiều nhất tháng này (hóa đơn hoàn thành − phiếu trả hoàn thành, trước thuế) + tổng nợ phải thu.
    const topCus = await this.pool.query<{ id: string; code: string; name: string; v: string }>(
      `WITH x AS (
         SELECT i.customer_id AS id, i.pre_tax_total AS v FROM invoices i
         WHERE i.branch_id = ANY($1) AND i.customer_id IS NOT NULL AND i.status = 'COMPLETED'
           AND (i.txn_time AT TIME ZONE ${TZ})::date BETWEEN $2 AND $3
         UNION ALL
         SELECT r.customer_id, -l.v FROM sales_returns r
         JOIN (SELECT sales_return_id, SUM(refund_pre_tax) AS v FROM sales_return_lines GROUP BY 1) l ON l.sales_return_id = r.id
         WHERE r.branch_id = ANY($1) AND r.customer_id IS NOT NULL AND r.status = 'COMPLETED'
           AND (r.txn_time AT TIME ZONE ${TZ})::date BETWEEN $2 AND $3
       )
       SELECT c.id, c.code, c.name, SUM(x.v)::text AS v FROM x JOIN customers c ON c.id = x.id
       GROUP BY c.id, c.code, c.name HAVING SUM(x.v) > 0 ORDER BY SUM(x.v) DESC, c.code LIMIT 10`,
      [sc.branchIds, rFrom, rTo],
    )
    // Biểu đồ thêm (12/2026): cùng kỳ tháng trước theo ngày, theo chi nhánh, theo nhóm hàng, theo cách thanh toán.
    const prevDaily = await this.pool.query<{ d: string; rev: string | null; ret: string | null }>(
      `SELECT business_date::text AS d,
              SUM(amount) FILTER (WHERE metric = 'REVENUE_PRE_TAX')::text AS rev,
              SUM(amount) FILTER (WHERE metric = 'RETURN_VALUE')::text AS ret
       FROM daily_branch_metrics WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3
       GROUP BY 1 ORDER BY 1`,
      [sc.branchIds, pFrom, pTo],
    )
    const byBranch =
      sc.branchIds.length > 1
        ? await this.pool.query<{ id: string; name: string; rev: string | null; ret: string | null }>(
            `SELECT b.id, b.name,
                    SUM(m.amount) FILTER (WHERE m.metric = 'REVENUE_PRE_TAX')::text AS rev,
                    SUM(m.amount) FILTER (WHERE m.metric = 'RETURN_VALUE')::text AS ret
             FROM branches b LEFT JOIN daily_branch_metrics m ON m.branch_id = b.id
               AND m.business_date BETWEEN $2 AND $3 AND m.metric IN ('REVENUE_PRE_TAX', 'RETURN_VALUE')
             WHERE b.id = ANY($1) GROUP BY b.id, b.name, b.code ORDER BY b.code`,
            [sc.branchIds, rFrom, rTo],
          )
        : null
    const byCat = await this.pool.query<{ name: string; rev: string }>(
      `SELECT COALESCE(c.name, 'Chưa có nhóm') AS name, (SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax))::text AS rev
       FROM daily_product_stats t JOIN products p ON p.id = t.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE t.branch_id = ANY($1) AND t.business_date BETWEEN $2 AND $3
       GROUP BY 1 HAVING SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax) > 0 ORDER BY 2 DESC, 1`,
      [sc.branchIds, rFrom, rTo],
    )
    const pays = await this.pool.query<{ method: string; v: string }>(
      `SELECT method, SUM(amount)::text AS v FROM daily_branch_metrics
       WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3 AND metric = 'PAYMENT'
       GROUP BY method HAVING SUM(amount) > 0 ORDER BY SUM(amount) DESC`,
      [sc.branchIds, rFrom, rTo],
    )
    // Nhóm hàng: 6 nhóm lớn nhất + "Nhóm khác" (biểu đồ tròn đọc được tối đa ~7 phần).
    const catTop = byCat.rows.slice(0, 6).map((x) => ({ name: x.name, netRevenue: s(toD(x.rev)) }))
    const catRest = byCat.rows.slice(6).reduce((t, x) => t.plus(toD(x.rev)), new D(0))
    if (!catRest.isZero()) catTop.push({ name: 'Nhóm khác', netRevenue: s(catRest) })
    const recv = await this.pool.query<{ v: string | null; c: number }>(
      `SELECT SUM(s.debt)::text AS v, count(*)::int AS c FROM customers c JOIN customer_stats s ON s.customer_id = c.id
       WHERE c.branch_id = ANY($1) AND c.deleted_at IS NULL AND s.debt > 0`,
      [sc.branchIds],
    )
    return {
      date: d,
      range: { from: rFrom, to: rTo, prevFrom: pFrom, prevTo: pTo, custom },
      prevPeriod,
      branchIds: sc.branchIds,
      topCustomers: topCus.rows.map((x) => ({
        customerId: x.id,
        code: x.code,
        name: x.name,
        netRevenue: s(toD(x.v)),
      })),
      receivable: { amount: s(n(recv.rows[0]?.v)), customerCount: recv.rows[0]?.c ?? 0 },
      showCost: sc.cost,
      costRecalculating: await this.recalculating(sc),
      today,
      yesterday,
      month,
      hourly: hourly.rows.map((x) => ({
        hour: x.h,
        revenue: s(n(x.rev)),
        netRevenue: s(n(x.rev).minus(n(x.ret))),
        invoiceCount: s(n(x.cnt)),
      })),
      daily: daily.rows.map((x) => ({ date: x.d, netRevenue: s(n(x.rev).minus(n(x.ret))) })),
      prevDaily: prevDaily.rows.map((x) => ({ date: x.d, netRevenue: s(n(x.rev).minus(n(x.ret))) })),
      byBranch: (byBranch?.rows ?? []).map((x) => ({
        branchId: x.id,
        name: x.name,
        netRevenue: s(n(x.rev).minus(n(x.ret))),
      })),
      byCategory: catTop,
      payments: pays.rows.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
      topProducts: top.rows.map((x) => ({
        productId: x.id,
        code: x.code,
        name: x.name,
        qty: s(toD(x.qty)),
        netRevenue: s(toD(x.rev)),
      })),
      alerts: {
        transferDiscrepancies: disc.rows.map((x) => ({
          transferId: x.transfer_id,
          code: x.code,
          fromBranchName: x.from_name,
          toBranchName: x.to_name,
          note: x.note,
          reportedAt: x.reported_at.toISOString(),
        })),
        overLimitCustomers: over.rows.map((x) => ({
          customerId: x.id,
          code: x.code,
          name: x.name,
          branchName: x.branch_name,
          debt: s(toD(x.debt)),
          debtLimit: s(toD(x.debt_limit)),
        })),
      },
    }
  }

  // ───────────────────────── Cuối ngày ─────────────────────────
  /**
   * CR-050 "Xem … báo cáo cuối ngày của nhân viên khác": không có quyền → báo cáo chỉ tính chứng từ của chính mình
   * (người lập; dòng hủy tính cho người hủy), đọc từ chỉ số từng chứng từ thay cho tổng hợp ngày.
   */
  private async userMetrics(sc: ReportScope, d: string, userId: string) {
    const r = await this.pool.query<{
      target: string
      metric: string
      method: string
      product_id: string | null
      v: string
    }>(
      `SELECT m.target, m.metric, m.method, m.product_id, SUM(m.amount)::text AS v
       FROM posted_doc_metrics m JOIN posted_documents p ON p.doc_type = m.doc_type AND p.doc_id = m.doc_id
       WHERE m.branch_id = ANY($1) AND m.business_date = $2
         AND (CASE WHEN m.reverses_id IS NOT NULL THEN p.cancelled_by ELSE p.created_by END) = $3
       GROUP BY 1, 2, 3, 4`,
      [sc.branchIds, d, userId],
    )
    return r.rows
  }

  async endOfDaySummary(sc: ReportScope, d: string, userId?: string) {
    if (userId) return this.endOfDaySummaryOf(sc, d, userId)
    const sum = await this.summary(sc, d, d)
    const pay = await this.pool.query<{ method: string; v: string }>(
      `SELECT method, SUM(amount)::text AS v FROM daily_branch_metrics
       WHERE branch_id = ANY($1) AND business_date = $2 AND metric = 'PAYMENT' GROUP BY method ORDER BY method`,
      [sc.branchIds, d],
    )
    const debt = await this.pool.query<{ v: string | null }>(
      `SELECT SUM(amount)::text AS v FROM daily_branch_metrics
       WHERE branch_id = ANY($1) AND business_date = $2 AND metric = 'DEBT_INCREASE'`,
      [sc.branchIds, d],
    )
    const cash = await this.pool.query<{ direction: string; method: string; v: string }>(
      `SELECT direction, method, SUM(CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END)::text AS v
       FROM cash_vouchers WHERE branch_id = ANY($1) AND business_date = $2 GROUP BY 1, 2 ORDER BY 1, 2`,
      [sc.branchIds, d],
    )
    const prod = await this.pool.query<{ n: string; qs: string | null; qr: string | null }>(
      `SELECT count(*) FILTER (WHERE qty_sold <> 0 OR qty_returned <> 0)::text AS n,
              SUM(qty_sold)::text AS qs, SUM(qty_returned)::text AS qr
       FROM daily_product_stats WHERE branch_id = ANY($1) AND business_date = $2`,
      [sc.branchIds, d],
    )
    const cashIn = cash.rows.filter((x) => x.direction === 'IN')
    const cashOut = cash.rows.filter((x) => x.direction === 'OUT')
    const tot = (xs: { v: string }[]) => s(xs.reduce((t, x) => t.plus(x.v), new D(0)))
    return {
      date: d,
      costRecalculating: await this.recalculating(sc),
      sales: { ...sum, debtIncrease: s(n(debt.rows[0]?.v)) },
      payments: pay.rows.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
      cash: {
        in: cashIn.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
        out: cashOut.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
        totalIn: tot(cashIn),
        totalOut: tot(cashOut),
        net: s(toD(tot(cashIn)).minus(tot(cashOut))),
      },
      products: {
        productCount: s(n(prod.rows[0]?.n)),
        qtySold: s(n(prod.rows[0]?.qs)),
        qtyReturned: s(n(prod.rows[0]?.qr)),
      },
    }
  }

  private async endOfDaySummaryOf(sc: ReportScope, d: string, userId: string) {
    const rows = await this.userMetrics(sc, d, userId)
    const branch = rows.filter((x) => x.target === 'BRANCH')
    const g = (k: string) => branch.filter((x) => x.metric === k).reduce((t, x) => t.plus(x.v), new D(0))
    const pv = (col: string) =>
      rows.filter((x) => x.target === 'PRODUCT' && x.metric === col).reduce((t, x) => t.plus(x.v), new D(0))
    const revenue = g('REVENUE_PRE_TAX')
    const ret = g('RETURN_VALUE')
    const net = revenue.minus(ret)
    const sales: PeriodSummary & { debtIncrease: string } = {
      revenue: s(revenue),
      returnValue: s(ret),
      netRevenue: s(net),
      invoiceCount: s(g('INVOICE_COUNT')),
      returnCount: s(g('RETURN_COUNT')),
      cancelledCount: s(g('CANCELLED_COUNT')),
      discount: s(g('DISCOUNT')),
      surcharge: s(g('SURCHARGE')),
      debtIncrease: s(g('DEBT_INCREASE')),
    }
    if (sc.cost) {
      const cogs = pv('cogs').minus(pv('return_cogs'))
      sales.cogs = s(cogs)
      sales.grossProfit = s(net.minus(cogs))
    }
    const methods = [...new Set(branch.filter((x) => x.metric === 'PAYMENT').map((x) => x.method))].sort()
    const cash = await this.pool.query<{ direction: string; method: string; v: string }>(
      `SELECT direction, method, SUM(CASE WHEN reverses_voucher_id IS NULL THEN amount ELSE -amount END)::text AS v
       FROM cash_vouchers WHERE branch_id = ANY($1) AND business_date = $2 AND created_by = $3 GROUP BY 1, 2 ORDER BY 1, 2`,
      [sc.branchIds, d, userId],
    )
    const cashIn = cash.rows.filter((x) => x.direction === 'IN')
    const cashOut = cash.rows.filter((x) => x.direction === 'OUT')
    const tot = (xs: { v: string }[]) => s(xs.reduce((t, x) => t.plus(x.v), new D(0)))
    const prods = new Map<string, { qs: InstanceType<typeof D>; qr: InstanceType<typeof D> }>()
    for (const x of rows.filter((r) => r.target === 'PRODUCT' && r.product_id)) {
      const e = prods.get(x.product_id!) ?? { qs: new D(0), qr: new D(0) }
      if (x.metric === 'qty_sold') e.qs = e.qs.plus(x.v)
      if (x.metric === 'qty_returned') e.qr = e.qr.plus(x.v)
      prods.set(x.product_id!, e)
    }
    const live = [...prods.values()].filter((x) => !x.qs.isZero() || !x.qr.isZero())
    return {
      date: d,
      onlyMine: true,
      costRecalculating: await this.recalculating(sc),
      sales,
      payments: methods.map((m) => ({
        method: m,
        amount: s(
          branch
            .filter((x) => x.metric === 'PAYMENT' && x.method === m)
            .reduce((t, x) => t.plus(x.v), new D(0)),
        ),
      })),
      cash: {
        in: cashIn.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
        out: cashOut.map((x) => ({ method: x.method, amount: s(toD(x.v)) })),
        totalIn: tot(cashIn),
        totalOut: tot(cashOut),
        net: s(toD(tot(cashIn)).minus(tot(cashOut))),
      },
      products: {
        productCount: s(new D(live.length)),
        qtySold: s(live.reduce((t, x) => t.plus(x.qs), new D(0))),
        qtyReturned: s(live.reduce((t, x) => t.plus(x.qr), new D(0))),
      },
    }
  }

  /** Danh sách chứng từ bán / trả trong ngày + dòng hủy ghi âm vào ngày hủy. Σ dòng = số tổng của ngày. */
  async endOfDaySales(sc: ReportScope, d: string, userId?: string) {
    const r = await this.pool.query<{
      doc_type: string
      doc_id: string
      is_cancel: boolean
      code: string
      at: Date
      user_name: string | null
      customer_name: string | null
      rev: string | null
      ret: string | null
      total: string | null
    }>(
      `WITH m AS (
         SELECT m.doc_type, m.doc_id, (m.reverses_id IS NOT NULL) AS is_cancel,
                SUM(m.amount) FILTER (WHERE m.metric = 'REVENUE_PRE_TAX') AS rev,
                SUM(m.amount) FILTER (WHERE m.metric = 'RETURN_VALUE') AS ret
         FROM posted_doc_metrics m
         WHERE m.target = 'BRANCH' AND m.branch_id = ANY($1) AND m.business_date = $2
           AND m.metric IN ('REVENUE_PRE_TAX', 'RETURN_VALUE', 'INVOICE_COUNT', 'RETURN_COUNT')
         GROUP BY 1, 2, 3)
       SELECT m.doc_type, m.doc_id, m.is_cancel, p.code,
              CASE WHEN m.is_cancel THEN p.cancelled_at ELSE p.txn_time END AS at,
              u.display_name AS user_name, COALESCE(c1.name, c2.name) AS customer_name,
              m.rev::text, m.ret::text,
              COALESCE(i.total, -r.refund_amount)::text AS total
       FROM m JOIN posted_documents p ON p.doc_type = m.doc_type AND p.doc_id = m.doc_id
       LEFT JOIN users u ON u.id = CASE WHEN m.is_cancel THEN p.cancelled_by ELSE p.created_by END
       LEFT JOIN invoices i ON i.id = m.doc_id AND m.doc_type IN ('HD', 'HDO')
       LEFT JOIN sales_returns r ON r.id = m.doc_id AND m.doc_type = 'TH'
       LEFT JOIN customers c1 ON c1.id = i.customer_id
       LEFT JOIN customers c2 ON c2.id = r.customer_id
       WHERE ($3::uuid IS NULL OR (CASE WHEN m.is_cancel THEN p.cancelled_by ELSE p.created_by END) = $3)
       ORDER BY at, p.code, m.is_cancel`,
      [sc.branchIds, d, userId ?? null],
    )
    const items = r.rows.map((x) => {
      const sign = x.is_cancel ? -1 : 1
      const rev = n(x.rev)
      const ret = n(x.ret)
      return {
        docType: x.doc_type,
        docId: x.doc_id,
        code: x.code,
        kind: x.is_cancel ? ('CANCEL' as const) : ('POSTED' as const),
        at: x.at.toISOString(),
        userName: x.user_name,
        customerName: x.customer_name ?? 'Khách lẻ',
        revenue: s(rev),
        returnValue: s(ret),
        netRevenue: s(rev.minus(ret)),
        /** Khách cần trả (hóa đơn) / cần trả khách (âm, phiếu trả); dòng hủy mang dấu ngược. */
        total: x.total === null ? null : s(toD(x.total).times(sign)),
      }
    })
    const total = (k: 'revenue' | 'returnValue' | 'netRevenue') =>
      s(items.reduce((t, x) => t.plus(x[k]), new D(0)))
    return {
      date: d,
      items,
      totals: {
        revenue: total('revenue'),
        returnValue: total('returnValue'),
        netRevenue: total('netRevenue'),
      },
    }
  }

  async endOfDayProducts(sc: ReportScope, d: string, userId?: string) {
    // CR-050: chỉ chứng từ của mình → đọc chỉ số theo hàng của từng chứng từ (cùng cột với tổng hợp ngày).
    const src = userId
      ? `(SELECT m.product_id, m.branch_id, m.business_date,
                 SUM(m.amount) FILTER (WHERE m.metric = 'qty_sold') AS qty_sold,
                 SUM(m.amount) FILTER (WHERE m.metric = 'qty_returned') AS qty_returned,
                 SUM(m.amount) FILTER (WHERE m.metric = 'revenue_pre_tax') AS revenue_pre_tax,
                 SUM(m.amount) FILTER (WHERE m.metric = 'return_pre_tax') AS return_pre_tax,
                 SUM(m.amount) FILTER (WHERE m.metric = 'cogs') AS cogs,
                 SUM(m.amount) FILTER (WHERE m.metric = 'return_cogs') AS return_cogs
          FROM posted_doc_metrics m JOIN posted_documents p ON p.doc_type = m.doc_type AND p.doc_id = m.doc_id
          WHERE m.target = 'PRODUCT' AND m.branch_id = ANY($1) AND m.business_date = $2
            AND (CASE WHEN m.reverses_id IS NOT NULL THEN p.cancelled_by ELSE p.created_by END) = $3
          GROUP BY 1, 2, 3)`
      : 'daily_product_stats'
    const r = await this.pool.query<Record<string, string>>(
      `SELECT p.id, p.code, p.name, p.unit_name,
              COALESCE(SUM(t.qty_sold), 0)::text AS qty_sold, COALESCE(SUM(t.qty_returned), 0)::text AS qty_returned,
              COALESCE(SUM(t.revenue_pre_tax), 0)::text AS revenue, COALESCE(SUM(t.return_pre_tax), 0)::text AS return_value,
              (COALESCE(SUM(t.cogs), 0) - COALESCE(SUM(t.return_cogs), 0))::text AS cogs
       FROM ${src} t JOIN products p ON p.id = t.product_id
       WHERE t.branch_id = ANY($1) AND t.business_date = $2
         AND (COALESCE(t.qty_sold, 0) <> 0 OR COALESCE(t.qty_returned, 0) <> 0
              OR COALESCE(t.revenue_pre_tax, 0) <> 0 OR COALESCE(t.return_pre_tax, 0) <> 0)
       GROUP BY p.id, p.code, p.name, p.unit_name ORDER BY p.code`,
      userId ? [sc.branchIds, d, userId] : [sc.branchIds, d],
    )
    const items = r.rows.map((x) => {
      const net = toD(x.revenue!).minus(x.return_value!)
      return {
        productId: x.id!,
        code: x.code!,
        name: x.name!,
        unitName: x.unit_name!,
        qtySold: s(toD(x.qty_sold!)),
        qtyReturned: s(toD(x.qty_returned!)),
        netQty: s(toD(x.qty_sold!).minus(x.qty_returned!)),
        revenue: s(toD(x.revenue!)),
        returnValue: s(toD(x.return_value!)),
        netRevenue: s(net),
        ...(sc.cost ? { cogs: s(toD(x.cogs!)), grossProfit: s(net.minus(x.cogs!)) } : {}),
      }
    })
    return { date: d, showCost: sc.cost, items }
  }

  async endOfDayCash(sc: ReportScope, d: string, userId?: string) {
    const r = await this.pool.query<{
      id: string
      code: string
      direction: 'IN' | 'OUT'
      method: string
      amount: string
      is_reversal: boolean
      txn_time: Date
      fund_name: string
      type_name: string | null
      payer: string | null
      source_doc_code: string | null
      user_name: string | null
    }>(
      `SELECT v.id, v.code, v.direction, v.method, v.amount::text, (v.reverses_voucher_id IS NOT NULL) AS is_reversal,
              v.txn_time, f.name AS fund_name, t.name AS type_name, v.payer_payee_name AS payer, v.source_doc_code,
              u.display_name AS user_name
       FROM cash_vouchers v JOIN cash_funds f ON f.id = v.fund_id
       LEFT JOIN cash_voucher_types t ON t.id = v.voucher_type_id LEFT JOIN users u ON u.id = v.created_by
       WHERE v.branch_id = ANY($1) AND v.business_date = $2 AND ($3::uuid IS NULL OR v.created_by = $3)
       ORDER BY v.txn_time, v.seq LIMIT 5000`,
      [sc.branchIds, d, userId ?? null],
    )
    const items = r.rows.map((x) => ({
      id: x.id,
      code: x.code,
      direction: x.direction,
      method: x.method,
      /** Phiếu đảo (hủy) tính số âm trong chiều của phiếu gốc. */
      amount: x.is_reversal ? s(toD(x.amount).neg()) : s(toD(x.amount)),
      isReversal: x.is_reversal,
      txnTime: x.txn_time.toISOString(),
      fundName: x.fund_name,
      voucherTypeName: x.type_name,
      payerPayeeName: x.payer,
      sourceDocCode: x.source_doc_code,
      userName: x.user_name,
    }))
    const sumDir = (dir: 'IN' | 'OUT') =>
      items.filter((x) => x.direction === dir).reduce((t, x) => t.plus(x.amount), new D(0))
    return {
      date: d,
      items,
      totals: { in: s(sumDir('IN')), out: s(sumDir('OUT')), net: s(sumDir('IN').minus(sumDir('OUT'))) },
    }
  }

  // ───────────────────────── Chứng từ đã hủy ─────────────────────────
  async cancelledDocs(
    sc: ReportScope,
    q: { from?: string; to?: string; docType?: string; q?: string; cursor?: string; limit?: number },
  ) {
    const to = checkDay(q.to, 'to')
    const from = q.from ? checkDay(q.from, 'from') : `${to.slice(0, 8)}01`
    const limit = pageLimit(q.limit)
    const c = decodeCursor<{ t: string; id: string }>(q.cursor)
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT p.doc_type, p.doc_id, p.code, p.branch_id, b.name AS branch_name, p.txn_time, p.cancelled_at, p.cancel_reason,
              u.display_name AS cancelled_by_name, cu.display_name AS created_by_name,
              nd.code AS replaced_by_code,
              (SELECT SUM(m.amount) FROM posted_doc_metrics m WHERE m.doc_type = p.doc_type AND m.doc_id = p.doc_id
                 AND m.reverses_id IS NULL AND m.target = 'BRANCH'
                 AND m.metric IN ('REVENUE_PRE_TAX', 'RETURN_VALUE', 'PURCHASE_VALUE'))::text AS value,
              (SELECT SUM(v.amount) FROM cash_vouchers v WHERE v.source_doc_type = p.doc_type AND v.source_doc_id = p.doc_id
                 AND v.reverses_voucher_id IS NULL)::text AS cash
       FROM posted_documents p JOIN branches b ON b.id = p.branch_id
       LEFT JOIN users u ON u.id = p.cancelled_by LEFT JOIN users cu ON cu.id = p.created_by
       LEFT JOIN posted_documents nd ON nd.doc_type = p.doc_type AND nd.doc_id = p.replaced_by_doc_id
       WHERE p.status = 'CANCELLED' AND p.branch_id = ANY($1)
         AND (p.cancelled_at AT TIME ZONE ${TZ})::date BETWEEN $2 AND $3
         AND ($4::text IS NULL OR p.doc_type = $4)
         AND ($5::timestamptz IS NULL OR (p.cancelled_at, p.doc_id) < ($5, $6::uuid))
         AND ($8::text IS NULL OR bo_dau(p.code || ' ' || COALESCE(p.cancel_reason, '') || ' ' || COALESCE(u.display_name, ''))
               LIKE '%' || bo_dau($8) || '%')
       ORDER BY p.cancelled_at DESC, p.doc_id DESC LIMIT $7`,
      [sc.branchIds, from, to, q.docType ?? null, c?.t ?? null, c?.id ?? null, limit + 1, q.q ?? null],
    )
    return toPage(
      r.rows,
      limit,
      (x) => {
        const cancelledAt = x.cancelled_at as Date
        const txn = x.txn_time as Date
        return {
          docType: x.doc_type as string,
          docId: x.doc_id as string,
          code: x.code as string,
          branchName: x.branch_name as string,
          txnTime: txn.toISOString(),
          /** Ngày gốc giữ nguyên số; ngày này ghi số âm (QĐ-11 = B). */
          originalDate: businessDate(txn),
          cancelledAt: cancelledAt.toISOString(),
          cancelDate: businessDate(cancelledAt),
          cancelledByName: (x.cancelled_by_name as string) ?? null,
          createdByName: (x.created_by_name as string) ?? null,
          reason: (x.cancel_reason as string) ?? null,
          /** Sửa chứng từ = hủy bản cũ + lập bản mới. */
          replacedByCode: (x.replaced_by_code as string) ?? null,
          value:
            x.value != null ? s(toD(x.value as string)) : x.cash != null ? s(toD(x.cash as string)) : null,
        }
      },
      (x) => ({ t: (x.cancelled_at as Date).toISOString(), id: x.doc_id }),
    )
  }

  // ───────────────────────── Bán hàng (tối thiểu) ─────────────────────────
  async sales(
    sc: ReportScope,
    q: {
      from?: string
      to?: string
      groupBy?: 'day' | 'branch' | 'product' | 'category' | 'staff' | 'channel' | 'priceBook'
      q?: string
      categoryId?: string
    },
  ) {
    const to = checkDay(q.to, 'to')
    const from = q.from ? checkDay(q.from, 'from') : `${to.slice(0, 8)}01`
    if (from > to) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
    if (addDays(from, 366) < to) throw new DomainError('VALIDATION_FAILED', 'Tối đa 1 năm mỗi lần xem')
    const groupBy = q.groupBy ?? 'day'
    const withCost = (net: Decimal, cogs: unknown) =>
      sc.cost ? { cogs: s(n(cogs)), grossProfit: s(net.minus(n(cogs))) } : {}
    if (groupBy === 'staff' || groupBy === 'channel' || groupBy === 'priceBook')
      return { from, to, groupBy, showCost: sc.cost, items: await this.salesByDoc(sc, from, to, groupBy) }
    if (groupBy === 'category') {
      const params: unknown[] = [sc.branchIds, from, to]
      const where = productFilter(params, q.q, q.categoryId)
      const r = await this.pool.query<Record<string, string | null>>(
        `SELECT COALESCE(c.id::text, '-') AS id, COALESCE(c.name, 'Chưa có nhóm') AS name,
                (SUM(t.qty_sold) - SUM(t.qty_returned))::text AS qty, count(DISTINCT p.id)::text AS pc,
                SUM(t.revenue_pre_tax)::text AS rev, SUM(t.return_pre_tax)::text AS ret,
                (SUM(t.cogs) - SUM(t.return_cogs))::text AS cogs
         FROM daily_product_stats t JOIN products p ON p.id = t.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE t.branch_id = ANY($1) AND t.business_date BETWEEN $2 AND $3${where}
         GROUP BY 1, 2
         HAVING SUM(t.qty_sold) <> 0 OR SUM(t.qty_returned) <> 0 OR SUM(t.revenue_pre_tax) <> 0 OR SUM(t.return_pre_tax) <> 0
         ORDER BY SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax) DESC, 2 LIMIT 2000`,
        params,
      )
      return {
        from,
        to,
        groupBy,
        showCost: sc.cost,
        costRecalculating: await this.recalculating(sc),
        items: r.rows.map((x) => {
          const net = n(x.rev).minus(n(x.ret))
          return {
            key: x.id!,
            label: x.name!,
            qty: s(n(x.qty)),
            productCount: s(n(x.pc)),
            revenue: s(n(x.rev)),
            returnValue: s(n(x.ret)),
            netRevenue: s(net),
            ...withCost(net, x.cogs),
          }
        }),
      }
    }
    if (groupBy === 'product') {
      const params: unknown[] = [sc.branchIds, from, to]
      const where = productFilter(params, q.q, q.categoryId)
      const r = await this.pool.query<Record<string, string | null>>(
        `SELECT p.id, p.code, p.name, p.unit_name, c.name AS category_name,
                (SUM(t.qty_sold) - SUM(t.qty_returned))::text AS qty,
                SUM(t.revenue_pre_tax)::text AS rev, SUM(t.return_pre_tax)::text AS ret,
                (SUM(t.cogs) - SUM(t.return_cogs))::text AS cogs
         FROM daily_product_stats t JOIN products p ON p.id = t.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE t.branch_id = ANY($1) AND t.business_date BETWEEN $2 AND $3${where}
         GROUP BY p.id, p.code, p.name, p.unit_name, c.name
         HAVING SUM(t.qty_sold) <> 0 OR SUM(t.qty_returned) <> 0 OR SUM(t.revenue_pre_tax) <> 0 OR SUM(t.return_pre_tax) <> 0
         ORDER BY SUM(t.revenue_pre_tax) - SUM(t.return_pre_tax) DESC, p.code LIMIT 2000`,
        params,
      )
      return {
        from,
        to,
        groupBy,
        showCost: sc.cost,
        items: r.rows.map((x) => {
          const net = n(x.rev).minus(n(x.ret))
          return {
            key: x.id!,
            label: `${x.code} — ${x.name}`,
            unitName: x.unit_name,
            categoryName: x.category_name,
            qty: s(n(x.qty)),
            revenue: s(n(x.rev)),
            returnValue: s(n(x.ret)),
            netRevenue: s(net),
            ...withCost(net, x.cogs),
          }
        }),
      }
    }
    const key = groupBy === 'day' ? 'm.business_date::text' : 'm.branch_id::text'
    const pkey = groupBy === 'day' ? 't.business_date::text' : 't.branch_id::text'
    const r = await this.pool.query<{
      k: string
      rev: string | null
      ret: string | null
      ic: string | null
      rc: string | null
      disc: string | null
    }>(
      `SELECT ${key} AS k,
              SUM(amount) FILTER (WHERE metric = 'REVENUE_PRE_TAX')::text AS rev,
              SUM(amount) FILTER (WHERE metric = 'RETURN_VALUE')::text AS ret,
              SUM(amount) FILTER (WHERE metric = 'INVOICE_COUNT')::text AS ic,
              SUM(amount) FILTER (WHERE metric = 'RETURN_COUNT')::text AS rc,
              SUM(amount) FILTER (WHERE metric = 'DISCOUNT')::text AS disc
       FROM daily_branch_metrics m WHERE m.branch_id = ANY($1) AND m.business_date BETWEEN $2 AND $3
       GROUP BY 1 ORDER BY 1`,
      [sc.branchIds, from, to],
    )
    const cogs = sc.cost
      ? new Map(
          (
            await this.pool.query<{ k: string; v: string }>(
              `SELECT ${pkey} AS k, (SUM(t.cogs) - SUM(t.return_cogs))::text AS v FROM daily_product_stats t
               WHERE t.branch_id = ANY($1) AND t.business_date BETWEEN $2 AND $3 GROUP BY 1`,
              [sc.branchIds, from, to],
            )
          ).rows.map((x) => [x.k, x.v]),
        )
      : new Map<string, string>()
    const names =
      groupBy === 'branch'
        ? new Map(
            (
              await this.pool.query<{ id: string; name: string }>(
                `SELECT id, name FROM branches WHERE id = ANY($1)`,
                [sc.branchIds],
              )
            ).rows.map((x) => [x.id, x.name]),
          )
        : null
    return {
      from,
      to,
      groupBy,
      showCost: sc.cost,
      costRecalculating: await this.recalculating(sc),
      items: r.rows.map((x) => {
        const net = n(x.rev).minus(n(x.ret))
        return {
          key: x.k,
          label: names?.get(x.k) ?? x.k,
          invoiceCount: s(n(x.ic)),
          returnCount: s(n(x.rc)),
          /** KV-065: giảm giá hóa đơn (như mối quan tâm "Giảm giá hóa đơn" của KiotViet). */
          discount: s(n(x.disc)),
          revenue: s(n(x.rev)),
          returnValue: s(n(x.ret)),
          netRevenue: s(net),
          ...withCost(net, cogs.get(x.k)),
        }
      }),
    }
  }

  /**
   * KV-068: kết quả kinh doanh theo tháng / quý / năm. Doanh thu, trả hàng, giá vốn đọc bảng tổng hợp ngày (như báo cáo bán
   * hàng); thu nhập khác / chi phí = phiếu thu / chi có "Hạch toán vào kết quả kinh doanh" (phiếu hủy ghi âm vào ngày hủy).
   * Giá vốn, lợi nhuận chỉ trả khi có cost.view ở mọi chi nhánh trong phạm vi.
   */
  async businessResult(
    sc: ReportScope,
    q: { from?: string; to?: string; period?: 'month' | 'quarter' | 'year' },
  ) {
    const to = checkDay(q.to, 'to')
    const from = q.from ? checkDay(q.from, 'from') : `${to.slice(0, 4)}-01-01`
    if (from > to) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
    if (addDays(from, 3 * 366) < to) throw new DomainError('VALIDATION_FAILED', 'Tối đa 3 năm mỗi lần xem')
    const period = q.period ?? 'month'
    const fmt = period === 'month' ? `'YYYY-MM'` : period === 'quarter' ? `'YYYY-"Q"Q'` : `'YYYY'`
    const sales = await this.pool.query<{ k: string; rev: string | null; ret: string | null }>(
      `SELECT to_char(business_date, ${fmt}) AS k,
              SUM(amount) FILTER (WHERE metric = 'REVENUE_PRE_TAX')::text AS rev,
              SUM(amount) FILTER (WHERE metric = 'RETURN_VALUE')::text AS ret
       FROM daily_branch_metrics WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3 GROUP BY 1`,
      [sc.branchIds, from, to],
    )
    const cogs = sc.cost
      ? await this.pool.query<{ k: string; v: string }>(
          `SELECT to_char(business_date, ${fmt}) AS k, (SUM(cogs) - SUM(return_cogs))::text AS v
           FROM daily_product_stats WHERE branch_id = ANY($1) AND business_date BETWEEN $2 AND $3 GROUP BY 1`,
          [sc.branchIds, from, to],
        )
      : { rows: [] as { k: string; v: string }[] }
    const cash = await this.pool.query<{ k: string; dir: string; type: string; v: string }>(
      `SELECT to_char(v.business_date, ${fmt}) AS k, v.direction AS dir, t.name AS type,
              SUM(CASE WHEN v.reverses_voucher_id IS NULL THEN v.amount ELSE -v.amount END)::text AS v
       FROM cash_vouchers v JOIN cash_voucher_types t ON t.id = v.voucher_type_id
       WHERE v.branch_id = ANY($1) AND v.business_date BETWEEN $2 AND $3 AND v.business_result
       GROUP BY 1, 2, 3`,
      [sc.branchIds, from, to],
    )
    const keys = [...new Set([...sales.rows, ...cogs.rows, ...cash.rows].map((x) => x.k))].sort()
    const cogsBy = new Map(cogs.rows.map((x) => [x.k, n(x.v)]))
    const sum = (dir: string, k?: string) =>
      cash.rows.filter((x) => x.dir === dir && (!k || x.k === k)).reduce((a, x) => a.plus(n(x.v)), new D(0))
    const row = (k: string, rev: Decimal, ret: Decimal, cg: Decimal, inc: Decimal, exp: Decimal) => {
      const net = rev.minus(ret)
      return {
        period: k,
        revenue: s(rev),
        returnValue: s(ret),
        netRevenue: s(net),
        otherIncome: s(inc),
        expenses: s(exp),
        ...(sc.cost
          ? {
              cogs: s(cg),
              grossProfit: s(net.minus(cg)),
              netProfit: s(net.minus(cg).plus(inc).minus(exp)),
            }
          : {}),
      }
    }
    const items = keys.map((k) => {
      const x = sales.rows.find((y) => y.k === k)
      return row(k, n(x?.rev), n(x?.ret), cogsBy.get(k) ?? new D(0), sum('IN', k), sum('OUT', k))
    })
    const total = row(
      'Tổng',
      sales.rows.reduce((a, x) => a.plus(n(x.rev)), new D(0)),
      sales.rows.reduce((a, x) => a.plus(n(x.ret)), new D(0)),
      cogs.rows.reduce((a, x) => a.plus(n(x.v)), new D(0)),
      sum('IN'),
      sum('OUT'),
    )
    const byType = new Map<string, { direction: string; type: string; amount: Decimal }>()
    for (const x of cash.rows) {
      const key = `${x.dir}|${x.type}`
      const g = byType.get(key) ?? { direction: x.dir, type: x.type, amount: new D(0) }
      g.amount = g.amount.plus(n(x.v))
      byType.set(key, g)
    }
    return {
      from,
      to,
      period,
      showCost: sc.cost,
      items,
      total,
      cashTypes: [...byType.values()]
        .filter((g) => !g.amount.isZero())
        .map((g) => ({ direction: g.direction, type: g.type, amount: s(g.amount) })),
    }
  }

  /**
   * Gói 6: bán hàng theo nhân viên bán / kênh bán. Bảng tổng hợp ngày không có 2 chiều này → đọc chứng từ (hóa đơn, phiếu trả)
   * theo cùng quy tắc QĐ-11 = B: bản gốc tính ở ngày lập, chứng từ đã hủy ghi âm ở ngày hủy. Giá vốn = giá trị dòng sổ kho của
   * chứng từ (dòng đảo mang giờ hủy) → khớp báo cáo theo ngày / theo hàng.
   * Phiếu trả: nhân viên = người nhận trả (trống → người lập); kênh = kênh của hóa đơn gốc.
   */
  /**
   * Theo nhân viên / kênh bán (Gói 6) / khách hàng (KV-067) / bảng giá (KV-065) — đọc chứng từ (chiều không có trong tổng hợp ngày).
   * `mine` (CR-059 — không được xem giao dịch của nhân viên khác): chỉ hóa đơn mình bán, phiếu trả của hóa đơn mình bán.
   */
  private async salesByDoc(
    sc: ReportScope,
    from: string,
    to: string,
    by: 'staff' | 'channel' | 'customer' | 'priceBook',
    mine?: string,
    groupId?: string,
  ) {
    const inv =
      by === 'staff'
        ? 'i.sold_by::text'
        : by === 'channel'
          ? `COALESCE(i.sale_channel_id::text, '')`
          : by === 'priceBook'
            ? `COALESCE(i.price_book_id::text, '')`
            : `COALESCE(i.customer_id::text, '')`
    const ret =
      by === 'staff'
        ? 'COALESCE(oi.sold_by, r.received_by, r.created_by)::text' // trả hàng trừ vào người bán hóa đơn gốc (như bảng lương)
        : by === 'channel'
          ? `COALESCE(oi.sale_channel_id::text, '')`
          : by === 'priceBook'
            ? `COALESCE(oi.price_book_id::text, '')` // trả hàng tính vào bảng giá của hóa đơn gốc
            : `COALESCE(r.customer_id, oi.customer_id)::text`
    const params: unknown[] = [sc.branchIds, from, to]
    let invMine = ''
    let retMine = ''
    if (mine) {
      params.push(mine)
      invMine = ` AND i.sold_by = $${params.length}`
      retMine = ` AND COALESCE(oi.sold_by, r.received_by, r.created_by) = $${params.length}`
    }
    let inGroup = ''
    if (groupId && by === 'customer') {
      params.push(groupId)
      inGroup = ` AND d.k IN (${CUSTOMER_IN_GROUP(`$${params.length}`)})`
    }
    const retVal = `(SELECT sales_return_id, SUM(refund_pre_tax) AS v, SUM(qty) AS q FROM sales_return_lines GROUP BY 1)`
    const invQty = `(SELECT COALESCE(SUM(l.qty), 0) FROM invoice_lines l WHERE l.invoice_id = i.id)`
    const cogs = sc.cost
      ? `(SELECT COALESCE(SUM(-m.value_change), 0)
           FROM stock_movements m JOIN keys ky ON ky.id = m.doc_id AND ky.t = CASE WHEN m.doc_type = 'TH' THEN 'TH' ELSE 'HD' END
           WHERE m.doc_type IN ('HD','HDO','TH') AND ky.k = d.k
             AND (m.txn_time AT TIME ZONE ${TZ})::date BETWEEN $2 AND $3)::text`
      : 'NULL'
    const r = await this.pool.query<Record<string, string | null>>(
      `WITH docs AS (
         SELECT ${inv} AS k, i.id, 'HD' AS t, i.pre_tax_total AS rev, 0::numeric AS ret, 1 AS ic, 0 AS rc,
                (i.txn_time AT TIME ZONE ${TZ})::date AS d, i.discount AS disc, ${invQty} AS q, 0::numeric AS rq
         FROM invoices i WHERE i.branch_id = ANY($1) AND i.status IN ('COMPLETED','CANCELLED')${invMine}
         UNION ALL
         SELECT ${inv}, i.id, 'HD', -i.pre_tax_total, 0, -1, 0, (i.cancelled_at AT TIME ZONE ${TZ})::date,
                -i.discount, -${invQty}, 0
         FROM invoices i WHERE i.branch_id = ANY($1) AND i.status = 'CANCELLED'${invMine}
         UNION ALL
         SELECT ${ret}, r.id, 'TH', 0, x.v, 0, 1, (r.txn_time AT TIME ZONE ${TZ})::date, 0, 0, x.q
         FROM sales_returns r LEFT JOIN invoices oi ON oi.id = r.invoice_id
         JOIN ${retVal} x ON x.sales_return_id = r.id
         WHERE r.branch_id = ANY($1) AND r.status IN ('COMPLETED','CANCELLED')${retMine}
         UNION ALL
         SELECT ${ret}, r.id, 'TH', 0, -x.v, 0, -1, (r.cancelled_at AT TIME ZONE ${TZ})::date, 0, 0, -x.q
         FROM sales_returns r LEFT JOIN invoices oi ON oi.id = r.invoice_id
         JOIN ${retVal} x ON x.sales_return_id = r.id
         WHERE r.branch_id = ANY($1) AND r.status = 'CANCELLED'${retMine}
       ), keys AS (SELECT DISTINCT k, id, t FROM docs)
       SELECT d.k, SUM(d.rev)::text AS rev, SUM(d.ret)::text AS ret, SUM(d.ic)::text AS ic, SUM(d.rc)::text AS rc,
              SUM(d.disc)::text AS disc, SUM(d.q)::text AS q, SUM(d.rq)::text AS rq,
              ${cogs} AS cogs
       FROM docs d WHERE d.d BETWEEN $2 AND $3${inGroup} GROUP BY d.k ORDER BY SUM(d.rev) - SUM(d.ret) DESC LIMIT 5000`,
      params,
    )
    const ids = r.rows.map((x) => x.k!).filter((x) => x)
    const names = new Map(
      (
        await this.pool.query<{ id: string; name: string }>(
          by === 'staff'
            ? `SELECT id::text, display_name AS name FROM users WHERE id::text = ANY($1)`
            : by === 'channel'
              ? `SELECT id::text, name FROM sale_channels WHERE id::text = ANY($1)`
              : by === 'priceBook'
                ? `SELECT id::text, name FROM price_books WHERE id::text = ANY($1)`
                : `SELECT id::text, code || ' — ' || name AS name FROM customers WHERE id::text = ANY($1)`,
          [ids],
        )
      ).rows.map((x) => [x.id, x.name]),
    )
    const empty =
      by === 'channel'
        ? 'Không ghi kênh'
        : by === 'customer'
          ? 'Khách lẻ'
          : by === 'priceBook'
            ? 'Bảng giá chung'
            : ''
    return r.rows.map((x) => {
      const net = n(x.rev).minus(n(x.ret))
      return {
        key: x.k!,
        label: names.get(x.k!) ?? (x.k ? x.k : empty),
        invoiceCount: s(n(x.ic)),
        returnCount: s(n(x.rc)),
        // KV-067: tổng tiền hàng (trước giảm giá hóa đơn) − giảm giá hóa đơn = doanh thu; số lượng mua / trả theo đơn vị bán.
        goodsTotal: s(n(x.rev).plus(n(x.disc))),
        invoiceDiscount: s(n(x.disc)),
        qty: s(n(x.q)),
        returnQty: s(n(x.rq)),
        revenue: s(n(x.rev)),
        returnValue: s(n(x.ret)),
        netRevenue: s(net),
        ...(sc.cost ? { cogs: s(n(x.cogs)), grossProfit: s(net.minus(n(x.cogs))) } : {}),
      }
    })
  }

  /**
   * Gói 6: xuất nhập tồn theo kỳ (theo hàng, đơn vị cơ bản, mọi kho của chi nhánh trong phạm vi) — đọc sổ kho.
   * Tồn đầu = Σ trước kỳ; trong kỳ gộp theo loại chứng từ (dòng đảo khi hủy tính vào cùng loại, ở ngày hủy) → nhập = Σ loại dương,
   * xuất = Σ loại âm; tồn cuối = đầu + nhập − xuất. Giá trị chỉ khi có cost.view.
   */
  async stockMovement(sc: ReportScope, q: { from?: string; to?: string; q?: string; categoryId?: string }) {
    const to = checkDay(q.to, 'to')
    const from = q.from ? checkDay(q.from, 'from') : `${to.slice(0, 8)}01`
    if (from > to) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
    if (addDays(from, 366) < to) throw new DomainError('VALIDATION_FAILED', 'Tối đa 1 năm mỗi lần xem')
    const params: unknown[] = [sc.branchIds, from, addDays(to, 1)]
    const filter = productFilter(params, q.q, q.categoryId)
    const start = `($2::date::timestamp AT TIME ZONE ${TZ})`
    const end = `($3::date::timestamp AT TIME ZONE ${TZ})`
    const r = await this.pool.query<{
      id: string
      code: string
      name: string
      unit_name: string
      category_name: string | null
      doc_type: string | null
      qty: string
      value: string
      oq: string
      ov: string
    }>(
      `WITH m AS (
         SELECT m.product_id, m.doc_type, m.qty_change, m.value_change, m.txn_time
         FROM stock_movements m WHERE m.branch_id = ANY($1) AND m.txn_time < ${end}
       ), op AS (
         SELECT product_id, SUM(qty_change) AS q, SUM(value_change) AS v FROM m WHERE txn_time < ${start} GROUP BY 1
       ), per AS (
         SELECT product_id, CASE WHEN doc_type = 'HDO' THEN 'HD' ELSE doc_type END AS doc_type,
                SUM(qty_change) AS q, SUM(value_change) AS v
         FROM m WHERE txn_time >= ${start} GROUP BY 1, 2
       ), ids AS (SELECT product_id FROM op WHERE q <> 0 OR v <> 0 UNION SELECT product_id FROM per)
       SELECT p.id, p.code, p.name, p.unit_name, c.name AS category_name, per.doc_type, COALESCE(per.q, 0)::text AS qty,
              COALESCE(per.v, 0)::text AS value, COALESCE(o.q, 0)::text AS oq, COALESCE(o.v, 0)::text AS ov
       FROM ids JOIN products p ON p.id = ids.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN op o ON o.product_id = ids.product_id
       LEFT JOIN per ON per.product_id = ids.product_id
       WHERE TRUE${filter}
       ORDER BY p.code LIMIT 20000`,
      params,
    )
    interface Row {
      productId: string
      code: string
      name: string
      unitName: string
      categoryName: string | null
      openingQty: Decimal
      openingValue: Decimal
      inQty: Decimal
      inValue: Decimal
      outQty: Decimal
      outValue: Decimal
      byType: Record<string, Decimal>
      byTypeValue: Record<string, Decimal>
    }
    const rows = new Map<string, Row>()
    for (const x of r.rows) {
      let row = rows.get(x.id)
      if (!row) {
        row = {
          productId: x.id,
          code: x.code,
          name: x.name,
          unitName: x.unit_name,
          categoryName: x.category_name,
          openingQty: n(x.oq),
          openingValue: n(x.ov),
          inQty: new D(0),
          inValue: new D(0),
          outQty: new D(0),
          outValue: new D(0),
          byType: {},
          byTypeValue: {},
        }
        rows.set(x.id, row)
      }
      if (!x.doc_type) continue
      const dq = n(x.qty)
      const dv = n(x.value)
      row.byType[x.doc_type] = (row.byType[x.doc_type] ?? new D(0)).plus(dq)
      row.byTypeValue[x.doc_type] = (row.byTypeValue[x.doc_type] ?? new D(0)).plus(dv)
      if (dq.gt(0) || (dq.isZero() && dv.gt(0))) {
        row.inQty = row.inQty.plus(dq)
        row.inValue = row.inValue.plus(dv)
      } else {
        row.outQty = row.outQty.minus(dq)
        row.outValue = row.outValue.minus(dv)
      }
    }
    const vnd = (v: Decimal) => roundMoney(v).toString()
    return {
      from,
      to,
      showCost: sc.cost,
      items: [...rows.values()].map((x) => ({
        productId: x.productId,
        code: x.code,
        name: x.name,
        unitName: x.unitName,
        categoryName: x.categoryName,
        openingQty: s(x.openingQty),
        inQty: s(x.inQty),
        outQty: s(x.outQty),
        closingQty: s(x.openingQty.plus(x.inQty).minus(x.outQty)),
        /** SL trong kỳ theo loại chứng từ (+ nhập / − xuất): PN, THN, HD, TH, CH, CHN, KK, XH, XD… */
        byType: Object.fromEntries(Object.entries(x.byType).map(([k, v]) => [k, s(v)])),
        ...(sc.cost
          ? {
              openingValue: vnd(x.openingValue),
              inValue: vnd(x.inValue),
              outValue: vnd(x.outValue),
              closingValue: vnd(x.openingValue.plus(x.inValue).minus(x.outValue)),
              /** KV-066: giá trị (giá vốn) trong kỳ theo loại chứng từ — vd. XH = giá trị xuất hủy (âm). */
              byTypeValue: Object.fromEntries(Object.entries(x.byTypeValue).map(([k, v]) => [k, vnd(v)])),
            }
          : {}),
      })),
    }
  }

  checkDay = checkDay

  // ───────────────────────── KV-067: báo cáo khách hàng / nhà cung cấp ─────────────────────────

  /** Kỳ báo cáo: trống = đầu tháng của `to` → `to` (mặc định hôm nay); tối đa 1 năm (như báo cáo bán hàng). */
  private period(q: { from?: string; to?: string }): { from: string; to: string } {
    const to = checkDay(q.to, 'to')
    const from = q.from ? checkDay(q.from, 'from') : `${to.slice(0, 8)}01`
    if (from > to) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
    if (addDays(from, 366) < to) throw new DomainError('VALIDATION_FAILED', 'Tối đa 1 năm mỗi lần xem')
    return { from, to }
  }

  /** CR-060: giá nhập chỉ trả khi có `purchasing.price.view` ở MỌI chi nhánh trong phạm vi. */
  async seesPurchasePrices(a: AuthContext, sc: ReportScope): Promise<boolean> {
    if (a.isOwner) return true
    for (const b of sc.branchIds) {
      const perms =
        b === a.branchId
          ? a.permissions
          : (await this.perms.branchAccess(this.pool, a.userId, b, false)).permissions
      if (!perms.has('purchasing.price.view')) return false
    }
    return true
  }

  /**
   * KV-067: công nợ theo kỳ (như KiotViet "Báo cáo khách hàng / NCC · Công nợ") — mỗi đối tác: nợ đầu kỳ, ghi tăng, ghi giảm,
   * nợ cuối kỳ. Đọc sổ công nợ `partner_ledger` của chi nhánh trong phạm vi: đầu kỳ = Σ trước `from`; tăng / giảm = Σ dòng
   * dương / âm trong kỳ (hủy chứng từ ghi đảo ở ngày hủy — QĐ-11); cuối kỳ = đầu + tăng − giảm. NCC: dương = mình nợ NCC.
   */
  async partnerDebt(
    sc: ReportScope,
    q: { partnerType: 'CUSTOMER' | 'SUPPLIER'; from?: string; to?: string; q?: string; groupId?: string },
  ) {
    const { from, to } = this.period(q)
    const table = q.partnerType === 'CUSTOMER' ? 'customers' : 'suppliers'
    const params: unknown[] = [q.partnerType, sc.branchIds, from, to]
    let where = ''
    if (q.q?.trim()) {
      params.push(q.q.trim())
      where = ` AND ${textMatchSql(['p.code', 'p.name'], `$${params.length}`)}`
    }
    if (q.groupId) {
      params.push(q.groupId)
      where +=
        q.partnerType === 'CUSTOMER'
          ? ` AND p.id::text IN (${CUSTOMER_IN_GROUP(`$${params.length}`)})`
          : ` AND p.group_id = $${params.length}::uuid`
    }
    const day = `(l.txn_time AT TIME ZONE ${TZ})::date`
    const r = await this.pool.query<Record<string, string | null>>(
      `WITH l AS (
         SELECT l.partner_id,
                COALESCE(SUM(l.amount_change) FILTER (WHERE ${day} < $3), 0) AS opening,
                COALESCE(SUM(l.amount_change) FILTER (WHERE ${day} >= $3 AND l.amount_change > 0), 0) AS inc,
                COALESCE(-SUM(l.amount_change) FILTER (WHERE ${day} >= $3 AND l.amount_change < 0), 0) AS dec
         FROM partner_ledger l
         WHERE l.partner_type = $1 AND l.branch_id = ANY($2) AND ${day} <= $4
         GROUP BY l.partner_id)
       SELECT p.id, p.code, p.name, l.opening::text AS opening, l.inc::text AS inc, l.dec::text AS dec
       FROM l JOIN ${table} p ON p.id = l.partner_id
       WHERE (l.opening <> 0 OR l.inc <> 0 OR l.dec <> 0)${where}
       ORDER BY l.opening + l.inc - l.dec DESC, p.code LIMIT 5000`,
      params,
    )
    return {
      from,
      to,
      partnerType: q.partnerType,
      items: r.rows.map((x) => {
        const opening = n(x.opening)
        const increase = n(x.inc)
        const decrease = n(x.dec)
        return {
          partnerId: x.id!,
          code: x.code!,
          name: x.name!,
          opening: s(opening),
          increase: s(increase),
          decrease: s(decrease),
          closing: s(opening.plus(increase).minus(decrease)),
        }
      }),
    }
  }

  /** KV-067: bán hàng theo khách (như KiotViet "Báo cáo khách hàng · Bán hàng"); khách lẻ gộp 1 dòng. */
  async customerSales(sc: ReportScope, q: { from?: string; to?: string; groupId?: string }, mine?: string) {
    const { from, to } = this.period(q)
    return {
      from,
      to,
      showCost: sc.cost,
      items: await this.salesByDoc(sc, from, to, 'customer', mine, q.groupId),
    }
  }

  /**
   * KV-067: nhập hàng theo NCC (như KiotViet "Báo cáo nhà cung cấp · Nhập hàng"). Giá trị nhập = tiền hàng sau giảm giá phiếu
   * nhập; giá trị trả = tiền hàng trả của phiếu trả hàng nhập. Phiếu hủy ghi âm ở ngày hủy. `prices` = false → bỏ số tiền (CR-060).
   */
  async supplierPurchases(
    sc: ReportScope,
    q: { from?: string; to?: string; groupId?: string },
    prices: boolean,
  ) {
    const { from, to } = this.period(q)
    const params: unknown[] = [sc.branchIds, from, to]
    let inGroup = ''
    if (q.groupId) {
      params.push(q.groupId)
      inGroup = ` AND s.group_id = $${params.length}::uuid`
    }
    const pq = `(SELECT COALESCE(SUM(l.qty), 0) FROM purchase_receipt_lines l WHERE l.receipt_id = p.id)`
    const rq = `(SELECT COALESCE(SUM(l.qty), 0) FROM purchase_return_lines l WHERE l.return_id = r.id)`
    const r = await this.pool.query<Record<string, string | null>>(
      `WITH docs AS (
         SELECT p.supplier_id AS k, p.total_goods - p.discount AS v, 0::numeric AS rv, 1 AS pc, 0 AS rc,
                (p.txn_time AT TIME ZONE ${TZ})::date AS d, ${pq} AS q, 0::numeric AS rq
         FROM purchase_receipts p WHERE p.branch_id = ANY($1) AND p.status IN ('COMPLETED','CANCELLED')
         UNION ALL
         SELECT p.supplier_id, -(p.total_goods - p.discount), 0, -1, 0, (p.cancelled_at AT TIME ZONE ${TZ})::date,
                -${pq}, 0
         FROM purchase_receipts p WHERE p.branch_id = ANY($1) AND p.status = 'CANCELLED'
         UNION ALL
         SELECT r.supplier_id, 0, r.total_return, 0, 1, (r.txn_time AT TIME ZONE ${TZ})::date, 0, ${rq}
         FROM purchase_returns r WHERE r.branch_id = ANY($1) AND r.status IN ('COMPLETED','CANCELLED')
         UNION ALL
         SELECT r.supplier_id, 0, -r.total_return, 0, -1, (r.cancelled_at AT TIME ZONE ${TZ})::date, 0, -${rq}
         FROM purchase_returns r WHERE r.branch_id = ANY($1) AND r.status = 'CANCELLED'
       )
       SELECT d.k::text AS k, s.code, s.name, SUM(d.v)::text AS v, SUM(d.rv)::text AS rv,
              SUM(d.pc)::text AS pc, SUM(d.rc)::text AS rc, SUM(d.q)::text AS q, SUM(d.rq)::text AS rq
       FROM docs d LEFT JOIN suppliers s ON s.id = d.k
       WHERE d.d BETWEEN $2 AND $3${inGroup}
       GROUP BY d.k, s.code, s.name
       HAVING SUM(d.v) <> 0 OR SUM(d.rv) <> 0 OR SUM(d.pc) <> 0 OR SUM(d.rc) <> 0
       ORDER BY SUM(d.v) - SUM(d.rv) DESC, s.code LIMIT 5000`,
      params,
    )
    return {
      from,
      to,
      ...(prices ? {} : { priceHidden: true }),
      items: r.rows.map((x) => {
        const v = n(x.v)
        const rv = n(x.rv)
        return {
          key: x.k ?? '',
          label: x.code ? `${x.code} — ${x.name}` : 'Không ghi nhà cung cấp',
          receiptCount: s(n(x.pc)),
          returnCount: s(n(x.rc)),
          qty: s(n(x.q)),
          returnQty: s(n(x.rq)),
          ...(prices ? { purchaseValue: s(v), returnValue: s(rv), netValue: s(v.minus(rv)) } : {}),
        }
      }),
    }
  }

  /**
   * KV-066 / KV-067: hàng theo đối tác (như KiotViet "Hàng bán theo khách", "Khách / nhân viên theo hàng bán", "Hàng nhập theo
   * NCC", "NCC theo hàng nhập") — mỗi dòng = 1 đối tác × 1 mặt hàng (đơn vị giao dịch): SL, giá trị, SL trả, giá trị trả.
   * Đọc dòng chứng từ; chứng từ hủy ghi âm ở ngày hủy (QĐ-11) → cộng lại khớp báo cáo theo đối tác. `mine`: chỉ hóa đơn mình
   * bán (CR-059); `prices` = false (NCC, thiếu quyền xem giá nhập) → bỏ số tiền (CR-060).
   */
  async partnerProducts(
    sc: ReportScope,
    q: {
      dim: 'customer' | 'staff' | 'supplier'
      from?: string
      to?: string
      q?: string
      partnerId?: string
      groupId?: string
      categoryId?: string
    },
    o: { mine?: string; prices: boolean },
  ) {
    const { from, to } = this.period(q)
    const params: unknown[] = [sc.branchIds, from, to]
    const filter = productFilter(params, q.q, q.categoryId)
    let where = ''
    const push = (v: unknown) => {
      params.push(v)
      return `$${params.length}`
    }
    let lines: string
    let partner: string
    if (q.dim === 'supplier') {
      const v = `(l.line_amount - l.line_discount - l.allocated_discount)`
      lines = `
         SELECT d.supplier_id::text AS k, l.product_id, l.qty AS q, ${v} AS v, 0::numeric AS rq, 0::numeric AS rv,
                (d.txn_time AT TIME ZONE ${TZ})::date AS day
         FROM purchase_receipts d JOIN purchase_receipt_lines l ON l.receipt_id = d.id
         WHERE d.branch_id = ANY($1) AND d.status IN ('COMPLETED','CANCELLED')
         UNION ALL
         SELECT d.supplier_id::text, l.product_id, -l.qty, -${v}, 0, 0, (d.cancelled_at AT TIME ZONE ${TZ})::date
         FROM purchase_receipts d JOIN purchase_receipt_lines l ON l.receipt_id = d.id
         WHERE d.branch_id = ANY($1) AND d.status = 'CANCELLED'
         UNION ALL
         SELECT d.supplier_id::text, l.product_id, 0, 0, l.qty, l.return_value, (d.txn_time AT TIME ZONE ${TZ})::date
         FROM purchase_returns d JOIN purchase_return_lines l ON l.return_id = d.id
         WHERE d.branch_id = ANY($1) AND d.status IN ('COMPLETED','CANCELLED')
         UNION ALL
         SELECT d.supplier_id::text, l.product_id, 0, 0, -l.qty, -l.return_value, (d.cancelled_at AT TIME ZONE ${TZ})::date
         FROM purchase_returns d JOIN purchase_return_lines l ON l.return_id = d.id
         WHERE d.branch_id = ANY($1) AND d.status = 'CANCELLED'`
      partner = `LEFT JOIN (SELECT id::text AS id, code, name FROM suppliers) w ON w.id = x.k`
      if (q.groupId)
        where += ` AND x.k IN (SELECT id::text FROM suppliers WHERE group_id = ${push(q.groupId)}::uuid)`
    } else {
      const staff = q.dim === 'staff'
      const ik = staff ? 'i.sold_by::text' : `COALESCE(i.customer_id::text, '')`
      const rk = staff
        ? 'COALESCE(oi.sold_by, r.received_by, r.created_by)::text'
        : `COALESCE(COALESCE(r.customer_id, oi.customer_id)::text, '')`
      let im = ''
      let rm = ''
      if (o.mine) {
        const m = push(o.mine)
        im = ` AND i.sold_by = ${m}`
        rm = ` AND COALESCE(oi.sold_by, r.received_by, r.created_by) = ${m}`
      }
      lines = `
         SELECT ${ik} AS k, l.product_id, l.qty AS q, l.pre_tax_amount AS v, 0::numeric AS rq, 0::numeric AS rv,
                (i.txn_time AT TIME ZONE ${TZ})::date AS day
         FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id
         WHERE i.branch_id = ANY($1) AND i.status IN ('COMPLETED','CANCELLED')${im}
         UNION ALL
         SELECT ${ik}, l.product_id, -l.qty, -l.pre_tax_amount, 0, 0, (i.cancelled_at AT TIME ZONE ${TZ})::date
         FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id
         WHERE i.branch_id = ANY($1) AND i.status = 'CANCELLED'${im}
         UNION ALL
         SELECT ${rk}, l.product_id, 0, 0, l.qty, l.refund_pre_tax, (r.txn_time AT TIME ZONE ${TZ})::date
         FROM sales_returns r LEFT JOIN invoices oi ON oi.id = r.invoice_id
         JOIN sales_return_lines l ON l.sales_return_id = r.id
         WHERE r.branch_id = ANY($1) AND r.status IN ('COMPLETED','CANCELLED')${rm}
         UNION ALL
         SELECT ${rk}, l.product_id, 0, 0, -l.qty, -l.refund_pre_tax, (r.cancelled_at AT TIME ZONE ${TZ})::date
         FROM sales_returns r LEFT JOIN invoices oi ON oi.id = r.invoice_id
         JOIN sales_return_lines l ON l.sales_return_id = r.id
         WHERE r.branch_id = ANY($1) AND r.status = 'CANCELLED'${rm}`
      partner = staff
        ? `LEFT JOIN (SELECT id::text AS id, ''::text AS code, display_name AS name FROM users) w ON w.id = x.k`
        : `LEFT JOIN (SELECT id::text AS id, code, name FROM customers) w ON w.id = x.k`
      if (q.groupId && !staff) where += ` AND x.k IN (${CUSTOMER_IN_GROUP(push(q.groupId))})`
    }
    if (q.partnerId) where += ` AND x.k = ${push(q.partnerId)}`
    const r = await this.pool.query<Record<string, string | null>>(
      `WITH x AS (${lines})
       SELECT x.k, w.code AS pcode, w.name AS pname, p.id::text AS product_id, p.code, p.name,
              SUM(x.q)::text AS q, SUM(x.v)::text AS v, SUM(x.rq)::text AS rq, SUM(x.rv)::text AS rv
       FROM x JOIN products p ON p.id = x.product_id ${partner}
       WHERE x.day BETWEEN $2 AND $3${where}${filter}
       GROUP BY x.k, w.code, w.name, p.id, p.code, p.name
       HAVING SUM(x.q) <> 0 OR SUM(x.rq) <> 0 OR SUM(x.v) <> 0 OR SUM(x.rv) <> 0
       ORDER BY w.name NULLS FIRST, x.k, SUM(x.v) - SUM(x.rv) DESC, p.code LIMIT 5000`,
      params,
    )
    const none = q.dim === 'supplier' ? 'Không ghi nhà cung cấp' : q.dim === 'customer' ? 'Khách lẻ' : ''
    return {
      from,
      to,
      dim: q.dim,
      ...(o.prices ? {} : { priceHidden: true }),
      items: r.rows.map((x) => {
        const v = n(x.v)
        const rv = n(x.rv)
        return {
          partnerKey: x.k ?? '',
          partner: x.pname ? (x.pcode ? `${x.pcode} — ${x.pname}` : x.pname) : none,
          productId: x.product_id!,
          code: x.code!,
          name: x.name!,
          qty: s(n(x.q)),
          returnQty: s(n(x.rq)),
          ...(o.prices ? { value: s(v), returnValue: s(rv), netValue: s(v.minus(rv)) } : {}),
        }
      }),
    }
  }
}
