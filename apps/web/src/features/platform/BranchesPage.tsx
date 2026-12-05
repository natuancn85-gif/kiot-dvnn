import { useEffect, useState } from 'react'
import type { BranchDto, Page, UserDto } from '@kiot/api-client'
import {
  Button,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  StatusBadge,
  Tabs,
  TextField,
  formatDate,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

/** CR-050 bước 5 (như KiotViet): chi tiết chi nhánh có tab Người dùng — ai làm ở chi nhánh này, vai trò gì. */
function BranchUsers({ branchId }: { branchId: string }) {
  const [users, setUsers] = useState<UserDto[] | null>(null)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    void api
      .get<Page<UserDto>>('/api/v1/platform/users', { branchId, limit: '200' })
      .then((r) => setUsers(r.items))
      .catch(setErr)
  }, [branchId])
  return (
    <>
      <ErrorBanner error={err} />
      <DataTable
        id="branch-users"
        rows={users ?? []}
        rowKey={(u) => u.id}
        columns={[
          { key: 'username', title: 'Tên đăng nhập' },
          { key: 'displayName', title: 'Tên hiển thị' },
          {
            key: 'role',
            title: 'Vai trò ở chi nhánh này',
            render: (u) =>
              u.isOwner
                ? 'Chủ cửa hàng'
                : (u.branchRoles.find((x) => x.branchId === branchId)?.roleName ?? '—'),
          },
          { key: 'status', title: 'Trạng thái', render: (u) => <StatusBadge status={u.status} /> },
        ]}
      />
    </>
  )
}

const EMPTY = { code: '', name: '', phone: '', address: '', area: '', ward: '', pickupAddress: '' }

export function BranchesPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<BranchDto[]>([])
  const [edit, setEdit] = useState<BranchDto | 'new' | null>(null)
  const [f, setF] = useState(EMPTY)
  const [lock, setLock] = useState<BranchDto | null>(null)
  const [tab, setTab] = useState<'info' | 'users'>('info')
  const [lockDate, setLockDate] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const load = () =>
    api
      .get<{ items: BranchDto[] }>('/api/v1/platform/branches')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  const open = (b: BranchDto | 'new') => {
    setErr(null)
    setTab('info')
    setEdit(b)
    setF(
      b === 'new'
        ? EMPTY
        : {
            code: b.code,
            name: b.name,
            phone: b.phone ?? '',
            address: b.address ?? '',
            area: b.area ?? '',
            ward: b.ward ?? '',
            pickupAddress: b.pickupAddress ?? '',
          },
    )
  }
  const save = async () => {
    try {
      const { code, ...rest } = f
      if (edit === 'new') {
        await api.post('/api/v1/platform/branches', { code, ...rest })
        toast.success('Đã tạo chi nhánh (kèm kho mặc định)')
        await s.reload()
      } else await api.put(`/api/v1/platform/branches/${edit!.id}`, rest)
      setEdit(null)
      await load()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <div className="k-page">
      <PageHeader
        title="Chi nhánh"
        actions={
          s.can('platform.branch.create') && (
            <Button variant="primary" onClick={() => open('new')}>
              + Thêm chi nhánh
            </Button>
          )
        }
      />
      <ErrorBanner error={!edit && !lock ? err : null} />
      <DataTable
        id="branches"
        exportName="chi-nhanh"
        rows={rows}
        rowKey={(b) => b.id}
        onRowClick={s.can('platform.branch.update') ? open : undefined}
        columns={[
          { key: 'code', title: 'Mã' },
          { key: 'name', title: 'Tên chi nhánh' },
          { key: 'phone', title: 'Điện thoại' },
          { key: 'address', title: 'Địa chỉ' },
          { key: 'lockDate', title: 'Khóa sổ đến', render: (b) => formatDate(b.lockDate) },
          { key: 'status', title: 'Trạng thái', render: (b) => <StatusBadge status={b.status} /> },
          {
            key: 'act',
            title: '',
            exportValue: () => '',
            render: (b) => (
              <span onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: 6 }}>
                {s.me?.user.isOwner && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setLock(b)
                      setLockDate(b.lockDate ?? '')
                      setErr(null)
                    }}
                  >
                    Khóa sổ
                  </Button>
                )}
                {s.can('platform.branch.update') && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await api.post(
                          `/api/v1/platform/branches/${b.id}/${b.status === 'ACTIVE' ? 'deactivate' : 'activate'}`,
                        )
                        await load()
                      } catch (e) {
                        setErr(e)
                      }
                    }}
                  >
                    {b.status === 'ACTIVE' ? 'Ngừng' : 'Mở lại'}
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      <Modal
        open={!!edit}
        title={edit === 'new' ? 'Thêm chi nhánh' : 'Sửa chi nhánh'}
        onClose={() => setEdit(null)}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Bỏ qua</Button>
            <Button variant="primary" onClick={save}>
              Lưu
            </Button>
          </>
        }
      >
        <ErrorBanner error={err} />
        {edit && edit !== 'new' && (
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'info', label: 'Thông tin' },
              { key: 'users', label: 'Người dùng' },
            ]}
          />
        )}
        {tab === 'users' && edit && edit !== 'new' ? (
          <BranchUsers branchId={edit.id} />
        ) : (
          <div className="k-grid2">
            <TextField
              label="Mã chi nhánh (2–4 ký tự) *"
              value={f.code}
              onChange={(v) => setF({ ...f, code: v.toUpperCase() })}
              disabled={edit !== 'new'}
              maxLength={4}
            />
            <TextField label="Tên chi nhánh *" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
            <TextField label="Điện thoại" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} />
            <TextField label="Khu vực" value={f.area} onChange={(v) => setF({ ...f, area: v })} />
            <TextField label="Phường/Xã" value={f.ward} onChange={(v) => setF({ ...f, ward: v })} />
            <TextField label="Địa chỉ" value={f.address} onChange={(v) => setF({ ...f, address: v })} />
            <TextField
              label="Địa chỉ lấy hàng"
              value={f.pickupAddress}
              onChange={(v) => setF({ ...f, pickupAddress: v })}
            />
          </div>
        )}
      </Modal>
      <Modal
        open={!!lock}
        title={`Khóa sổ — ${lock?.name ?? ''}`}
        onClose={() => setLock(null)}
        footer={
          <>
            <Button onClick={() => setLock(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  await api.put(`/api/v1/platform/branches/${lock!.id}/lock-date`, {
                    lockDate: lockDate || null,
                  })
                  setLock(null)
                  await load()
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
        <p className="k-muted">
          Chứng từ có ngày từ ngày khóa trở về trước không tạo / sửa / hủy được. Để trống = mở khóa.
        </p>
        <TextField label="Khóa sổ đến hết ngày" type="date" value={lockDate} onChange={setLockDate} />
      </Modal>
    </div>
  )
}
