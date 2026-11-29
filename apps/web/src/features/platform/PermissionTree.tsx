import { useEffect, useState } from 'react'
import type { PermissionGroup } from '@kiot/api-client'
import { Checkbox, Spinner } from '@kiot/ui'
import { api } from '../../lib/api'

let cache: Promise<PermissionGroup[]> | null = null
export const loadPermissionTree = () => (cache ??= api.get<PermissionGroup[]>('/api/v1/platform/permissions'))

/** Cây quyền có ô chọn theo nhóm. Quyền chỉ của Chủ cửa hàng luôn bị khóa (QĐ-02). */
export function PermissionTree({
  value,
  onChange,
  disabled,
}: {
  value: Set<string>
  onChange: (v: Set<string>) => void
  disabled?: boolean
}) {
  const [tree, setTree] = useState<PermissionGroup[] | null>(null)
  useEffect(() => {
    void loadPermissionTree().then(setTree)
  }, [])
  if (!tree) return <Spinner />
  const set = (keys: string[], on: boolean) => {
    const n = new Set(value)
    for (const k of keys) {
      if (on) n.add(k)
      else n.delete(k)
    }
    onChange(n)
  }
  return (
    <div className="w-perm-tree">
      {tree.map((g) => {
        const keys = g.permissions.filter((p) => !p.ownerOnly).map((p) => p.key)
        const all = keys.length > 0 && keys.every((k) => value.has(k))
        return (
          <div key={g.group} className="w-perm-group">
            <div className="w-perm-group__head">
              <Checkbox
                label={g.label}
                checked={all}
                disabled={disabled || keys.length === 0}
                onChange={(on) => set(keys, on)}
              />
            </div>
            <div className="w-perm-items">
              {g.permissions.map((p) => (
                <Checkbox
                  key={p.key}
                  label={p.ownerOnly ? `${p.label} (chỉ Chủ cửa hàng)` : p.label}
                  checked={value.has(p.key)}
                  disabled={disabled || p.ownerOnly}
                  onChange={(on) => set([p.key], on)}
                />
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
