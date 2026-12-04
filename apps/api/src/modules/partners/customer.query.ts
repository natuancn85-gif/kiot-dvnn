/**
 * Hàm đọc công khai về khách hàng cho bán hàng / sổ quỹ (S10 việc 5): tìm khách để bán (chỉ chi nhánh đang làm — QĐ-09),
 * thông tin khách khi lập hóa đơn (nợ, điểm, hạn mức, nhóm, cờ quá hạn), kiểm hạn mức nợ.
 */
import { DomainError } from '@kiot/contracts'
import { type Money, money, toD } from '@kiot/domain-core'
import { PartnerQuery, type Queryable } from '@kiot/posting-engine'
import { textMatchSql } from '../platform'

export interface CustomerForSale {
  id: string
  code: string
  name: string
  phone: string | null
  branchId: string
  status: 'ACTIVE' | 'INACTIVE'
  debt: string
  unallocatedCredit: string
  points: string
  debtLimit: string | null
  debtDaysLimit: number | null
  /** Số ngày từ chứng từ còn nợ cũ nhất. */
  debtDays: number | null
  overDebtLimit: boolean
  overDebtDays: boolean
  groups: { id: string; name: string; discount: string | null; discountRatio: string | null }[]
}

export interface DebtLimitCheck {
  /** Vượt hạn mức số tiền hoặc số ngày nếu ghi thêm `extraDebt`. */
  exceeded: boolean
  reason: string | null
  debtAfter: Money
}

const DAY = 86_400_000

async function load(db: Queryable, where: string, params: unknown[], limit: number) {
  const r = await db.query<Record<string, unknown>>(
    `SELECT c.id, c.code, c.name, c.phone, c.branch_id, c.status, c.debt_limit::text AS debt_limit, c.debt_days_limit,
       COALESCE((SELECT json_agg(json_build_object('id', g.id, 'name', g.name, 'discount', g.discount::text,
                   'discountRatio', g.discount_ratio::text) ORDER BY g.name)
                 FROM customer_group_members m JOIN customer_groups g ON g.id = m.group_id
                 WHERE m.customer_id = c.id AND NOT m.removed AND g.deleted_at IS NULL), '[]'::json) AS groups
     FROM customers c WHERE c.deleted_at IS NULL AND c.merged_into_id IS NULL AND ${where} LIMIT ${limit}`,
    params,
  )
  const stats = await PartnerQuery.customerStats(
    db,
    r.rows.map((x) => x.id as string),
  )
  const now = Date.now()
  return r.rows.map((x): CustomerForSale => {
    const st = stats.get(x.id as string)!
    const limitAmt = x.debt_limit === null ? null : toD(x.debt_limit as string)
    const days = st.oldestOpenDebtAt ? Math.trunc((now - st.oldestOpenDebtAt.getTime()) / DAY) : null
    const dl = (x.debt_days_limit as number) ?? null
    return {
      id: x.id as string,
      code: x.code as string,
      name: x.name as string,
      phone: (x.phone as string) ?? null,
      branchId: x.branch_id as string,
      status: x.status as CustomerForSale['status'],
      debt: st.debt.toString(),
      unallocatedCredit: st.unallocatedCredit.toString(),
      points: st.points.toString(),
      debtLimit: limitAmt?.toString() ?? null,
      debtDaysLimit: dl,
      debtDays: days,
      overDebtLimit: limitAmt !== null && st.debt.gt(limitAmt),
      overDebtDays: dl !== null && days !== null && days > dl,
      groups: (x.groups as CustomerForSale['groups']).map((g) => ({
        ...g,
        discount: g.discount === null ? null : toD(g.discount).toString(),
        discountRatio: g.discountRatio === null ? null : toD(g.discountRatio).toString(),
      })),
    }
  })
}

export const CustomerQuery = {
  /** Tìm khách để bán / thu nợ: tên, mã, SĐT — CHỈ khách đang hoạt động của chi nhánh đang làm việc. */
  async searchForSale(db: Queryable, branchId: string, q: string, limit = 20): Promise<CustomerForSale[]> {
    const t = q.trim()
    if (!t) return []
    return load(
      db,
      `c.branch_id = $1 AND c.status = 'ACTIVE' AND (c.phone = $2 OR c.sub_phone = $2 OR lower(c.code) = lower($2)
         OR ${textMatchSql(['c.code', 'c.name', 'c.phone', 'c.sub_phone'], '$2')})
       ORDER BY (c.phone = $2 OR lower(c.code) = lower($2)) DESC, c.name`,
      [branchId, t],
      Math.min(limit, 50),
    )
  },

  /** Khách khi lập chứng từ: phải có, chưa xóa, cùng chi nhánh (QĐ-09). */
  async getForSale(db: Queryable, id: string, branchId: string): Promise<CustomerForSale> {
    const [c] = await load(db, `c.id = $1`, [id], 1)
    if (!c) throw new DomainError('NOT_FOUND', 'Không tìm thấy khách hàng')
    if (c.branchId !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', 'Khách thuộc chi nhánh khác (QĐ-09)')
    return c
  },

  /**
   * Kiểm hạn mức nợ khi ghi thêm `extraDebt` (06: hạn mức số tiền + số ngày nợ). Không gọi cho hóa đơn offline, hủy chứng từ.
   * Trả kết quả — bên gọi quyết định cảnh báo / chặn theo thiết lập debt_limit_mode.
   */
  async checkDebtLimit(
    db: Queryable,
    customerId: string,
    extraDebt: Money | string,
  ): Promise<DebtLimitCheck> {
    const [c] = await load(db, `c.id = $1`, [customerId], 1)
    if (!c) throw new DomainError('NOT_FOUND', 'Không tìm thấy khách hàng')
    const extra = money(extraDebt)
    const after = money(toD(c.debt).plus(extra))
    if (!extra.gt(0)) return { exceeded: false, reason: null, debtAfter: after }
    if (c.debtLimit !== null && after.gt(c.debtLimit))
      return {
        exceeded: true,
        reason: `Nợ sau giao dịch ${after.toString()} vượt hạn mức ${c.debtLimit}`,
        debtAfter: after,
      }
    if (c.overDebtDays)
      return {
        exceeded: true,
        reason: `Khách đang nợ quá ${c.debtDaysLimit} ngày (khoản nợ cũ nhất ${c.debtDays} ngày)`,
        debtAfter: after,
      }
    return { exceeded: false, reason: null, debtAfter: after }
  },
}
