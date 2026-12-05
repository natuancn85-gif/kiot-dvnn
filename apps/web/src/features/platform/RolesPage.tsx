import { useEffect, useState } from 'react'
import type { RoleDto } from '@kiot/api-client'
import { Badge, Button, ConfirmDialog, ErrorBanner, PageHeader, Tabs, TextField, useToast } from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { PermissionTree } from './PermissionTree'

export function RolesPage() {
  const s = useSession()
  const toast = useToast()
  const [roles, setRoles] = useState<RoleDto[]>([])
  const [cur, setCur] = useState<RoleDto | null>(null)
  const [name, setName] = useState('')
  const [tab, setTab] = useState<'main' | 'other'>('main')
  const [perms, setPerms] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<unknown>(null)
  const [del, setDel] = useState(false)
  const load = async (pick?: string) => {
    const r = await api.get<{ items: RoleDto[] }>('/api/v1/platform/roles')
    setRoles(r.items)
    const sel = r.items.find((x) => x.id === (pick ?? cur?.id)) ?? null
    choose(sel)
  }
  const choose = (r: RoleDto | null) => {
    setCur(r)
    setName(r?.name ?? '')
    setPerms(new Set(r?.permissions ?? []))
    setErr(null)
  }
  useEffect(() => {
    void load()
  }, [])
  const canEdit = cur ? s.can('platform.role.update') : s.can('platform.role.create')
  const save = async () => {
    setErr(null)
    try {
      const body = { name, permissions: [...perms] }
      const r = cur
        ? await api.put<RoleDto>(`/api/v1/platform/roles/${cur.id}`, body)
        : await api.post<RoleDto>('/api/v1/platform/roles', body)
      toast.success(cur ? 'Đã lưu vai trò — người dùng vai trò này sẽ phải đăng nhập lại' : 'Đã tạo vai trò')
      await load(r.id)
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <div className="k-page">
      <PageHeader
        title="Vai trò & quyền"
        actions={
          s.can('platform.role.create') && (
            <Button variant="primary" onClick={() => choose(null)}>
              + Vai trò mới
            </Button>
          )
        }
      />
      <div className="w-split">
        <div className="w-list">
          {roles.map((r) => (
            <button key={r.id} className={cur?.id === r.id ? 'active' : ''} onClick={() => choose(r)}>
              {r.name}
              <span style={{ flex: 1 }} />
              {r.isSystem && <Badge>mặc định</Badge>}
              <Badge tone="info">{r.userCount}</Badge>
            </button>
          ))}
        </div>
        <div className="k-card">
          <ErrorBanner error={err} />
          <TextField label="Tên vai trò (chức danh)" value={name} onChange={setName} disabled={!canEdit} />
          {cur && (
            <p className="k-muted">
              {cur.userCount} người đang dùng vai trò này. Đổi quyền ở đây áp dụng cho tất cả họ; muốn chỉnh
              riêng 1 người ở 1 chi nhánh thì vào Người dùng → Phân quyền.
            </p>
          )}
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'main', label: 'Phân quyền' },
              { key: 'other', label: 'Phân quyền khác' },
            ]}
          />
          <PermissionTree tab={tab} value={perms} onChange={setPerms} disabled={!canEdit} />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
            {cur && s.can('platform.role.create') && (
              <Button
                onClick={() => {
                  const perms0 = new Set(perms)
                  choose(null)
                  setName(`${cur.name} (bản sao)`)
                  setPerms(perms0)
                }}
              >
                Sao chép
              </Button>
            )}
            {cur && !cur.isSystem && s.can('platform.role.delete') && (
              <Button variant="danger" onClick={() => setDel(true)}>
                Xóa
              </Button>
            )}
            {canEdit && (
              <Button variant="primary" onClick={save} disabled={!name.trim()}>
                Lưu
              </Button>
            )}
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={del}
        title="Xóa vai trò"
        message={`Xóa vai trò "${cur?.name}"? Chỉ xóa được khi không còn ai dùng.`}
        danger
        confirmText="Xóa"
        onClose={() => setDel(false)}
        onConfirm={async () => {
          try {
            await api.del(`/api/v1/platform/roles/${cur!.id}`)
            setDel(false)
            choose(null)
            await load()
          } catch (e) {
            setDel(false)
            setErr(e)
          }
        }}
      />
    </div>
  )
}
