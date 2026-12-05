import { useEffect, useState } from 'react'
import type { BranchDto, Page, RoleDto, UserDetailDto, UserDto } from '@kiot/api-client'
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  StatusBadge,
  Tabs,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { type BranchRoleRow, BranchPermissionEditor } from './BranchPermissionEditor'
import { OtherScopes, type OtherScopesValue } from './OtherScopes'
import { UserSessions } from './UserSessions'

const NO_SCOPES: OtherScopesValue = { customerStaffIds: [], productGroupIds: [] }

/** Lưu phạm vi tab "Phân quyền khác" (khách theo nhân viên, nhóm hàng). */
async function saveScopes(userId: string, v: OtherScopesValue) {
  await api.put(`/api/v1/platform/users/${userId}/customer-staff`, { userIds: v.customerStaffIds })
  await api.put(`/api/v1/platform/users/${userId}/product-groups`, { categoryIds: v.productGroupIds })
}

const WEEKDAYS = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']

function useRefs() {
  const [branches, setBranches] = useState<BranchDto[]>([])
  const [roles, setRoles] = useState<RoleDto[]>([])
  const reloadRoles = async () => {
    const r = await api.get<{ items: RoleDto[] }>('/api/v1/platform/roles')
    setRoles(r.items)
    return r.items
  }
  useEffect(() => {
    void api
      .get<{ items: BranchDto[] }>('/api/v1/platform/branches')
      .then((r) => setBranches(r.items))
      .catch(() => {})
    void reloadRoles().catch(() => {})
  }, [])
  return { branches, roles, reloadRoles }
}

function CreateUserModal({
  open,
  onClose,
  onDone,
}: {
  open: boolean
  onClose: () => void
  onDone: () => void
}) {
  const s = useSession()
  const { branches, roles, reloadRoles } = useRefs()
  const [f, setF] = useState({ username: '', password: '', displayName: '', phone: '', email: '' })
  const [rows, setRows] = useState<BranchRoleRow[]>([])
  const [scopes, setScopes] = useState<OtherScopesValue>(NO_SCOPES)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (open) {
      setF({ username: '', password: '', displayName: '', phone: '', email: '' })
      setRows([])
      setScopes(NO_SCOPES)
      setErr(null)
    }
  }, [open, s.branchId])
  return (
    <Modal
      open={open}
      wide
      title="Thêm người dùng"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            onClick={async () => {
              try {
                const created = await api.post<{ id: string }>('/api/v1/platform/users', {
                  username: f.username,
                  password: f.password,
                  displayName: f.displayName,
                  phone: f.phone || undefined,
                  email: f.email || undefined,
                  branchRoles: rows.filter((r) => r.branchId && r.roleId),
                })
                if (scopes.customerStaffIds.length || scopes.productGroupIds.length)
                  await saveScopes(created.id, scopes)
                onDone()
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="k-grid2">
        <TextField
          label="Tên hiển thị *"
          value={f.displayName}
          onChange={(v) => setF({ ...f, displayName: v })}
        />
        <TextField
          label="Tên đăng nhập *"
          value={f.username}
          onChange={(v) => setF({ ...f, username: v })}
          autoComplete="off"
        />
        <TextField
          label="Mật khẩu *"
          type="password"
          value={f.password}
          onChange={(v) => setF({ ...f, password: v })}
          autoComplete="new-password"
        />
        <TextField label="Điện thoại" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} />
        <TextField label="Email" value={f.email} onChange={(v) => setF({ ...f, email: v })} />
      </div>
      <h3>Phân quyền theo chi nhánh *</h3>
      <p className="k-muted">
        Chọn từng chi nhánh bên trái → chọn vai trò → tích thêm / bỏ quyền nếu cần. Chi nhánh không chọn vai
        trò = không làm việc ở đó.
      </p>
      <BranchPermissionEditor
        rows={rows}
        onChange={setRows}
        branches={branches}
        roles={roles}
        onRolesChanged={reloadRoles}
        otherExtra={<OtherScopes value={scopes} onChange={setScopes} />}
      />
    </Modal>
  )
}

function UserDetailModal({
  id,
  onClose,
  onChanged,
}: {
  id: string | null
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const { branches, roles, reloadRoles } = useRefs()
  const [u, setU] = useState<UserDetailDto | null>(null)
  const [tab, setTab] = useState<'info' | 'roles' | 'time' | 'sessions'>('info')
  const [f, setF] = useState({ displayName: '', phone: '', email: '', password: '' })
  const [rows, setRows] = useState<BranchRoleRow[]>([])
  const [win, setWin] = useState<UserDetailDto['accessWindows']>([])
  const [scopes, setScopes] = useState<OtherScopesValue>(NO_SCOPES)
  const [err, setErr] = useState<unknown>(null)
  const [confirm, setConfirm] = useState<'deactivate' | 'activate' | 'delete' | null>(null)
  const load = async (uid: string) => {
    const r = await api.get<UserDetailDto>(`/api/v1/platform/users/${uid}`)
    setU(r)
    setF({ displayName: r.displayName, phone: r.phone ?? '', email: r.email ?? '', password: '' })
    setRows(r.branchRoles.map((b) => ({ branchId: b.branchId, roleId: b.roleId, overrides: b.overrides })))
    setWin(r.accessWindows)
    setScopes({ customerStaffIds: r.customerStaffIds ?? [], productGroupIds: r.productGroupIds ?? [] })
  }
  useEffect(() => {
    setErr(null)
    setTab('info')
    if (id) void load(id).catch(setErr)
    else setU(null)
  }, [id])
  if (!id) return null
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    setErr(null)
    try {
      await fn()
      toast.success(msg)
      await load(id)
      onChanged()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <Modal open wide title={u ? `${u.displayName} (${u.username})` : 'Người dùng'} onClose={onClose}>
      <ErrorBanner error={err} />
      {u && (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'info', label: 'Thông tin' },
              { key: 'roles', label: 'Phân quyền' },
              { key: 'time', label: 'Khung giờ truy cập' },
              { key: 'sessions', label: 'Thiết bị đăng nhập' },
            ]}
          />
          {tab === 'info' && (
            <div>
              <div className="k-grid2">
                <TextField
                  label="Tên hiển thị"
                  value={f.displayName}
                  onChange={(v) => setF({ ...f, displayName: v })}
                />
                <TextField label="Điện thoại" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} />
                <TextField label="Email" value={f.email} onChange={(v) => setF({ ...f, email: v })} />
                <TextField
                  label="Mật khẩu mới (để trống nếu không đổi)"
                  type="password"
                  value={f.password}
                  onChange={(v) => setF({ ...f, password: v })}
                  autoComplete="new-password"
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                {!u.isOwner && s.can('platform.user.delete') && (
                  <Button variant="danger" onClick={() => setConfirm('delete')}>
                    Xóa
                  </Button>
                )}
                {!u.isOwner && s.can('platform.user.update') && (
                  <Button onClick={() => setConfirm(u.status === 'ACTIVE' ? 'deactivate' : 'activate')}>
                    {u.status === 'ACTIVE' ? 'Ngừng hoạt động' : 'Cho phép hoạt động'}
                  </Button>
                )}
                {s.can('platform.user.update') && (
                  <Button
                    variant="primary"
                    onClick={() =>
                      act(
                        () =>
                          api.put(`/api/v1/platform/users/${id}`, {
                            displayName: f.displayName,
                            phone: f.phone || null,
                            email: f.email || null,
                            password: f.password || undefined,
                          }),
                        'Đã lưu',
                      )
                    }
                  >
                    Lưu
                  </Button>
                )}
              </div>
            </div>
          )}
          {tab === 'roles' &&
            (u.isOwner ? (
              <p>Chủ cửa hàng có mọi quyền ở mọi chi nhánh.</p>
            ) : (
              <div>
                <p className="k-muted">
                  Lưu thay đổi quyền → người dùng sẽ bị đăng xuất để áp dụng quyền mới.
                </p>
                <BranchPermissionEditor
                  rows={rows}
                  onChange={setRows}
                  branches={branches}
                  roles={roles}
                  onRolesChanged={reloadRoles}
                  disabled={!s.can('platform.user.permission')}
                  otherExtra={
                    <OtherScopes
                      userId={id}
                      value={scopes}
                      onChange={setScopes}
                      disabled={!s.can('platform.user.permission')}
                    />
                  }
                />
                <div style={{ textAlign: 'right' }}>
                  <Button
                    variant="primary"
                    disabled={!s.can('platform.user.permission')}
                    onClick={() =>
                      act(async () => {
                        await api.put(
                          `/api/v1/platform/users/${id}/branch-roles`,
                          rows.filter((r) => r.branchId && r.roleId),
                        )
                        await saveScopes(id, scopes)
                      }, 'Đã lưu phân quyền')
                    }
                  >
                    Lưu phân quyền
                  </Button>
                </div>
              </div>
            ))}
          {tab === 'time' && (
            <div>
              <p className="k-muted">Không có khung nào = được truy cập mọi lúc.</p>
              {win.map((w, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <SelectField
                    label="Thứ"
                    value={String(w.weekday)}
                    onChange={(v) =>
                      setWin(win.map((x, j) => (j === i ? { ...x, weekday: Number.parseInt(v, 10) } : x)))
                    }
                    options={WEEKDAYS.slice(1).map((l, k) => ({ value: String(k + 1), label: l }))}
                  />
                  <TextField
                    label="Từ"
                    type="time"
                    value={w.startTime}
                    onChange={(v) => setWin(win.map((x, j) => (j === i ? { ...x, startTime: v } : x)))}
                  />
                  <TextField
                    label="Đến"
                    type="time"
                    value={w.endTime}
                    onChange={(v) => setWin(win.map((x, j) => (j === i ? { ...x, endTime: v } : x)))}
                  />
                  <div className="k-field">
                    <Button size="sm" variant="ghost" onClick={() => setWin(win.filter((_, j) => j !== i))}>
                      ✕
                    </Button>
                  </div>
                </div>
              ))}
              <Button
                size="sm"
                onClick={() => setWin([...win, { weekday: 1, startTime: '07:00', endTime: '22:00' }])}
              >
                + Thêm khung giờ
              </Button>
              <div style={{ textAlign: 'right' }}>
                <Button
                  variant="primary"
                  disabled={!s.can('platform.user.permission')}
                  onClick={() =>
                    act(() => api.put(`/api/v1/platform/users/${id}/access-windows`, win), 'Đã lưu khung giờ')
                  }
                >
                  Lưu khung giờ
                </Button>
              </div>
            </div>
          )}
          {tab === 'sessions' && <UserSessions userId={id} self={id === s.me?.user.id} />}
          <ConfirmDialog
            open={confirm !== null}
            title={
              confirm === 'delete'
                ? 'Xóa người dùng'
                : confirm === 'deactivate'
                  ? 'Ngừng hoạt động'
                  : 'Cho phép hoạt động'
            }
            message={confirm === 'delete' ? 'Người dùng bị ẩn, lịch sử giao dịch vẫn giữ.' : undefined}
            danger={confirm !== 'activate'}
            onClose={() => setConfirm(null)}
            onConfirm={async () => {
              const c = confirm
              setConfirm(null)
              if (c === 'delete') {
                await act(() => api.del(`/api/v1/platform/users/${id}`), 'Đã xóa').then(onClose)
              } else await act(() => api.post(`/api/v1/platform/users/${id}/${c}`), 'Đã cập nhật')
            }}
          />
        </>
      )}
    </Modal>
  )
}

export function UsersPage() {
  const s = useSession()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [branchId, setBranchId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const { branches, roles } = useRefs()
  const page = usePage<UserDto>(
    (cursor) =>
      api.get<Page<UserDto>>('/api/v1/platform/users', {
        q,
        status,
        branchId: branchId || undefined,
        roleId: roleId || undefined,
        cursor,
      }),
    [q, status, branchId, roleId, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Người dùng"
        actions={
          s.can('platform.user.create') && (
            <Button variant="primary" onClick={() => setCreating(true)}>
              + Thêm người dùng
            </Button>
          )
        }
      />
      <ErrorBanner error={page.error} />
      <DataTable
        id="users"
        exportName="nguoi-dung"
        rows={page.rows}
        rowKey={(u) => u.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(u) => setOpen(u.id)}
        toolbar={
          <>
            <input
              className="k-input"
              placeholder="Tìm tên, tên đăng nhập, SĐT, email"
              aria-label="Tìm người dùng"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ width: 300 }}
            />
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </select>
            {s.me?.user.isOwner && (
              <select
                className="k-select"
                aria-label="Chi nhánh"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                <option value="">Mọi chi nhánh</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            <select
              className="k-select"
              aria-label="Vai trò"
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              <option value="">Mọi vai trò</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </>
        }
        columns={[
          { key: 'username', title: 'Tên đăng nhập' },
          { key: 'displayName', title: 'Tên hiển thị' },
          { key: 'phone', title: 'Điện thoại' },
          { key: 'email', title: 'Email', hidden: true },
          {
            key: 'branchRoles',
            title: 'Chi nhánh / vai trò',
            render: (u) =>
              u.isOwner
                ? 'Chủ cửa hàng — mọi chi nhánh'
                : u.branchRoles
                    .map(
                      (b) =>
                        `${b.branchName}: ${b.roleName}${b.overrides.length ? ` (+${b.overrides.length} quyền riêng)` : ''}`,
                    )
                    .join('; '),
            exportValue: (u) =>
              u.isOwner
                ? 'Chủ cửa hàng'
                : u.branchRoles.map((b) => `${b.branchName}: ${b.roleName}`).join('; '),
          },
          { key: 'status', title: 'Trạng thái', render: (u) => <StatusBadge status={u.status} /> },
        ]}
      />
      <CreateUserModal
        open={creating}
        onClose={() => setCreating(false)}
        onDone={() => {
          setCreating(false)
          void page.reload()
        }}
      />
      <UserDetailModal id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
    </div>
  )
}
