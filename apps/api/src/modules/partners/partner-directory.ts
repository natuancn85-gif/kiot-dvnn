/** Tra đối tác (khách / NCC) cho module khác: kiểm tồn tại, cùng chi nhánh (QĐ-09), đang hoạt động. */
import { DomainError } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'

export interface PartnerInfo {
  type: 'CUSTOMER' | 'SUPPLIER'
  id: string
  code: string
  name: string
  branchId: string
  status: 'ACTIVE' | 'INACTIVE'
  deleted: boolean
}

export const PartnerDirectory = {
  async get(db: Queryable, type: 'CUSTOMER' | 'SUPPLIER', id: string): Promise<PartnerInfo | null> {
    const table = type === 'SUPPLIER' ? 'suppliers' : 'customers'
    const r = await db.query<{
      id: string
      code: string
      name: string
      branch_id: string
      status: string
      deleted: boolean
    }>(
      `SELECT id, code, name, branch_id, status, deleted_at IS NOT NULL AS deleted FROM ${table} WHERE id = $1`,
      [id],
    )
    const x = r.rows[0]
    return x
      ? {
          type,
          id: x.id,
          code: x.code,
          name: x.name,
          branchId: x.branch_id,
          status: x.status as PartnerInfo['status'],
          deleted: x.deleted,
        }
      : null
  },

  /** Dùng khi lập chứng từ: phải có, chưa xóa, đang hoạt động, đúng chi nhánh của chứng từ. */
  async requireForDocument(
    db: Queryable,
    type: 'CUSTOMER' | 'SUPPLIER',
    id: string,
    branchId: string,
    /** CR-058 (PD1): phiếu thu / trả nợ, điều chỉnh nợ vẫn làm được với đối tác đã ngừng hoạt động (còn nợ phải tất toán). */
    opts: { allowInactive?: boolean } = {},
  ): Promise<PartnerInfo> {
    const p = await PartnerDirectory.get(db, type, id)
    const label = type === 'SUPPLIER' ? 'Nhà cung cấp' : 'Khách hàng'
    if (!p || p.deleted) throw new DomainError('NOT_FOUND', `${label} không tồn tại`)
    if (p.branchId !== branchId)
      throw new DomainError('BRANCH_SCOPE_DENIED', `${label} thuộc chi nhánh khác (QĐ-09)`)
    if (p.status !== 'ACTIVE' && !opts.allowInactive)
      throw new DomainError('VALIDATION_FAILED', `${label} ${p.name} đã ngừng hoạt động`)
    return p
  },
}
