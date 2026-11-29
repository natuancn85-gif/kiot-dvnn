/** Nhóm khách hàng (S10): giảm giá mặc định, điều kiện tự xếp nhóm (xem trước số khách), thêm / gỡ tay, khôi phục. */
import { useEffect, useState } from 'react'
import type { CustomerGroupDto, GroupConditionDto, GroupMemberDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  PageHeader,
  PercentInput,
  SelectField,
  Tabs,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'

const FIELDS: { value: GroupConditionDto['field']; label: string }[] = [
  { value: 'totalNet', label: 'Tổng bán trừ trả hàng' },
  { value: 'totalInvoiced', label: 'Tổng bán' },
  { value: 'invoiceCount', label: 'Số lần mua' },
  { value: 'debt', label: 'Nợ hiện tại' },
  { value: 'points', label: 'Điểm hiện tại' },
  { value: 'totalPoints', label: 'Tổng điểm' },
  { value: 'age', label: 'Tuổi' },
  { value: 'birthMonth', label: 'Tháng sinh' },
  { value: 'gender', label: 'Giới tính (MALE/FEMALE)' },
  { value: 'area', label: 'Khu vực' },
  { value: 'type', label: 'Loại khách (PERSON/ORGANIZATION)' },
]
const OPS: GroupConditionDto['op'][] = ['>=', '<=', '>', '<', '=', '!=']

function GroupForm({
  open,
  group,
  onClose,
  onSaved,
}: {
  open: boolean
  group: CustomerGroupDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [discMode, setDiscMode] = useState<'VND' | 'PCT'>('PCT')
  const [disc, setDisc] = useState('')
  const [auto, setAuto] = useState(false)
  const [applyNow, setApplyNow] = useState(true)
  const [conds, setConds] = useState<GroupConditionDto[]>([])
  const [note, setNote] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setCount(null)
    setName(group?.name ?? '')
    setDiscMode(group?.discount ? 'VND' : 'PCT')
    setDisc(group?.discount ?? group?.discountRatio ?? '')
    setAuto(group?.autoUpdate ?? false)
    setConds(group?.conditions ?? [])
    setNote(group?.note ?? '')
  }, [open, group])
  if (!open) return null
  const body = {
    name: name.trim(),
    ...(disc ? (discMode === 'PCT' ? { discountRatio: disc } : { discount: disc }) : {}),
    autoUpdate: auto,
    conditions: conds,
    note: note.trim() || null,
    applyNow,
  }
  return (
    <Modal
      open
      wide
      title={group ? `Sửa nhóm ${group.name}` : 'Thêm nhóm khách hàng'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            onClick={async () => {
              setErr(null)
              try {
                if (group) await api.put(`/api/v1/partners/customer-groups/${group.id}`, body)
                else await api.post('/api/v1/partners/customer-groups', body)
                onSaved()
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
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '0 12px', alignItems: 'end' }}>
        <TextField label="Tên nhóm *" value={name} onChange={setName} />
        <SelectField
          label="Giảm giá theo"
          value={discMode}
          onChange={(v) => {
            setDiscMode(v as 'VND' | 'PCT')
            setDisc('')
          }}
          options={[
            { value: 'PCT', label: '%' },
            { value: 'VND', label: 'VNĐ' },
          ]}
        />
        <Field label="Giảm giá mặc định">
          {discMode === 'PCT' ? (
            <PercentInput aria-label="Giảm giá %" value={disc} onChange={setDisc} />
          ) : (
            <MoneyInput aria-label="Giảm giá" value={disc} onChange={setDisc} />
          )}
        </Field>
      </div>
      <h4>Điều kiện tự xếp nhóm</h4>
      {conds.map((c, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
          <select
            className="k-select"
            aria-label={`Chỉ tiêu ${i + 1}`}
            value={c.field}
            onChange={(e) =>
              setConds(
                conds.map((x, j) =>
                  j === i ? { ...x, field: e.target.value as GroupConditionDto['field'] } : x,
                ),
              )
            }
          >
            {FIELDS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <select
            className="k-select"
            aria-label={`Phép so ${i + 1}`}
            value={c.op}
            onChange={(e) =>
              setConds(
                conds.map((x, j) => (j === i ? { ...x, op: e.target.value as GroupConditionDto['op'] } : x)),
              )
            }
          >
            {OPS.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <input
            className="k-input"
            aria-label={`Giá trị ${i + 1}`}
            value={c.value}
            onChange={(e) => setConds(conds.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
          />
          <Button size="sm" onClick={() => setConds(conds.filter((_, j) => j !== i))}>
            ✕
          </Button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button size="sm" onClick={() => setConds([...conds, { field: 'totalNet', op: '>=', value: '' }])}>
          + Điều kiện
        </Button>
        {conds.length > 0 && (
          <Button
            size="sm"
            onClick={async () => {
              setErr(null)
              try {
                setCount(
                  (
                    await api.post<{ count: number }>('/api/v1/partners/customer-groups/preview', {
                      conditions: conds,
                    })
                  ).count,
                )
              } catch (e) {
                setErr(e)
              }
            }}
          >
            Xem số khách khớp
          </Button>
        )}
        {count !== null && (
          <span>
            Khớp: <b>{count}</b> khách
          </span>
        )}
      </div>
      <div style={{ display: 'flex', gap: 16, marginTop: 10 }}>
        <Checkbox
          label="Tự thêm khách mới đủ điều kiện và gỡ khách không còn đủ"
          checked={auto}
          onChange={setAuto}
        />
        <Checkbox label="Thêm ngay khách hiện có đủ điều kiện" checked={applyNow} onChange={setApplyNow} />
      </div>
      <TextField label="Ghi chú" value={note} onChange={setNote} />
    </Modal>
  )
}

function Members({ group, onClose }: { group: CustomerGroupDto | null; onClose: () => void }) {
  const toast = useToast()
  const [tab, setTab] = useState<'in' | 'removed'>('in')
  const [rows, setRows] = useState<GroupMemberDto[]>([])
  const load = () =>
    group &&
    api
      .get<{ items: GroupMemberDto[] }>(`/api/v1/partners/customer-groups/${group.id}/members`, {
        removed: tab === 'removed' ? 'true' : 'false',
      })
      .then((r) => setRows(r.items))
  useEffect(() => {
    void load()
  }, [group, tab])
  if (!group) return null
  const act = async (body: { add?: string[]; remove?: string[] }) => {
    try {
      await api.post(`/api/v1/partners/customer-groups/${group.id}/members`, body)
      await load()
    } catch (e) {
      toast.error(e)
    }
  }
  return (
    <Modal open wide title={`Thành viên — ${group.name}`} onClose={onClose}>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'in', label: 'Trong nhóm' },
          { key: 'removed', label: 'Đã gỡ tay' },
        ]}
      />
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Tên</th>
            <th>Điện thoại</th>
            <th>Cách vào nhóm</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.customerId}>
              <td>{m.code}</td>
              <td>{m.name}</td>
              <td>{m.phone}</td>
              <td>{m.source === 'AUTO' ? 'Tự động' : 'Thêm tay'}</td>
              <td>
                {tab === 'in' ? (
                  <Button size="sm" onClick={() => void act({ remove: [m.customerId] })}>
                    Gỡ
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => void act({ add: [m.customerId] })}>
                    Khôi phục
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="k-muted">
        Khách gỡ tay không tự quay lại nhóm. Thêm khách vào nhóm ở màn hình Khách hàng → Sửa → Nhóm.
      </p>
    </Modal>
  )
}

export function CustomerGroupsPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<CustomerGroupDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [form, setForm] = useState<{ group: CustomerGroupDto | null } | null>(null)
  const [members, setMembers] = useState<CustomerGroupDto | null>(null)
  const [del, setDel] = useState<CustomerGroupDto | null>(null)
  const load = () =>
    api
      .get<{ items: CustomerGroupDto[] }>('/api/v1/partners/customer-groups')
      .then((r) => setRows(r.items))
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  return (
    <div className="k-page">
      <PageHeader
        title="Nhóm khách hàng"
        actions={
          s.can('partners.customer_group.create') && (
            <Button variant="primary" onClick={() => setForm({ group: null })}>
              + Nhóm khách
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="customer-groups"
        rows={rows}
        rowKey={(g) => g.id}
        onRowClick={(g) => setMembers(g)}
        columns={[
          { key: 'name', title: 'Tên nhóm' },
          {
            key: 'discount',
            title: 'Giảm giá',
            width: 120,
            render: (g) =>
              g.discountRatio ? `${g.discountRatio}%` : g.discount ? formatMoney(g.discount) : '',
          },
          {
            key: 'autoUpdate',
            title: 'Tự cập nhật',
            width: 130,
            render: (g) => (g.autoUpdate ? <Badge tone="info">Tự động</Badge> : ''),
          },
          { key: 'memberCount', title: 'Số khách (CN này)', align: 'right', width: 150 },
          {
            key: 'actions',
            title: '',
            width: 200,
            render: (g) => (
              <span style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                {s.can('partners.customer_group.update') && (
                  <Button size="sm" onClick={() => setForm({ group: g })}>
                    Sửa
                  </Button>
                )}
                {s.can('partners.customer_group.update') && g.conditions.length > 0 && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        const r = await api.post<{ added: number; removed: number }>(
                          `/api/v1/partners/customer-groups/${g.id}/recompute`,
                          {},
                        )
                        toast.success(`Thêm ${r.added}, gỡ ${r.removed}`)
                        void load()
                      } catch (e) {
                        toast.error(e)
                      }
                    }}
                  >
                    Cập nhật
                  </Button>
                )}
                {s.can('partners.customer_group.delete') && (
                  <Button size="sm" variant="danger" onClick={() => setDel(g)}>
                    Xóa
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      <GroupForm
        open={!!form}
        group={form?.group ?? null}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null)
          toast.success('Đã lưu nhóm')
          void load()
        }}
      />
      <Members group={members} onClose={() => setMembers(null)} />
      <ConfirmDialog
        open={!!del}
        danger
        title={`Xóa nhóm ${del?.name ?? ''}`}
        message="Khách không bị xóa, chỉ rời nhóm."
        onClose={() => setDel(null)}
        onConfirm={async () => {
          const g = del!
          setDel(null)
          try {
            await api.del(`/api/v1/partners/customer-groups/${g.id}`)
            void load()
          } catch (e) {
            toast.error(e)
          }
        }}
      />
    </div>
  )
}
