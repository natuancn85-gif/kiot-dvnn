/**
 * Thuế & sổ sách kế toán hộ kinh doanh (CR-037). Học theo nghiệp vụ mục "Thuế & Kế toán" của KiotViet:
 * dữ liệu bán hàng → tự lên sổ (Thông tư 152/2025/TT-BTC) và số liệu tờ khai thuế quý / năm; người dùng tải về / in để nộp.
 *
 * - Mỗi chi nhánh = 1 địa điểm kinh doanh: thông tin người nộp thuế, phương pháp tính thuế lưu ở `tax_profiles`.
 * - Ngành nghề (tỷ lệ % GTGT / TNCN) gán theo nhóm hàng (`tax_category_groups`); nhóm con chưa gán theo nhóm cha → mặc định.
 * - Số liệu gốc đọc qua `TaxBooksQuery` / `ReportsService` (module reports) — module này không đọc bảng sổ.
 * - Giá vốn (sổ S2c, S2d, phương pháp lợi nhuận) chỉ khi người xem có quyền xem giá vốn (cost.view).
 */
import { Inject, Injectable } from '@nestjs/common'
import { DomainError } from '@kiot/contracts'
import {
  D,
  type Decimal,
  HKD_TAX_GROUPS,
  type HkdGroupCode,
  type HkdMethod,
  type HkdQuarterResult,
  computeHkdQuarter,
  hkdGroup,
  hkdProfitRate,
  isHkdGroup,
  roundMoney,
  toD,
} from '@kiot/domain-core'
import { DB_POOL, type DbPool, withTx } from '../../db.provider'
import { AuditService, type AuthContext, newId } from '../platform'
import { ReportsService, type ReportScope, TaxBooksQuery } from '../reports'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const s = (d: Decimal) => d.toString()

export const BOOKS = ['S1a', 'S2a', 'S2b', 'S2c', 'S2d', 'S2e'] as const
export type BookCode = (typeof BOOKS)[number]
export const BOOK_TITLES: Record<BookCode, string> = {
  S1a: 'Sổ doanh thu bán hàng hóa, dịch vụ (S1a-HKD)',
  S2a: 'Sổ doanh thu bán hàng hóa, dịch vụ (S2a-HKD)',
  S2b: 'Sổ doanh thu bán hàng hóa, dịch vụ (S2b-HKD)',
  S2c: 'Sổ chi tiết doanh thu, chi phí (S2c-HKD)',
  S2d: 'Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa (S2d-HKD)',
  S2e: 'Sổ chi tiết tiền (S2e-HKD)',
}

export interface TaxProfileDto {
  branchId: string
  branchName: string
  taxpayerType: 'HOUSEHOLD' | 'ENTERPRISE'
  hkdMethod: HkdMethod
  taxpayerName: string | null
  taxCode: string | null
  address: string | null
  phone: string | null
  email: string | null
  bankAccount: string | null
  taxOffice: string | null
  defaultGroup: HkdGroupCode
  /** Chưa lưu lần nào (giá trị mặc định). */
  isDefault: boolean
}
export type TaxProfileInput = Partial<Omit<TaxProfileDto, 'branchId' | 'branchName' | 'isDefault'>>

export interface DeclarationDto {
  id: string
  code: string
  branchId: string
  form: 'HKD_QUARTER' | 'HKD_YEAR'
  year: number
  quarter: number | null
  revision: number
  status: 'DRAFT' | 'SUBMITTED'
  revenue: string
  vat: string
  pit: string
  note: string | null
  createdAt: string
  submittedAt: string | null
  data?: unknown
}

function quarterRange(year: number, q: number): [string, string] {
  const m1 = (q - 1) * 3 + 1
  const m3 = m1 + 2
  const last = new Date(Date.UTC(year, m3, 0)).getUTCDate()
  const mm = (m: number) => (m < 10 ? `0${m}` : `${m}`)
  return [`${year}-${mm(m1)}-01`, `${year}-${mm(m3)}-${last}`]
}
const quarterOf = (date: string) => {
  const m = date.slice(5, 7)
  return m <= '03' ? 1 : m <= '06' ? 2 : m <= '09' ? 3 : 4
}
function checkRange(from?: string, to?: string): [string, string] {
  if (!from || !to || !DAY.test(from) || !DAY.test(to))
    throw new DomainError('VALIDATION_FAILED', 'Chọn từ ngày, đến ngày (YYYY-MM-DD)')
  if (from > to) throw new DomainError('VALIDATION_FAILED', 'Từ ngày phải trước đến ngày')
  if (from.slice(0, 4) !== to.slice(0, 4))
    throw new DomainError('VALIDATION_FAILED', 'Sổ kế toán mở theo năm — chọn kỳ trong cùng 1 năm')
  return [from, to]
}

@Injectable()
export class TaxService {
  constructor(
    @Inject(DB_POOL) private readonly pool: DbPool,
    private readonly reports: ReportsService,
    private readonly books: TaxBooksQuery,
    private readonly audit: AuditService,
  ) {}

  /** Phạm vi 1 chi nhánh (hộ kinh doanh khai theo địa điểm) + kiểm quyền ở chi nhánh đó. */
  async scope(a: AuthContext, perm: string, branchId?: string): Promise<ReportScope & { branchId: string }> {
    if (branchId && (branchId === 'all' || branchId.includes(',')))
      throw new DomainError('VALIDATION_FAILED', 'Sổ sách / tờ khai lập cho từng chi nhánh')
    const sc = await this.reports.scope(a, perm, branchId)
    return { ...sc, branchId: sc.branchIds[0]! }
  }

  // ───────────────────────── thông tin người nộp thuế ─────────────────────────
  async profile(branchId: string): Promise<TaxProfileDto> {
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT b.id AS bid, b.name AS bname, b.address AS baddr, b.phone AS bphone, t.*
       FROM branches b LEFT JOIN tax_profiles t ON t.branch_id = b.id WHERE b.id = $1`,
      [branchId],
    )
    const x = r.rows[0]
    if (!x) throw new DomainError('NOT_FOUND', 'Không tìm thấy chi nhánh')
    const str = (k: string) => (x[k] as string | null) ?? null
    return {
      branchId,
      branchName: x.bname as string,
      taxpayerType: (str('taxpayer_type') as 'HOUSEHOLD' | 'ENTERPRISE') ?? 'HOUSEHOLD',
      hkdMethod: (str('hkd_method') as HkdMethod) ?? 'RATE',
      taxpayerName: str('taxpayer_name'),
      taxCode: str('tax_code'),
      address: str('address') ?? str('baddr'),
      phone: str('phone') ?? str('bphone'),
      email: str('email'),
      bankAccount: str('bank_account'),
      taxOffice: str('tax_office'),
      defaultGroup: (str('default_group') as HkdGroupCode) ?? 'GOODS',
      isDefault: x.branch_id === null || x.branch_id === undefined,
    }
  }

  async saveProfile(a: AuthContext, branchId: string, b: TaxProfileInput): Promise<TaxProfileDto> {
    if (b.defaultGroup && !isHkdGroup(b.defaultGroup))
      throw new DomainError('VALIDATION_FAILED', 'Ngành nghề không hợp lệ')
    if (b.taxCode && !/^(\d{10}(-\d{3})?|\d{12})$/.test(b.taxCode.trim()))
      throw new DomainError(
        'VALIDATION_FAILED',
        'Mã số thuế gồm 10 số, 10 số-3 số, hoặc 12 số (số định danh)',
      )
    const before = await this.profile(branchId)
    const given = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) as TaxProfileInput
    const next = { ...before, ...given }
    const t = (v: string | null | undefined) => (v?.trim() ? v.trim() : null)
    await withTx(this.pool, async (tx) => {
      await tx.query(
        `INSERT INTO tax_profiles(branch_id, taxpayer_type, hkd_method, taxpayer_name, tax_code, address, phone, email,
           bank_account, tax_office, default_group, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
         ON CONFLICT (branch_id) DO UPDATE SET taxpayer_type = EXCLUDED.taxpayer_type, hkd_method = EXCLUDED.hkd_method,
           taxpayer_name = EXCLUDED.taxpayer_name, tax_code = EXCLUDED.tax_code, address = EXCLUDED.address,
           phone = EXCLUDED.phone, email = EXCLUDED.email, bank_account = EXCLUDED.bank_account,
           tax_office = EXCLUDED.tax_office, default_group = EXCLUDED.default_group, updated_by = EXCLUDED.updated_by,
           updated_at = now()`,
        [
          branchId,
          next.taxpayerType,
          next.hkdMethod,
          t(next.taxpayerName),
          t(next.taxCode),
          t(next.address),
          t(next.phone),
          t(next.email),
          t(next.bankAccount),
          t(next.taxOffice),
          next.defaultGroup,
          a.userId,
        ],
      )
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: before.isDefault ? 'CREATE' : 'UPDATE',
        entityType: 'tax_profile',
        entityId: branchId,
        entityCode: before.branchName,
        before: before.isDefault ? undefined : before,
        after: given,
        branchId,
      })
    })
    return this.profile(branchId)
  }

  // ───────────────────────── ngành nghề theo nhóm hàng ─────────────────────────
  async categoryGroups(branchId: string) {
    const prof = await this.profile(branchId)
    const r = await this.pool.query<{ id: string; name: string; parent_id: string | null; g: string | null }>(
      `SELECT c.id, c.name, c.parent_id, t.group_code AS g FROM categories c
       LEFT JOIN tax_category_groups t ON t.category_id = c.id WHERE c.deleted_at IS NULL ORDER BY c.name`,
    )
    const resolve = this.resolver(r.rows, prof.defaultGroup)
    return {
      groups: HKD_TAX_GROUPS,
      defaultGroup: prof.defaultGroup,
      categories: r.rows.map((c) => ({
        id: c.id,
        name: c.name,
        parentId: c.parent_id,
        groupCode: (c.g as HkdGroupCode | null) ?? null,
        effectiveGroup: resolve(c.id),
      })),
    }
  }

  async saveCategoryGroups(a: AuthContext, items: { categoryId: string; groupCode: string | null }[]) {
    for (const x of items)
      if (x.groupCode !== null && !isHkdGroup(x.groupCode))
        throw new DomainError('VALIDATION_FAILED', `Ngành nghề ${x.groupCode} không hợp lệ`)
    await withTx(this.pool, async (tx) => {
      for (const x of items) {
        if (x.groupCode === null)
          await tx.query(`DELETE FROM tax_category_groups WHERE category_id = $1`, [x.categoryId])
        else
          await tx.query(
            `INSERT INTO tax_category_groups(category_id, group_code, updated_by) VALUES ($1,$2,$3)
             ON CONFLICT (category_id) DO UPDATE SET group_code = EXCLUDED.group_code, updated_by = EXCLUDED.updated_by,
               updated_at = now()`,
            [x.categoryId, x.groupCode, a.userId],
          )
      }
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'UPDATE',
        entityType: 'tax_category_group',
        after: items,
      })
    })
  }

  /** Nhóm hàng → ngành nghề: gán trực tiếp → nhóm cha gần nhất có gán → mặc định chi nhánh. Hàng không nhóm → mặc định. */
  private resolver(rows: { id: string; parent_id: string | null; g: string | null }[], dflt: HkdGroupCode) {
    const byId = new Map(rows.map((r) => [r.id, r]))
    const memo = new Map<string, HkdGroupCode>()
    const go = (id: string | null, depth = 0): HkdGroupCode => {
      if (!id || depth > 20) return dflt
      const hit = memo.get(id)
      if (hit) return hit
      const c = byId.get(id)
      const g = c ? (c.g && isHkdGroup(c.g) ? c.g : go(c.parent_id, depth + 1)) : dflt
      memo.set(id, g)
      return g
    }
    return (id: string | null) => go(id)
  }

  private async groupResolver(branchId: string) {
    const prof = await this.profile(branchId)
    const r = await this.pool.query<{ id: string; parent_id: string | null; g: string | null }>(
      `SELECT c.id, c.parent_id, t.group_code AS g FROM categories c LEFT JOIN tax_category_groups t ON t.category_id = c.id`,
    )
    return { prof, resolve: this.resolver(r.rows, prof.defaultGroup) }
  }

  /** Doanh thu tính thuế theo ngày × ngành (+ phụ thu vào ngành mặc định) và giá vốn theo ngày. */
  private async revenueDaily(branchId: string, from: string, to: string) {
    const { prof, resolve } = await this.groupResolver(branchId)
    const [rows, sur] = await Promise.all([
      this.books.revenueByDayCategory(branchId, from, to),
      this.books.surchargeByDay(branchId, from, to),
    ])
    const rev = new Map<string, Map<HkdGroupCode, Decimal>>()
    const cogs = new Map<string, Decimal>()
    const add = (d: string, g: HkdGroupCode, v: Decimal) => {
      const m = rev.get(d) ?? new Map<HkdGroupCode, Decimal>()
      m.set(g, (m.get(g) ?? new D(0)).plus(v))
      rev.set(d, m)
    }
    for (const x of rows) {
      add(x.date, resolve(x.categoryId), toD(x.revenue))
      cogs.set(x.date, (cogs.get(x.date) ?? new D(0)).plus(x.cogs))
    }
    for (const x of sur) add(x.date, prof.defaultGroup, toD(x.amount))
    return { prof, rev, cogs }
  }

  // ───────────────────────── sổ sách ─────────────────────────
  async book(sc: ReportScope & { branchId: string }, code: BookCode, from?: string, to?: string) {
    const [f, t] = checkRange(from, to)
    const prof = await this.profile(sc.branchId)
    const head = {
      book: code,
      title: BOOK_TITLES[code],
      from: f,
      to: t,
      taxpayer: {
        name: prof.taxpayerName ?? prof.branchName,
        taxCode: prof.taxCode,
        address: prof.address,
        branchName: prof.branchName,
      },
    }
    const needCost = code === 'S2c' || code === 'S2d'
    if (needCost && !sc.cost)
      throw new DomainError('PERMISSION_DENIED', 'Sổ này có giá vốn — cần quyền xem giá vốn')
    switch (code) {
      case 'S1a':
      case 'S2a':
      case 'S2b':
        return { ...head, ...(await this.revenueBook(sc.branchId, code, f, t)) }
      case 'S2c':
        return { ...head, ...(await this.incomeExpenseBook(sc.branchId, f, t)) }
      case 'S2d': {
        const sm = await this.reports.stockMovement(sc, { from: f, to: t })
        return {
          ...head,
          items: sm.items.map((x) => ({
            productId: x.productId,
            code: x.code,
            name: x.name,
            unitName: x.unitName,
            openingQty: x.openingQty,
            openingValue: x.openingValue ?? '0',
            inQty: x.inQty,
            inValue: x.inValue ?? '0',
            outQty: x.outQty,
            outValue: x.outValue ?? '0',
            closingQty: x.closingQty,
            closingValue: x.closingValue ?? '0',
          })),
        }
      }
      case 'S2e': {
        const one = async (kind: 'CASH' | 'BANK') => {
          const b = await this.books.cashBook(sc.branchId, f, t, kind)
          let tin = new D(0)
          let tout = new D(0)
          for (const l of b.lines) {
            if (l.direction === 'IN') tin = tin.plus(l.amount)
            else tout = tout.plus(l.amount)
          }
          return {
            opening: b.opening,
            lines: b.lines,
            totalIn: s(tin),
            totalOut: s(tout),
            closing: s(toD(b.opening).plus(tin).minus(tout)),
          }
        }
        return { ...head, cash: await one('CASH'), bank: await one('BANK') }
      }
    }
  }

  private async revenueBook(branchId: string, code: 'S1a' | 'S2a' | 'S2b', from: string, to: string) {
    const { rev } = await this.revenueDaily(branchId, from, to)
    const days = [...rev.keys()].sort()
    const label = (d: string) => `Doanh thu bán hàng ngày ${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
    if (code === 'S1a') {
      const rows = days
        .map((d) => ({
          date: d,
          description: label(d),
          amount: s([...rev.get(d)!.values()].reduce((a, v) => a.plus(v), new D(0))),
        }))
        .filter((r) => !toD(r.amount).isZero())
      return { rows, total: s(rows.reduce((a, r) => a.plus(r.amount), new D(0))) }
    }
    const groups = HKD_TAX_GROUPS.map((g) => {
      const rows = days
        .map((d) => ({ date: d, description: label(d), amount: s(rev.get(d)!.get(g.code) ?? new D(0)) }))
        .filter((r) => !toD(r.amount).isZero())
      const total = rows.reduce((a, r) => a.plus(r.amount), new D(0))
      return {
        group: g.code,
        label: g.label,
        vatRate: g.vatRate,
        pitRate: g.pitRate,
        rows,
        revenue: s(total),
        vat: s(D.max(roundMoney(total.times(g.vatRate).div(100)), 0)),
        ...(code === 'S2a' ? { pit: s(D.max(roundMoney(total.times(g.pitRate).div(100)), 0)) } : {}),
      }
    }).filter((g) => g.rows.length > 0)
    return {
      groups,
      revenue: s(groups.reduce((a, g) => a.plus(g.revenue), new D(0))),
      note: 'Thuế trong sổ = doanh thu × tỷ lệ, chưa trừ ngưỡng 500 triệu/năm. Số phải nộp của kỳ xem ở Tờ khai thuế.',
    }
  }

  private async incomeExpenseBook(branchId: string, from: string, to: string) {
    const [{ rev, cogs }, exp] = await Promise.all([
      this.revenueDaily(branchId, from, to),
      this.books.expenses(branchId, from, to),
    ])
    const days = [...new Set([...rev.keys(), ...cogs.keys()])].sort()
    const fmt = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
    const revenueRows = days
      .map((d) => ({
        date: d,
        description: `Doanh thu bán hàng ngày ${fmt(d)}`,
        amount: s([...(rev.get(d)?.values() ?? [])].reduce((a, v) => a.plus(v), new D(0))),
      }))
      .filter((r) => !toD(r.amount).isZero())
    const expenseRows = [
      ...days
        .map((d) => ({
          date: d,
          code: null as string | null,
          description: `Giá vốn hàng bán ngày ${fmt(d)}`,
          amount: s(roundMoney(cogs.get(d) ?? new D(0))),
        }))
        .filter((r) => !toD(r.amount).isZero()),
      ...exp.map((e) => ({
        date: e.date,
        code: e.code as string | null,
        description: [e.typeName, e.partnerName, e.note].filter(Boolean).join(' — '),
        amount: e.amount,
      })),
    ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    const revenue = revenueRows.reduce((a, r) => a.plus(r.amount), new D(0))
    const expenses = expenseRows.reduce((a, r) => a.plus(r.amount), new D(0))
    const income = revenue.minus(expenses)
    const rate = hkdProfitRate(revenue)
    return {
      revenueRows,
      expenseRows,
      revenue: s(revenue),
      expenses: s(expenses),
      income: s(income),
      pitRate: rate,
      pit: s(D.max(roundMoney(income.times(rate).div(100)), 0)),
      note: 'Chi phí = giá vốn hàng bán + phiếu chi có "Hạch toán vào kết quả kinh doanh". Thuế suất theo doanh thu trong kỳ xem.',
    }
  }

  // ───────────────────────── tờ khai ─────────────────────────
  /** Số liệu tờ khai: quý (01/CNKD theo quý) hoặc năm (tổng 4 quý; ≤ 500 triệu = thông báo doanh thu). */
  async declarationPreview(
    sc: ReportScope & { branchId: string },
    form: 'HKD_QUARTER' | 'HKD_YEAR',
    year: number,
    quarter?: number,
  ) {
    if (!Number.isInteger(year) || year < 2020 || year > 2100)
      throw new DomainError('VALIDATION_FAILED', 'Năm không hợp lệ')
    if (form === 'HKD_QUARTER' && (!quarter || quarter < 1 || quarter > 4))
      throw new DomainError('VALIDATION_FAILED', 'Chọn quý 1–4')
    const lastQ = form === 'HKD_QUARTER' ? quarter! : 4
    const [from] = quarterRange(year, 1)
    const [, to] = quarterRange(year, lastQ)
    const { prof, rev, cogs } = await this.revenueDaily(sc.branchId, from, to)
    const byQ: Record<number, Partial<Record<HkdGroupCode, Decimal>>> = {}
    for (const [d, m] of rev) {
      const q = quarterOf(d)
      const o = (byQ[q] ??= {})
      for (const [g, v] of m) o[g] = (o[g] ?? new D(0)).plus(v)
    }
    const method = prof.hkdMethod
    let expByQ: Record<number, Decimal> | null = null
    const needExpenses = method === 'PROFIT' || this.annual(byQ).gt('3000000000')
    if (needExpenses) {
      if (!sc.cost)
        throw new DomainError('PERMISSION_DENIED', 'Tính thuế theo lợi nhuận cần quyền xem giá vốn')
      expByQ = {}
      for (const [d, v] of cogs) expByQ[quarterOf(d)] = (expByQ[quarterOf(d)] ?? new D(0)).plus(roundMoney(v))
      for (const e of await this.books.expenses(sc.branchId, from, to))
        expByQ[quarterOf(e.date)] = (expByQ[quarterOf(e.date)] ?? new D(0)).plus(e.amount)
    }
    const run = (q: number): HkdQuarterResult =>
      computeHkdQuarter({ quarter: q, method, revenue: byQ, expenses: expByQ?.[q] ?? 0 })
    const quarters = form === 'HKD_QUARTER' ? [run(quarter!)] : [1, 2, 3, 4].map(run)
    const sum = (k: 'revenue' | 'vat' | 'pit') => quarters.reduce((a, x) => a.plus(x[k]), new D(0))
    const [pf, pt] = form === 'HKD_QUARTER' ? quarterRange(year, quarter!) : [from, to]
    const annual = this.annual(byQ)
    return {
      form,
      year,
      quarter: form === 'HKD_QUARTER' ? quarter! : null,
      from: pf,
      to: pt,
      taxpayer: prof,
      method,
      quarters,
      revenue: s(sum('revenue')),
      vat: s(sum('vat')),
      pit: s(sum('pit')),
      /** Cả năm ≤ 500 triệu: tờ khai năm chỉ là thông báo doanh thu (01/TKN-CNKD). */
      revenueNoticeOnly: form === 'HKD_YEAR' && annual.lte('500000000'),
      title:
        form === 'HKD_QUARTER'
          ? `Tờ khai thuế hộ kinh doanh — quý ${quarter}/${year}`
          : `Tờ khai / thông báo doanh thu năm ${year}`,
      note: 'Số liệu để điền tờ khai trên Cổng thuế điện tử (mẫu 01/CNKD theo quý; 01/TKN-CNKD cho năm). Doanh thu tính thuế gồm thuế, phụ thu, đã trừ hàng trả và hóa đơn hủy.',
    }
  }

  private annual(byQ: Record<number, Partial<Record<HkdGroupCode, Decimal>>>) {
    let t = new D(0)
    for (const q of [1, 2, 3, 4]) for (const v of Object.values(byQ[q] ?? {})) t = t.plus(v)
    return t
  }

  async listDeclarations(branchId: string, year?: number): Promise<DeclarationDto[]> {
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT id, code, branch_id, form, period_year, period_quarter, revision, status, revenue::text, vat_amount::text,
              pit_amount::text, note, created_at, submitted_at
       FROM tax_declarations WHERE branch_id = $1 AND ($2::int IS NULL OR period_year = $2)
       ORDER BY period_year DESC, COALESCE(period_quarter, 5) DESC, revision DESC`,
      [branchId, year ?? null],
    )
    return r.rows.map((x) => this.toDto(x))
  }

  private toDto(x: Record<string, unknown>, withData = false): DeclarationDto {
    return {
      id: x.id as string,
      code: x.code as string,
      branchId: x.branch_id as string,
      form: x.form as 'HKD_QUARTER' | 'HKD_YEAR',
      year: x.period_year as number,
      quarter: (x.period_quarter as number | null) ?? null,
      revision: x.revision as number,
      status: x.status as 'DRAFT' | 'SUBMITTED',
      revenue: toD(x.revenue as string).toString(),
      vat: toD(x.vat_amount as string).toString(),
      pit: toD(x.pit_amount as string).toString(),
      note: (x.note as string) ?? null,
      createdAt: (x.created_at as Date).toISOString(),
      submittedAt: x.submitted_at ? (x.submitted_at as Date).toISOString() : null,
      ...(withData ? { data: x.data } : {}),
    }
  }

  async getDeclaration(id: string): Promise<DeclarationDto> {
    const r = await this.pool.query<Record<string, unknown>>(
      `SELECT *, revenue::text, vat_amount::text, pit_amount::text FROM tax_declarations WHERE id = $1`,
      [id],
    )
    if (!r.rows[0]) throw new DomainError('NOT_FOUND', 'Không tìm thấy tờ khai')
    return this.toDto(r.rows[0], true)
  }

  /**
   * Lập tờ khai: chụp số liệu hiện tại. Kỳ đó còn bản nháp → ghi đè bản nháp; đã nộp → tạo tờ khai bổ sung (lần + 1).
   */
  async createDeclaration(
    a: AuthContext,
    sc: ReportScope & { branchId: string },
    b: { form: 'HKD_QUARTER' | 'HKD_YEAR'; year: number; quarter?: number; note?: string | null },
  ): Promise<DeclarationDto> {
    const data = await this.declarationPreview(sc, b.form, b.year, b.quarter)
    const q = b.form === 'HKD_QUARTER' ? b.quarter! : null
    const id = await withTx(this.pool, async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `tax-decl:${sc.branchId}:${b.form}:${b.year}:${q ?? 0}`,
      ])
      const last = (
        await tx.query<{ id: string; revision: number; status: string; code: string }>(
          `SELECT id, revision, status, code FROM tax_declarations
           WHERE branch_id = $1 AND form = $2 AND period_year = $3 AND COALESCE(period_quarter, 0) = $4
           ORDER BY revision DESC LIMIT 1`,
          [sc.branchId, b.form, b.year, q ?? 0],
        )
      ).rows[0]
      const vals = [
        s(toD(data.revenue)),
        s(toD(data.vat)),
        s(toD(data.pit)),
        JSON.stringify(data),
        b.note ?? null,
      ]
      if (last?.status === 'DRAFT') {
        await tx.query(
          `UPDATE tax_declarations SET revenue = $2, vat_amount = $3, pit_amount = $4, data = $5, note = $6, updated_at = now()
           WHERE id = $1`,
          [last.id, ...vals],
        )
        await this.audit.write(tx, a, {
          module: 'accounting',
          action: 'UPDATE',
          entityType: 'tax_declaration',
          entityId: last.id,
          entityCode: last.code,
          after: { revenue: data.revenue, vat: data.vat, pit: data.pit },
          branchId: sc.branchId,
        })
        return last.id
      }
      const nid = newId()
      const seq = (await tx.query<{ n: string }>(`SELECT nextval('tax_declaration_code_seq')::text AS n`))
        .rows[0]!.n
      const code = `TK${seq.padStart(6, '0')}`
      await tx.query(
        `INSERT INTO tax_declarations(id, code, branch_id, form, period_year, period_quarter, revision, status, revenue,
           vat_amount, pit_amount, data, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'DRAFT',$8,$9,$10,$11,$12,$13)`,
        [nid, code, sc.branchId, b.form, b.year, q, last ? last.revision + 1 : 0, ...vals, a.userId],
      )
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'CREATE',
        entityType: 'tax_declaration',
        entityId: nid,
        entityCode: code,
        after: {
          form: b.form,
          year: b.year,
          quarter: q,
          revenue: data.revenue,
          vat: data.vat,
          pit: data.pit,
        },
        branchId: sc.branchId,
      })
      return nid
    })
    return this.getDeclaration(id)
  }

  /** Đánh dấu đã nộp (người dùng nộp trên Cổng thuế điện tử rồi đánh dấu). Đã nộp thì không sửa / xóa. */
  async submitDeclaration(a: AuthContext, id: string): Promise<DeclarationDto> {
    await withTx(this.pool, async (tx) => {
      const r = await tx.query<{ code: string; branch_id: string }>(
        `UPDATE tax_declarations SET status = 'SUBMITTED', submitted_at = now(), submitted_by = $2, updated_at = now()
         WHERE id = $1 AND status = 'DRAFT' RETURNING code, branch_id`,
        [id, a.userId],
      )
      if (!r.rowCount) throw new DomainError('DOC_STATUS_INVALID', 'Tờ khai không ở trạng thái nháp')
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'POST',
        entityType: 'tax_declaration',
        entityId: id,
        entityCode: r.rows[0]!.code,
        branchId: r.rows[0]!.branch_id,
      })
    })
    return this.getDeclaration(id)
  }

  async deleteDeclaration(a: AuthContext, id: string): Promise<void> {
    await withTx(this.pool, async (tx) => {
      const r = await tx.query<{ code: string; branch_id: string }>(
        `DELETE FROM tax_declarations WHERE id = $1 AND status = 'DRAFT' RETURNING code, branch_id`,
        [id],
      )
      if (!r.rowCount) throw new DomainError('DOC_STATUS_INVALID', 'Chỉ xóa được tờ khai nháp')
      await this.audit.write(tx, a, {
        module: 'accounting',
        action: 'DELETE',
        entityType: 'tax_declaration',
        entityId: id,
        entityCode: r.rows[0]!.code,
        branchId: r.rows[0]!.branch_id,
      })
    })
  }

  groupLabel = (c: string) => hkdGroup(c).label
}
