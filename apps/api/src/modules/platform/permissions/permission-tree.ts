/**
 * Cây quyền cho màn hình Vai trò / Phân quyền (01 A1 "Cây quyền đầy đủ"), dựng từ contracts/permissions.ts:
 * mục lớn (Hệ thống, Hàng hóa, Giao dịch…) → nhóm (Hóa đơn, Nhập hàng…) → thao tác (Xem DS, Thêm mới…) — như KiotViet (CR-040).
 */
import {
  OWNER_ONLY_PERMISSIONS,
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_SECTIONS,
  permissionLabel,
  splitPermission,
} from '@kiot/contracts'

export interface PermissionNode {
  key: string
  label: string
  ownerOnly: boolean
}
export interface PermissionGroup {
  group: string
  label: string
  /** Mục lớn (CR-040). */
  section: string
  sectionLabel: string
  permissions: PermissionNode[]
}

export function permissionTree(): PermissionGroup[] {
  const map = new Map<string, PermissionGroup>()
  const sectionLabel = new Map<string, string>(PERMISSION_SECTIONS.map((s) => [s.key, s.label]))
  for (const key of PERMISSIONS) {
    const [g] = splitPermission(key)
    const meta = PERMISSION_GROUPS[g]
    const section = meta?.section ?? 'system'
    const grp = map.get(g) ?? {
      group: g,
      label: meta?.label ?? g,
      section,
      sectionLabel: sectionLabel.get(section) ?? section,
      permissions: [],
    }
    grp.permissions.push({
      key,
      label: permissionLabel(key),
      ownerOnly: OWNER_ONLY_PERMISSIONS.includes(key),
    })
    map.set(g, grp)
  }
  const order = new Map<string, number>(PERMISSION_SECTIONS.map((s, i) => [s.key, i]))
  return [...map.values()].sort((a, b) => (order.get(a.section) ?? 99) - (order.get(b.section) ?? 99))
}
