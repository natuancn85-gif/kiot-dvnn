/**
 * CR-050 bước 4 (tab "Phân quyền khác" như KiotViet): người dùng chỉ thấy hàng thuộc các nhóm hàng được chọn
 * (`user_product_group_scopes`, gồm cả nhóm con). Không chọn nhóm nào = Tất cả; Chủ cửa hàng luôn thấy hết.
 * Như KiotViet: chỉ áp dụng khi bật thiết lập "Phân quyền người dùng theo nhóm hàng" (`product_group_scope_enabled`).
 */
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
