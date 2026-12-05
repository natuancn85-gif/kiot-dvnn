/** CR-040 / CR-050 — mọi khóa quyền nằm đúng 1 ô của ma trận (như KiotViet) hoặc ở tab Phân quyền khác. */
import { describe, expect, it } from 'vitest'
import {
  OTHER_TAB_PERMISSIONS,
  PERMISSIONS,
  PERMISSION_GRANTS_FROM,
  PERMISSION_LAYOUT,
  PERMISSION_SPLITS,
  isPermissionKey,
  permissionLabel,
} from '../src/permissions'

const cells = PERMISSION_LAYOUT.flatMap((s) =>
  s.cards.flatMap((c) => c.groups.flatMap((g) => Object.values(g.cols).flatMap((x) => x ?? []))),
)

describe('ma trận quyền', () => {
  it('khóa không trùng', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length)
  })
  it('mỗi khóa nằm đúng 1 ô (hoặc tab Phân quyền khác)', () => {
    const count = new Map<string, number>()
    for (const [k] of cells) count.set(k, (count.get(k) ?? 0) + 1)
    for (const k of OTHER_TAB_PERMISSIONS) count.set(k, (count.get(k) ?? 0) + 1)
    expect(PERMISSIONS.filter((k) => count.get(k) !== 1)).toEqual([])
    expect([...count.keys()].filter((k) => !isPermissionKey(k))).toEqual([])
  })
  it('mã nhóm không trùng, mục có nhãn', () => {
    const keys = PERMISSION_LAYOUT.flatMap((s) => s.cards.flatMap((c) => c.groups.map((g) => g.key)))
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('mỗi khóa có nhãn tiếng Việt', () => {
    expect(PERMISSIONS.filter((k) => permissionLabel(k) === k)).toEqual([])
  })
  it('khóa tách / khóa cấp sẵn đều là khóa thật', () => {
    for (const to of Object.values(PERMISSION_SPLITS))
      for (const k of to) expect(isPermissionKey(k)).toBe(true)
    for (const [to, from] of Object.entries(PERMISSION_GRANTS_FROM)) {
      expect(isPermissionKey(to)).toBe(true)
      for (const k of from ?? []) expect(isPermissionKey(k)).toBe(true)
    }
  })
})
