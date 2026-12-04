/** CR-040 — mọi khóa quyền phải có nhóm (tên + mục lớn) và nhãn thao tác, để cây quyền không hiện khóa thô. */
import { describe, expect, it } from 'vitest'
import {
  PERMISSIONS,
  PERMISSION_GROUPS,
  PERMISSION_SECTIONS,
  permissionLabel,
  splitPermission,
} from '../src/permissions'

describe('cây quyền', () => {
  it('mỗi khóa thuộc 1 nhóm đã khai, nhóm thuộc mục lớn có thật', () => {
    const sections = new Set<string>(PERMISSION_SECTIONS.map((s) => s.key))
    const missing = PERMISSIONS.filter((k) => !PERMISSION_GROUPS[splitPermission(k)[0]])
    expect(missing).toEqual([])
    for (const g of Object.values(PERMISSION_GROUPS)) expect(sections.has(g.section)).toBe(true)
  })
  it('mỗi khóa có nhãn tiếng Việt', () => {
    const raw = PERMISSIONS.filter((k) => permissionLabel(k) === splitPermission(k)[1])
    expect(raw).toEqual([])
  })
  it('khóa không trùng', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length)
  })
})
