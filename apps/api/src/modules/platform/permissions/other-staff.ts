/**
 * CR-050 — tab "Phân quyền khác" (như KiotViet): "Xem, chỉnh sửa giao dịch và xem báo cáo cuối ngày của nhân viên khác".
 * Không có quyền → chỉ thấy / sửa / hủy chứng từ mình lập hoặc mình bán; báo cáo cuối ngày chỉ số liệu của mình.
 */
import { DomainError } from '@kiot/contracts'
import type { AuthContext } from '../auth/context'

export function seesOtherStaff(a: AuthContext): boolean {
  return a.isOwner || a.permissions.has('sales.other_staff.view')
}

/** Chứng từ thuộc mình khi mình là 1 trong các người (người lập, người bán, thu ngân…). */
export function assertOwnDoc(
  a: AuthContext,
  people: readonly (string | null | undefined)[],
  what = 'chứng từ',
): void {
  if (seesOtherStaff(a) || people.some((p) => p === a.userId)) return
  throw new DomainError(
    'PERMISSION_DENIED',
    `Đây là ${what} của nhân viên khác — cần quyền "Xem, chỉnh sửa giao dịch của nhân viên khác"`,
  )
}

/**
 * CR-059: điều kiện SQL cho danh sách chứng từ — không có quyền xem giao dịch của nhân viên khác thì chỉ thấy phiếu mình
 * lập / mình phụ trách (`cols` = các cột người). `orSql` = ngoại lệ (vd. phiếu chuyển đang tới chi nhánh mình).
 * Trả chuỗi rỗng khi được xem hết. `a.userId` lấy từ phiên đăng nhập, kiểm đúng dạng uuid trước khi ghép.
 */
export function ownDocSql(a: AuthContext, cols: readonly string[], orSql?: string): string {
  if (seesOtherBackStaff(a)) return ''
  if (!/^[0-9a-f-]{36}$/i.test(a.userId))
    throw new DomainError('UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ')
  const mine = `'${a.userId}'::uuid IN (${cols.join(', ')})`
  return ` AND (${orSql ? `${mine} OR ${orSql}` : mine})`
}

/** CR-059: quyền riêng cho phần quản lý (nhập hàng, trả hàng nhập, kho, sổ quỹ) — tách khỏi quyền của bán hàng. */
export function seesOtherBackStaff(a: AuthContext): boolean {
  return a.isOwner || a.permissions.has('inventory.other_staff.view')
}

/** Như `assertOwnDoc` nhưng cho chứng từ phần quản lý (nhập hàng, kho, sổ quỹ). */
export function assertOwnBackDoc(
  a: AuthContext,
  people: readonly (string | null | undefined)[],
  what = 'chứng từ',
): void {
  if (seesOtherBackStaff(a) || people.some((p) => p === a.userId)) return
  throw new DomainError(
    'PERMISSION_DENIED',
    `Đây là ${what} của nhân viên khác — cần quyền "Xem, chỉnh sửa phiếu nhập hàng, kho và sổ quỹ của nhân viên khác"`,
  )
}
