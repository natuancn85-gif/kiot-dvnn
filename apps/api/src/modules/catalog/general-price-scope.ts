/**
 * CR-058 (kiểm toán 06/12/2026, PB1): giá bán chung (products.base_price) dùng cho MỌI chi nhánh — người không phải Chủ cửa hàng
 * chỉ đổi được khi có quyền `key` ở mọi chi nhánh của chuỗi. Quản lý 1 chi nhánh muốn giá riêng thì lập bảng giá cho chi nhánh mình.
 */
import { DomainError } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'
import type { AuthContext, PermissionService } from '../platform'

export async function assertGeneralPriceScope(
  perms: PermissionService,
  db: Queryable,
  a: AuthContext,
  key: string,
): Promise<void> {
  try {
    await perms.assertBranchScope(db, a, key, null)
  } catch (e) {
    if (!(e instanceof DomainError) || e.code !== 'BRANCH_SCOPE_DENIED') throw e
    throw new DomainError(
      'BRANCH_SCOPE_DENIED',
      'Giá bán chung áp cho mọi chi nhánh — bạn chỉ có quyền ở một số chi nhánh nên không đổi được. Lập bảng giá riêng cho chi nhánh mình hoặc nhờ Chủ cửa hàng',
      e.details,
    )
  }
}
