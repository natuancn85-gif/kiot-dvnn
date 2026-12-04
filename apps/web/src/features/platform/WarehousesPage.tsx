import { useEffect, useState } from 'react'
import type { WarehouseDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  StatusBadge,
  TextField,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

export function WarehousesPage() {
  const s = useSession()
  const [rows, setRows] = useState<WarehouseDto[]>([])
  const [edit, setEdit] = useState<WarehouseDto | 'new' | null>(null)
  const [f, setF] = useState({ code: '', name: '', allowsDirectSale: true, isDefault: false })
  const [del, setDel] = useState<WarehouseDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const load = () =>
    api
      .get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  const branch = s.me?.branches.find((b) => b.id === s.branchId)
  return (
    <div className="k-page">
      <PageHeader
        title={`Kho hàng — ${branch?.name ?? ''}`}
        actions={
          s.can('platform.warehouse.create') && (
            <Button
              variant="primary"
              onClick={() => {
                setErr(null)
                setEdit('new')
                setF({ code: '', name: '', allowsDirectSale: true, isDefault: false })
              }}
            >
              + Thêm kho
            </Button>
          )
        }
      />
      <ErrorBanner error={!edit && !del ? err : null} />
      <DataTable
        id="warehouses"
        rows={rows}
        rowKey={(w) => w.id}
        onRowClick={
          s.can('platform.warehouse.update')
            ? (w) => {
                setErr(null)
                setEdit(w)
                setF({
                  code: w.code,
                  name: w.name,
                  allowsDirectSale: w.allowsDirectSale,
                  isDefault: w.isDefault,
                })
              }
            : undefined
        }
        columns={[
          { key: 'code', title: 'Mã kho' },
          {
            key: 'name',
            title: 'Tên kho',
            render: (w) => (
              <>
                {w.name} {w.isDefault && <Badge tone="info">mặc định</Badge>}
              </>
            ),
          },
          { key: 'allowsDirectSale', title: 'Bán trực tiếp', render: (w) => (w.allowsDirectSale ? '✓' : '') },
          { key: 'status', title: 'Trạng thái', render: (w) => <StatusBadge status={w.status} /> },
          {
            key: 'act',
            title: '',
            render: (w) =>
              !w.isDefault && w.status === 'ACTIVE' && s.can('platform.warehouse.delete') ? (
                <span onClick={(e) => e.stopPropagation()}>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setErr(null)
                      setDel(w)
                    }}
                  >
                    Xóa
                  </Button>
                </span>
              ) : null,
          },
        ]}
      />
      <Modal
        open={!!edit}
        title={edit === 'new' ? 'Thêm kho' : 'Sửa kho'}
        onClose={() => setEdit(null)}
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Bỏ qua</Button>
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  if (edit === 'new')
                    await api.post('/api/v1/platform/warehouses', {
                      code: f.code,
                      name: f.name,
                      allowsDirectSale: f.allowsDirectSale,
                    })
                  else
                    await api.put(`/api/v1/platform/warehouses/${edit!.id}`, {
                      name: f.name,
                      allowsDirectSale: f.allowsDirectSale,
                      ...(f.isDefault && !edit!.isDefault ? { isDefault: true } : {}),
                    })
                  setEdit(null)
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
        <TextField
          label="Mã kho *"
          value={f.code}
          onChange={(v) => setF({ ...f, code: v.toUpperCase() })}
          disabled={edit !== 'new'}
        />
        <TextField label="Tên kho *" value={f.name} onChange={(v) => setF({ ...f, name: v })} />
        <div style={{ display: 'flex', gap: 16 }}>
          <Checkbox
            label="Bán trực tiếp (hiện trên màn hình bán hàng)"
            checked={f.allowsDirectSale}
            onChange={(v) => setF({ ...f, allowsDirectSale: v })}
          />
          {edit !== 'new' && (
            <Checkbox
              label="Kho mặc định"
              checked={f.isDefault}
              disabled={typeof edit === 'object' && edit !== null && edit.isDefault}
              onChange={(v) => setF({ ...f, isDefault: v })}
            />
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Xóa kho"
        danger
        confirmText="Xóa"
        message={
          <>
            Xóa kho <b>{del?.name}</b>? Chỉ xóa được khi mọi hàng trong kho có tồn = 0.
            {err ? <ErrorBanner error={err} /> : null}
          </>
        }
        onClose={() => setDel(null)}
        onConfirm={async () => {
          try {
            await api.del(`/api/v1/platform/warehouses/${del!.id}`)
            setDel(null)
            await load()
          } catch (e) {
            setErr(e)
          }
        }}
      />
    </div>
  )
}
