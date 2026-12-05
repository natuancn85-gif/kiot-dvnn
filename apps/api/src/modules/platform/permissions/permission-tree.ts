/**
 * Cây quyền cho màn hình Vai trò / Phân quyền, dựng từ bố cục `PERMISSION_LAYOUT` (contracts) — như KiotViet (CR-050):
 * mục lớn (Hàng hóa, Mua hàng…) → nhóm (Danh sách hàng hóa, Chuyển hàng…) → quyền (kèm cột Xem / Tạo / Chỉnh sửa / Xóa / Khác).
 */
import {
  OTHER_TAB_PERMISSIONS,
  OWNER_ONLY_PERMISSIONS,
  PERMISSION_COLUMN_LABELS,
  PERMISSION_LAYOUT,
  permissionLabel,
  type PermissionColumn,
} from '@kiot/contracts'

export interface PermissionNode {
  key: string
  /** Nhãn đầy đủ (nhóm · cột · ô). */
  label: string
  /** Nhãn ngắn trong ô. */
  short: string
  column: PermissionColumn
  ownerOnly: boolean
}
export interface PermissionGroup {
  group: string
  label: string
  section: string
  sectionLabel: string
  card: string
  hint?: string
  deleteLabel: string
  flat: boolean
  permissions: PermissionNode[]
}

const COLS: PermissionColumn[] = ['view', 'create', 'update', 'delete', 'other']

export function permissionTree(): PermissionGroup[] {
  const out: PermissionGroup[] = []
  for (const s of PERMISSION_LAYOUT)
    for (const c of s.cards)
      for (const g of c.groups)
        out.push({
          group: g.key,
          label: g.label,
          section: s.key,
          sectionLabel: s.label,
          card: c.label,
          ...(g.hint ? { hint: g.hint } : {}),
          deleteLabel: g.deleteLabel ?? PERMISSION_COLUMN_LABELS.delete,
          flat: !!g.flat,
          permissions: COLS.flatMap((col) =>
            (g.cols[col] ?? []).map(([key, short]) => ({
              key,
              label: permissionLabel(key),
              short,
              column: col,
              ownerOnly: OWNER_ONLY_PERMISSIONS.includes(key),
            })),
          ),
        })
  out.push({
    group: 'other_tab',
    label: 'Phân quyền khác',
    section: 'other_tab',
    sectionLabel: 'Phân quyền khác',
    card: 'Phân quyền khác',
    deleteLabel: PERMISSION_COLUMN_LABELS.delete,
    flat: true,
    permissions: OTHER_TAB_PERMISSIONS.map((key) => ({
      key,
      label: permissionLabel(key),
      short: permissionLabel(key),
      column: 'other' as const,
      ownerOnly: false,
    })),
  })
  return out
}
