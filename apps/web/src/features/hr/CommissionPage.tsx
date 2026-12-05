/**
 * Thiết lập hoa hồng (NV1 — CR-038, học theo KiotViet): bảng hoa hồng gồm dòng theo hàng hóa hoặc nhóm hàng,
 * mức % doanh thu hoặc VNĐ / 1 đơn vị bán. Gắn bảng cho nhân viên ở Thiết lập lương.
 */
import { useEffect, useState } from 'react'
import type { CategoryNode, CommissionTableDto, ProductLookupDto } from '@kiot/api-client'
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  MoneyInput,
  PageHeader,
  PercentInput,
  SearchSuggest,
  SelectField,
  StatusBadge,
  TextField,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { flattenCategories, loadCategories } from '../catalog/shared'
import './hr.css'

interface Item {
  productId: string | null
  categoryId: string | null
  label: string
  kind: 'PERCENT' | 'AMOUNT'
  value: string
}

function TableForm({
  open,
  table,
  onClose,
  onSaved,
}: {
  open: boolean
  table: CommissionTableDto | null
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState('')
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE')
  const [note, setNote] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [cats, setCats] = useState<{ id: string; label: string }[]>([])
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setName(table?.name ?? '')
    setStatus(table?.status ?? 'ACTIVE')
    setNote(table?.note ?? '')
    setItems(
      (table?.items ?? []).map((i) => ({
        productId: i.productId,
        categoryId: i.categoryId,
        label: i.productId ? `${i.productCode} ${i.productName}` : `Nhóm: ${i.categoryName}`,
        kind: i.kind,
        value: i.value,
      })),
    )
    void loadCategories()
      .then((c: CategoryNode[]) => setCats(flattenCategories(c)))
      .catch(() => setCats([]))
  }, [open, table])
  if (!open) return null
  const upd = (i: number, p: Partial<Item>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <Modal
      open
      wide
      title={table ? `Sửa bảng hoa hồng ${table.name}` : 'Thêm bảng hoa hồng'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            onClick={async () => {
              setErr(null)
              const body = {
                name: name.trim(),
                status,
                note: note.trim() || null,
                items: items.map((i) => ({
                  productId: i.productId,
                  categoryId: i.categoryId,
                  kind: i.kind,
                  value: i.value || '0',
                })),
              }
              try {
                if (table) await api.put(`/api/v1/hr/commission-tables/${table.id}`, body)
                else await api.post('/api/v1/hr/commission-tables', body)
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
      <div className="hr-grid3">
        <TextField label="Tên bảng hoa hồng *" value={name} onChange={setName} />
        <SelectField
          label="Trạng thái"
          value={status}
          onChange={(v) => setStatus(v as 'ACTIVE' | 'INACTIVE')}
          options={[
            { value: 'ACTIVE', label: 'Đang áp dụng' },
            { value: 'INACTIVE', label: 'Ngừng áp dụng' },
          ]}
        />
        <TextField label="Ghi chú" value={note} onChange={setNote} />
      </div>
      <div className="hr-block">
        <h4>Mức hoa hồng</h4>
        <div className="hr-row">
          <div style={{ minWidth: 280 }}>
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Thêm hàng hóa"
              placeholder="Thêm hàng: mã / tên hàng"
              load={(q) =>
                api.get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q }).then((r) => r.items)
              }
              onPick={(p) => {
                if (items.some((x) => x.productId === p.id)) return
                setItems([
                  ...items,
                  {
                    productId: p.id,
                    categoryId: null,
                    label: `${p.code} ${p.fullName}`,
                    kind: 'PERCENT',
                    value: '',
                  },
                ])
              }}
              itemKey={(p) => p.id}
              renderItem={(p) => (
                <span>
                  <b>{p.code}</b> {p.fullName}
                </span>
              )}
            />
          </div>
          <select
            className="k-select"
            aria-label="Thêm nhóm hàng"
            value=""
            onChange={(e) => {
              const c = cats.find((x) => x.id === e.target.value)
              if (!c || items.some((x) => x.categoryId === c.id)) return
              setItems([
                ...items,
                {
                  productId: null,
                  categoryId: c.id,
                  label: `Nhóm: ${c.label.replace(/^(— )+/, '')}`,
                  kind: 'PERCENT',
                  value: '',
                },
              ])
            }}
          >
            <option value="">+ Thêm nhóm hàng…</option>
            {cats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <table className="k-table">
          <thead>
            <tr>
              <th>Hàng hóa / nhóm hàng</th>
              <th style={{ width: 160 }}>Tính theo</th>
              <th style={{ width: 180 }}>Mức</th>
              <th style={{ width: 50 }} />
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="k-muted">
                  Chưa có dòng nào. Hàng có dòng riêng dùng mức của hàng; không có thì dùng mức của nhóm hàng
                  gần nhất.
                </td>
              </tr>
            )}
            {items.map((it, i) => (
              <tr key={it.productId ?? it.categoryId}>
                <td>{it.label}</td>
                <td>
                  <select
                    className="k-select"
                    aria-label={`Tính theo ${i + 1}`}
                    value={it.kind}
                    onChange={(e) => upd(i, { kind: e.target.value as Item['kind'], value: '' })}
                  >
                    <option value="PERCENT">% doanh thu</option>
                    <option value="AMOUNT">VNĐ / đơn vị bán</option>
                  </select>
                </td>
                <td>
                  {it.kind === 'PERCENT' ? (
                    <PercentInput
                      aria-label={`Mức ${i + 1}`}
                      value={it.value}
                      onChange={(v) => upd(i, { value: v })}
                    />
                  ) : (
                    <MoneyInput
                      aria-label={`Mức ${i + 1}`}
                      value={it.value}
                      onChange={(v) => upd(i, { value: v })}
                    />
                  )}
                </td>
                <td>
                  <Button
                    size="sm"
                    aria-label={`Bỏ dòng ${i + 1}`}
                    onClick={() => setItems(items.filter((_, j) => j !== i))}
                  >
                    ✕
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

export function CommissionPage() {
  const s = useSession()
  const toast = useToast()
  const [rows, setRows] = useState<CommissionTableDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [form, setForm] = useState<{ table: CommissionTableDto | null } | null>(null)
  const [del, setDel] = useState<CommissionTableDto | null>(null)
  const load = () =>
    api
      .get<{ items: CommissionTableDto[] }>('/api/v1/hr/commission-tables')
      .then((r) => {
        setRows(r.items)
        setErr(null)
      })
      .catch(setErr)
  useEffect(() => {
    void load()
  }, [s.branchId])
  const manage = s.can('hr.commission.create|hr.commission.update|hr.commission.delete')
  return (
    <div className="k-page">
      <PageHeader
        title="Thiết lập hoa hồng"
        actions={
          manage && (
            <Button variant="primary" onClick={() => setForm({ table: null })}>
              + Bảng hoa hồng
            </Button>
          )
        }
      />
      <ErrorBanner error={err} />
      <DataTable
        id="hr-commission"
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={
          manage
            ? async (r) => {
                try {
                  setForm({
                    table: await api.get<CommissionTableDto>(`/api/v1/hr/commission-tables/${r.id}`),
                  })
                } catch (e) {
                  toast.error(e)
                }
              }
            : undefined
        }
        empty="Chưa có bảng hoa hồng."
        columns={[
          { key: 'name', title: 'Tên bảng hoa hồng' },
          { key: 'itemCount', title: 'Số dòng', align: 'right', width: 110 },
          { key: 'employeeCount', title: 'Nhân viên áp dụng', align: 'right', width: 160 },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 160,
            render: (r) => <StatusBadge status={r.status} />,
          },
          {
            key: 'actions',
            title: '',
            width: 90,
            render: (r) =>
              manage && (
                <span onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="danger" onClick={() => setDel(r)}>
                    Xóa
                  </Button>
                </span>
              ),
          },
        ]}
      />
      <TableForm
        open={!!form}
        table={form?.table ?? null}
        onClose={() => setForm(null)}
        onSaved={() => {
          setForm(null)
          toast.success('Đã lưu bảng hoa hồng')
          void load()
        }}
      />
      <ConfirmDialog
        open={!!del}
        danger
        title={`Xóa bảng ${del?.name ?? ''}`}
        message="Bảng đang gắn cho nhân viên thì phải gỡ khỏi nhân viên trước."
        onClose={() => setDel(null)}
        onConfirm={async () => {
          const r = del!
          setDel(null)
          try {
            await api.del(`/api/v1/hr/commission-tables/${r.id}`)
            void load()
          } catch (e) {
            toast.error(e)
          }
        }}
      />
    </div>
  )
}
