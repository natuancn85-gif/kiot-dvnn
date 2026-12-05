/**
 * CR-040 — Phân quyền theo chi nhánh như KiotViet: cột trái là các chi nhánh, chọn 1 chi nhánh → chọn vai trò và tích
 * từng quyền ngay bên dưới. Tích khác vai trò = quyền riêng của người này ở chi nhánh đó (lưu thành quyền lẻ), có thể
 * "Lưu thành vai trò mới" để dùng lại cho người khác, hoặc chép sang chi nhánh khác.
 */
import { type ReactNode, useMemo, useState } from 'react'
import type { BranchDto, RoleDto } from '@kiot/api-client'
import { boDau } from '@kiot/domain-core'
import { Button, Checkbox, ErrorBanner, Modal, SelectField, Tabs, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { PermissionTree } from './PermissionTree'
import './permissions.css'

export interface BranchRoleRow {
  branchId: string
  roleId: string
  overrides: { key: string; granted: boolean }[]
}

export function effectivePerms(row: BranchRoleRow | undefined, roles: RoleDto[]): Set<string> {
  const role = row ? roles.find((r) => r.id === row.roleId) : undefined
  const out = new Set(role?.permissions ?? [])
  for (const o of row?.overrides ?? []) {
    if (o.granted) out.add(o.key)
    else out.delete(o.key)
  }
  return out
}

/** Quyền lẻ = phần tích khác vai trò. */
export function toOverrides(role: RoleDto | undefined, v: Set<string>): BranchRoleRow['overrides'] {
  const base = new Set(role?.permissions ?? [])
  const ov: BranchRoleRow['overrides'] = []
  for (const k of v) if (!base.has(k)) ov.push({ key: k, granted: true })
  for (const k of base) if (!v.has(k)) ov.push({ key: k, granted: false })
  return ov.sort((a, b) => a.key.localeCompare(b.key))
}

export function BranchPermissionEditor({
  rows,
  onChange,
  branches,
  roles,
  onRolesChanged,
  disabled,
  otherExtra,
}: {
  rows: BranchRoleRow[]
  onChange: (r: BranchRoleRow[]) => void
  branches: BranchDto[]
  roles: RoleDto[]
  /** Gọi sau khi tạo / sửa vai trò để tải lại danh sách vai trò; trả danh sách mới. */
  onRolesChanged: () => Promise<RoleDto[]>
  disabled?: boolean
  /** Phần thêm dưới tab "Phân quyền khác" (phạm vi khách / nhóm hàng — theo người dùng, không theo chi nhánh). */
  otherExtra?: ReactNode
}) {
  const s = useSession()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [cur, setCur] = useState<string>(() => rows[0]?.branchId ?? s.branchId ?? branches[0]?.id ?? '')
  const [saveAs, setSaveAs] = useState<string | null>(null)
  const [copyTo, setCopyTo] = useState<Set<string> | null>(null)
  const [updateRole, setUpdateRole] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [tab, setTab] = useState<'main' | 'other'>('main')
  const curId = cur || branches[0]?.id || ''
  const row = rows.find((r) => r.branchId === curId)
  const role = row ? roles.find((r) => r.id === row.roleId) : undefined
  const effective = useMemo(() => effectivePerms(row, roles), [row, roles])
  const shown = branches.filter((b) => !q.trim() || boDau(`${b.code} ${b.name}`).includes(boDau(q.trim())))

  const put = (next: BranchRoleRow | null) => {
    const others = rows.filter((r) => r.branchId !== curId)
    onChange(next ? [...others, next] : others)
  }
  const roleName = (bid: string) => {
    const r = rows.find((x) => x.branchId === bid)
    if (!r) return 'Không làm việc ở đây'
    const n = roles.find((x) => x.id === r.roleId)?.name ?? '—'
    return r.overrides.length ? `${n} + ${r.overrides.length} quyền riêng` : n
  }

  return (
    <div className="w-bperm">
      <div className="w-bperm__branches">
        <input
          className="k-input"
          placeholder="Tìm chi nhánh"
          aria-label="Tìm chi nhánh"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {shown.map((b) => {
          const member = rows.some((r) => r.branchId === b.id)
          return (
            <button
              key={b.id}
              type="button"
              className={`w-bperm__branch${b.id === curId ? ' is-active' : ''}${member ? ' is-member' : ''}`}
              onClick={() => setCur(b.id)}
            >
              <span>
                {member ? '✓ ' : ''}
                {b.name}
              </span>
              <small>{roleName(b.id)}</small>
            </button>
          )
        })}
      </div>
      <div>
        <ErrorBanner error={err} />
        <div className="w-bperm__head">
          <SelectField
            label={`Vai trò ở ${branches.find((b) => b.id === curId)?.name ?? 'chi nhánh'}`}
            value={row?.roleId ?? ''}
            disabled={disabled}
            onChange={(v) => put(v ? { branchId: curId, roleId: v, overrides: [] } : null)}
            options={[
              { value: '', label: '— Không làm việc ở chi nhánh này —' },
              ...roles.map((x) => ({ value: x.id, label: x.name })),
            ]}
          />
          {row && !disabled && (
            <div className="k-field" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {s.can('platform.role.create') && (
                <Button size="sm" onClick={() => setSaveAs(role ? `${role.name} (riêng)` : '')}>
                  Lưu thành vai trò mới
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => setCopyTo(new Set())}
                disabled={branches.length < 2}
                title="Chép vai trò và quyền riêng của chi nhánh này sang chi nhánh khác"
              >
                Áp dụng cho chi nhánh khác…
              </Button>
            </div>
          )}
        </div>
        {row && row.overrides.length > 0 && (
          <div className="w-bperm__note" data-testid="perm-override-note">
            <span>
              Đã chỉnh riêng <b>{row.overrides.length}</b> quyền so với vai trò “{role?.name}” (tô màu cam).
            </span>
            {!disabled && (
              <>
                <Button size="sm" variant="ghost" onClick={() => put({ ...row, overrides: [] })}>
                  Bỏ chỉnh riêng
                </Button>
                {role && !role.isSystem && s.can('platform.role.update') && (
                  <Button size="sm" variant="ghost" onClick={() => setUpdateRole(true)}>
                    Cập nhật vào vai trò “{role.name}”
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        {row ? (
          <>
            {/* CR-050: như KiotViet — tab Phân quyền (ma trận) / Phân quyền khác. */}
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { key: 'main', label: 'Phân quyền' },
                { key: 'other', label: 'Phân quyền khác' },
              ]}
            />
            <PermissionTree
              tab={tab}
              value={effective}
              base={new Set(role?.permissions ?? [])}
              disabled={disabled}
              onChange={(v) => put({ ...row, overrides: toOverrides(role, v) })}
            />
            {tab === 'other' && otherExtra}
          </>
        ) : (
          <p className="k-muted">
            Chọn vai trò để cho người này làm việc ở chi nhánh này, rồi tích thêm / bỏ từng quyền nếu cần.
          </p>
        )}
      </div>

      <Modal
        open={saveAs !== null}
        title="Lưu thành vai trò mới"
        onClose={() => setSaveAs(null)}
        footer={
          <>
            <Button onClick={() => setSaveAs(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              disabled={!saveAs?.trim()}
              onClick={async () => {
                setErr(null)
                try {
                  const r = await api.post<RoleDto>('/api/v1/platform/roles', {
                    name: saveAs!.trim(),
                    permissions: [...effective],
                  })
                  await onRolesChanged()
                  put({ branchId: curId, roleId: r.id, overrides: [] })
                  toast.success(`Đã tạo vai trò “${r.name}” — bấm Lưu phân quyền để áp dụng cho người này`)
                  setSaveAs(null)
                } catch (e) {
                  setSaveAs(null)
                  setErr(e)
                }
              }}
            >
              Tạo vai trò
            </Button>
          </>
        }
      >
        <p className="k-muted">
          Vai trò mới gồm đúng {effective.size} quyền đang tích, dùng lại được cho người khác ở bất kỳ chi
          nhánh nào.
        </p>
        <TextField label="Tên vai trò (chức danh)" value={saveAs ?? ''} onChange={setSaveAs} autoFocus />
      </Modal>

      <Modal
        open={updateRole}
        title="Cập nhật vai trò"
        onClose={() => setUpdateRole(false)}
        footer={
          <>
            <Button onClick={() => setUpdateRole(false)}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={async () => {
                setErr(null)
                try {
                  await api.put(`/api/v1/platform/roles/${role!.id}`, { permissions: [...effective] })
                  const fresh = await onRolesChanged()
                  // Quyền lẻ của mọi chi nhánh dùng vai trò này tính lại theo vai trò mới.
                  const nr = fresh.find((x) => x.id === role!.id)
                  onChange(
                    rows.map((r) => {
                      if (r.roleId !== role!.id) return r
                      const eff = effectivePerms(r, roles)
                      return { ...r, overrides: toOverrides(nr, eff) }
                    }),
                  )
                  toast.success('Đã cập nhật vai trò — người dùng vai trò này sẽ phải đăng nhập lại')
                } catch (e) {
                  setErr(e)
                }
                setUpdateRole(false)
              }}
            >
              Cập nhật
            </Button>
          </>
        }
      >
        <p>
          Đổi quyền của vai trò “{role?.name}” cho giống các ô đang tích. Mọi người đang dùng vai trò này (
          {role?.userCount ?? 0} người) sẽ đổi quyền theo và phải đăng nhập lại.
        </p>
      </Modal>

      <Modal
        open={copyTo !== null}
        title="Áp dụng cho chi nhánh khác"
        onClose={() => setCopyTo(null)}
        footer={
          <>
            <Button onClick={() => setCopyTo(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              disabled={!copyTo?.size}
              onClick={() => {
                const targets = copyTo!
                onChange([
                  ...rows.filter((r) => !targets.has(r.branchId)),
                  ...[...targets].map((b) => ({
                    branchId: b,
                    roleId: row!.roleId,
                    overrides: row!.overrides,
                  })),
                ])
                toast.success(`Đã chép sang ${targets.size} chi nhánh — bấm Lưu phân quyền để áp dụng`)
                setCopyTo(null)
              }}
            >
              Áp dụng
            </Button>
          </>
        }
      >
        <p className="k-muted">
          Chi nhánh được chọn sẽ dùng vai trò “{role?.name}”
          {row?.overrides.length ? ` cùng ${row.overrides.length} quyền riêng` : ''} giống chi nhánh này.
        </p>
        <div style={{ marginBottom: 6 }}>
          <Checkbox
            label="Chọn tất cả"
            checked={!!copyTo && copyTo.size === branches.length - 1}
            indeterminate={!!copyTo?.size}
            onChange={(on) =>
              setCopyTo(new Set(on ? branches.filter((b) => b.id !== curId).map((b) => b.id) : []))
            }
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 320, overflow: 'auto' }}>
          {branches
            .filter((b) => b.id !== curId)
            .map((b) => (
              <Checkbox
                key={b.id}
                label={`${b.name} — đang: ${roleName(b.id)}`}
                checked={!!copyTo?.has(b.id)}
                onChange={(on) => {
                  const n = new Set(copyTo)
                  if (on) n.add(b.id)
                  else n.delete(b.id)
                  setCopyTo(n)
                }}
              />
            ))}
        </div>
      </Modal>
    </div>
  )
}
