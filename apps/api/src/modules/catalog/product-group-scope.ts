/**
 * CR-050 bước 4 (tab "Phân quyền khác" như KiotViet): người dùng chỉ thấy hàng thuộc các nhóm hàng được chọn
 * (`user_product_group_scopes`, gồm cả nhóm con). Không chọn nhóm nào = Tất cả; Chủ cửa hàng luôn thấy hết.
 * Như KiotViet: chỉ áp dụng khi bật thiết lập "Phân quyền người dùng theo nhóm hàng" (`product_group_scope_enabled`).
 */
import { DomainError } from '@kiot/contracts'
import type { Queryable } from '@kiot/posting-engine'
import type { AuthContext } from '../platform'

/** null = không giới hạn; mảng = id các nhóm hàng (đã gồm nhóm con) được xem. */
export async function allowedCategoryIds(db: Queryable, a: AuthContext): Promise<string[] | null> {
  if (a.isOwner) return null
  const r = await db.query<{ id: string }>(
    `WITH RECURSIVE t AS (
       SELECT category_id AS id FROM user_product_group_scopes WHERE user_id = $1
         AND EXISTS (SELECT 1 FROM settings WHERE scope = 'SYSTEM' AND key = 'product_group_scope_enabled' AND value = 'true'::jsonb)
       UNION SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id)
     SELECT id FROM t`,
    [a.userId],
  )
  return r.rows.length ? r.rows.map((x) => x.id) : null
}

export const inGroups = (allowed: string[] | null, categoryId: string | null | undefined): boolean =>
  !allowed || (!!categoryId && allowed.includes(categoryId))

/**
 * CR-061: mọi đường trả số liệu của 1 hàng (tồn, thẻ kho, gợi ý tồn…) phải qua kiểm này — hàng (hoặc hàng gốc của đơn vị quy
 * đổi) thuộc nhóm người dùng không được xem thì coi như không được xem. Trả về id các hàng ĐƯỢC xem.
 */
export async function productsInScope(
  db: Queryable,
  a: AuthContext,
  productIds: string[],
): Promise<Set<string>> {
  const allowed = await allowedCategoryIds(db, a)
  if (!allowed) return new Set(productIds)
  const r = await db.query<{ id: string }>(
    `SELECT p.id FROM products p LEFT JOIN products m ON m.id = p.master_unit_id
     WHERE p.id = ANY($1::uuid[]) AND COALESCE(p.category_id, m.category_id) = ANY($2::uuid[])`,
    [productIds, allowed],
  )
  return new Set(r.rows.map((x) => x.id))
}

export async function assertProductInScope(db: Queryable, a: AuthContext, productId: string): Promise<void> {
  if (!(await productsInScope(db, a, [productId])).has(productId))
    throw new DomainError('PERMISSION_DENIED', 'Hàng thuộc nhóm hàng bạn không được xem')
}
