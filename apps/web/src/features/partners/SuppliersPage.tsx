/** Nhà cung cấp (S08): danh sách theo chi nhánh (QĐ-09), thêm/sửa, nhập/xuất Excel, công nợ, lịch sử. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  Page,
  PartnerDebtDto,
  PartnerHistoryRowDto,
  PurchaseReceiptListItemDto,
  SupplierDto,
  SupplierGroupDto,
} from '@kiot/api-client'
import {
  Badge,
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
  formatDateTime,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { DebtAdjustDialog, DebtPaymentDialog, type PartnerRef } from '../cashbook/DebtActions'
import { saveBlob } from '../catalog/shared'

const DOC_LABEL: Record<string, string> = {
  PN: 'Nhập hàng',
  THN: 'Trả hàng nhập',
  PC: 'Phiếu chi',
  PT: 'Phiếu thu',
  CKTT: 'Chiết khấu TT',
  DCN: 'Điều chỉnh',
}

type Form = {
  code: string
  name: string
  phone: string
  email: string
  address: string
  area: string
  ward: string
  organization: string
  taxCode: string
  contactName: string
  groupId: string
  note: string
}
const EMPTY: Form = {
  code: '',
  name: '',
  phone: '',
  email: '',
  address: '',
  area: '',
  ward: '',
  organization: '',
  taxCode: '',
  contactName: '',
  groupId: '',
  note: '',
}
const nul = (v: string) => (v.trim() ? v.trim() : null)

export function SupplierForm({
  open,
  supplier,
  groups,
  onClose,
  onSaved,
}: {
  open: boolean
  supplier: SupplierDto | null
  groups: SupplierGroupDto[]
  onClose: () => void
  onSaved: (s: SupplierDto) => void
}) {
  const [f, setF] = useState<Form>(EMPTY)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setF(
      supplier
        ? {
            code: supplier.code,
            name: supplier.name,
            phone: supplier.phone ?? '',
            email: supplier.email ?? '',
            address: supplier.address ?? '',
            area: supplier.area ?? '',
            ward: supplier.ward ?? '',
            organization: supplier.organization ?? '',
            taxCode: supplier.taxCode ?? '',
            contactName: supplier.contactName ?? '',
            groupId: supplier.groupId ?? '',
            note: supplier.note ?? '',
          }
        : EMPTY,
    )
  }, [open, supplier])
  const set = (k: keyof Form) => (v: string) => setF((x) => ({ ...x, [k]: v }))
  const save = async () => {
    setBusy(true)
    setErr(null)
    const body = {
      code: f.code.trim() || undefined,
      name: f.name.trim(),
      phone: nul(f.phone),
      email: nul(f.email),
      address: nul(f.address),
      area: nul(f.area),
      ward: nul(f.ward),
      organization: nul(f.organization),
      taxCode: nul(f.taxCode),
      contactName: nul(f.contactName),
      groupId: nul(f.groupId),
      note: nul(f.note),
    }
    try {
      onSaved(
        supplier
          ? await api.put<SupplierDto>(`/api/v1/partners/suppliers/${supplier.id}`, body)
          : await api.post<SupplierDto>('/api/v1/partners/suppliers', body),
      )
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      wide
      title={supplier ? `Sửa ${supplier.code}` : 'Thêm nhà cung cấp'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={busy || !f.name.trim()} onClick={save}>
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
        <TextField label="Mã NCC" placeholder="Tự sinh nếu bỏ trống" value={f.code} onChange={set('code')} />
        <TextField label="Tên NCC *" value={f.name} onChange={set('name')} />
        <TextField label="Điện thoại" value={f.phone} onChange={set('phone')} />
        <TextField label="Email" value={f.email} onChange={set('email')} />
        <TextField label="Địa chỉ" value={f.address} onChange={set('address')} />
        <TextField label="Khu vực" value={f.area} onChange={set('area')} />
        <TextField label="Phường/Xã" value={f.ward} onChange={set('ward')} />
        <SelectField
          label="Nhóm NCC"
          value={f.groupId}
          onChange={set('groupId')}
          placeholder="—"
          options={groups.map((g) => ({ value: g.id, label: g.name }))}
        />
        <TextField label="Công ty" value={f.organization} onChange={set('organization')} />
        <TextField label="Mã số thuế" value={f.taxCode} onChange={set('taxCode')} />
        <TextField label="Người liên hệ" value={f.contactName} onChange={set('contactName')} />
        <TextField label="Ghi chú" value={f.note} onChange={set('note')} />
      </div>
    </Modal>
  )
}

function SupplierDetail({
  id,
  groups,
  onClose,
  onChanged,
}: {
  id: string | null
  groups: SupplierGroupDto[]
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [sup, setSup] = useState<SupplierDto | null>(null)
  const [tab, setTab] = useState<'info' | 'receipts' | 'debt' | 'history'>('info')
  const [receipts, setReceipts] = useState<PurchaseReceiptListItemDto[]>([])
  const [debt, setDebt] = useState<PartnerDebtDto | null>(null)
  const [hist, setHist] = useState<PartnerHistoryRowDto[]>([])
  const [edit, setEdit] = useState(false)
  const [dlg, setDlg] = useState<'pay' | 'discount' | 'adjust' | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const load = async () => {
    if (!id) return
    setSup(await api.get<SupplierDto>(`/api/v1/partners/suppliers/${id}`))
    if (s.can('purchasing.receipt.view'))
      setReceipts(
        (
          await api.get<Page<PurchaseReceiptListItemDto>>('/api/v1/purchasing/purchase-receipts', {
            supplierId: id,
            status: 'COMPLETED,CANCELLED',
            limit: '100',
          })
        ).items,
      )
    if (s.can('partners.supplier.debt.view')) {
      setDebt(await api.get<PartnerDebtDto>(`/api/v1/partners/suppliers/${id}/debt`))
      setHist((await api.get<Page<PartnerHistoryRowDto>>(`/api/v1/partners/suppliers/${id}/history`)).items)
    }
  }
  useEffect(() => {
    setErr(null)
    setTab('info')
    setSup(null)
    void load().catch(setErr)
  }, [id])
  const ref: PartnerRef | null = useMemo(
    () => (sup ? { type: 'SUPPLIER', id: sup.id, name: sup.name, debt: sup.debt } : null),
    [sup],
  )
  if (!id) return null
  const refreshAll = async () => {
    setDlg(null)
    await load().catch(setErr)
    onChanged()
  }
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      toast.success(msg)
      await refreshAll()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <Modal open wide title={sup ? `${sup.code} — ${sup.name}` : 'Nhà cung cấp'} onClose={onClose}>
      <ErrorBanner error={err} />
      {sup && (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'info', label: 'Thông tin' },
              ...(s.can('purchasing.receipt.view')
                ? [{ key: 'receipts' as const, label: 'Lịch sử nhập hàng' }]
                : []),
              ...(s.can('partners.supplier.debt.view')
                ? [
                    { key: 'debt' as const, label: 'Nợ cần trả' },
                    { key: 'history' as const, label: 'Lịch sử công nợ' },
                  ]
                : []),
            ]}
          />
          {tab === 'info' && (
            <>
              <table className="k-table">
                <tbody>
                  <tr>
                    <th>Điện thoại</th>
                    <td>{sup.phone}</td>
                    <th>Email</th>
                    <td>{sup.email}</td>
                  </tr>
                  <tr>
                    <th>Địa chỉ</th>
                    <td>{[sup.address, sup.ward, sup.area].filter(Boolean).join(', ')}</td>
                    <th>Nhóm</th>
                    <td>{sup.groupName}</td>
                  </tr>
                  <tr>
                    <th>Công ty</th>
                    <td>{sup.organization}</td>
                    <th>Mã số thuế</th>
                    <td>{sup.taxCode}</td>
                  </tr>
                  <tr>
                    <th>Trạng thái</th>
                    <td>
                      <StatusBadge status={sup.status} />
                    </td>
                    <th>Nợ cần trả</th>
                    <td>{formatMoney(sup.debt)}</td>
                  </tr>
                  <tr>
                    <th>Ghi chú</th>
                    <td colSpan={3}>{sup.note}</td>
                  </tr>
                </tbody>
              </table>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                {s.can('partners.supplier.delete') && (
                  <Button variant="danger" onClick={() => setConfirmDel(true)}>
                    Xóa
                  </Button>
                )}
                {s.can('partners.supplier.update') && (
                  <>
                    <Button
                      onClick={() =>
                        act(
                          () =>
                            api.post(
                              `/api/v1/partners/suppliers/${sup.id}/${sup.status === 'ACTIVE' ? 'deactivate' : 'activate'}`,
                              {},
                            ),
                          sup.status === 'ACTIVE' ? 'Đã ngừng hoạt động' : 'Đã cho hoạt động',
                        )
                      }
                    >
                      {sup.status === 'ACTIVE' ? 'Ngừng hoạt động' : 'Cho hoạt động'}
                    </Button>
                    <Button variant="primary" onClick={() => setEdit(true)}>
                      Sửa
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
          {tab === 'receipts' && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Thời gian</th>
                  <th className="k-num">Cần trả NCC</th>
                  <th className="k-num">Đã trả</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td>{r.code}</td>
                    <td>{formatDateTime(r.txnTime)}</td>
                    <td className="k-num">{formatMoney(r.totalPayable)}</td>
                    <td className="k-num">{formatMoney(r.paid)}</td>
                    <td>
                      {r.status === 'CANCELLED' ? (
                        <Badge tone="danger">Đã hủy</Badge>
                      ) : (
                        <Badge tone="success">Đã nhập</Badge>
                      )}
                    </td>
                  </tr>
                ))}
                {!receipts.length && (
                  <tr>
                    <td colSpan={5} className="k-muted">
                      Chưa có phiếu nhập
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {tab === 'debt' && debt && (
            <>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 8 }}>
                <span>
                  Nợ cần trả: <b>{formatMoney(debt.debt)}</b>
                </span>
                {debt.unallocatedCredit !== '0' && (
                  <span className="k-muted">Đã trả chưa phân bổ: {formatMoney(debt.unallocatedCredit)}</span>
                )}
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  {s.can('partners.supplier.debt.adjust') && (
                    <>
                      <Button onClick={() => setDlg('adjust')}>Điều chỉnh</Button>
                      <Button onClick={() => setDlg('discount')}>Chiết khấu TT</Button>
                    </>
                  )}
                  {s.can('partners.supplier.debt.pay') && s.can('cashbook.payment.create') && (
                    <Button variant="primary" onClick={() => setDlg('pay')}>
                      Thanh toán
                    </Button>
                  )}
                </span>
              </div>
              <table className="k-table">
                <thead>
                  <tr>
                    <th>Chứng từ</th>
                    <th>Thời gian</th>
                    <th className="k-num">Giá trị</th>
                    <th className="k-num">Còn nợ</th>
                    <th className="k-num">Số ngày</th>
                  </tr>
                </thead>
                <tbody>
                  {debt.openDocuments
                    .filter((d) => d.side === 'DEBIT')
                    .map((d) => (
                      <tr key={d.docType + d.docId}>
                        <td>
                          {d.code} <span className="k-muted">{DOC_LABEL[d.docType] ?? d.docType}</span>
                        </td>
                        <td>{formatDateTime(d.txnTime)}</td>
                        <td className="k-num">{formatMoney(d.original)}</td>
                        <td className="k-num">{formatMoney(d.remaining)}</td>
                        <td className="k-num">{d.ageDays}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </>
          )}
          {tab === 'history' && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Chứng từ</th>
                  <th className="k-num">Giá trị</th>
                  <th className="k-num">Nợ sau</th>
                </tr>
              </thead>
              <tbody>
                {hist.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.txnTime)}</td>
                    <td>
                      {h.docCode} <span className="k-muted">{DOC_LABEL[h.docType] ?? h.docType}</span>{' '}
                      {h.isReversal && <Badge tone="danger">Hủy</Badge>}
                    </td>
                    <td className="k-num">{formatMoney(h.amountChange)}</td>
                    <td className="k-num">{formatMoney(h.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <SupplierForm
            open={edit}
            supplier={sup}
            groups={groups}
            onClose={() => setEdit(false)}
            onSaved={(n) => {
              setEdit(false)
              setSup(n)
              onChanged()
            }}
          />
          <DebtPaymentDialog
            partner={dlg === 'pay' ? ref : null}
            openDocs={debt?.openDocuments ?? []}
            onClose={() => setDlg(null)}
            onDone={refreshAll}
          />
          <DebtAdjustDialog
            partner={dlg === 'discount' || dlg === 'adjust' ? ref : null}
            kind={dlg === 'adjust' ? 'adjust' : 'discount'}
            onClose={() => setDlg(null)}
            onDone={refreshAll}
          />
          <ConfirmDialog
            open={confirmDel}
            danger
            title="Xóa nhà cung cấp"
            message="Chứng từ cũ vẫn giữ, tên NCC hiện kèm {DEL}."
            onClose={() => setConfirmDel(false)}
            onConfirm={async () => {
              setConfirmDel(false)
              try {
                await api.del(`/api/v1/partners/suppliers/${sup.id}`)
                toast.success('Đã xóa')
                onChanged()
                onClose()
              } catch (e) {
                setErr(e)
              }
            }}
          />
        </>
      )}
    </Modal>
  )
}

export function SuppliersPage() {
  const s = useSession()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  const [groupId, setGroupId] = useState('')
  const [groups, setGroups] = useState<SupplierGroupDto[]>([])
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const loadGroups = () =>
    api.get<{ items: SupplierGroupDto[] }>('/api/v1/partners/supplier-groups').then((r) => setGroups(r.items))
  useEffect(() => {
    void loadGroups()
  }, [s.branchId])
  const page = usePage<SupplierDto>(
    (cursor) => api.get<Page<SupplierDto>>('/api/v1/partners/suppliers', { q, status, groupId, cursor }),
    [q, status, groupId, s.branchId],
  )
  const showDebt = s.can('partners.supplier.debt.view')
  return (
    <div className="k-page">
      <PageHeader
        title="Nhà cung cấp"
        actions={
          <>
            {s.can('partners.supplier.update') && (
              <Button
                onClick={() => {
                  const name = window.prompt('Tên nhóm nhà cung cấp')
                  if (name)
                    void api
                      .post('/api/v1/partners/supplier-groups', { name })
                      .then(loadGroups)
                      .catch((e) => toast.error(e))
                }}
              >
                + Nhóm
              </Button>
            )}
            {s.can('partners.supplier.import') && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    try {
                      const r = await api.upload<{ created: number; updated: number }>(
                        '/api/v1/partners/suppliers/import',
                        file,
                        file.name,
                      )
                      toast.success(`Đã nhập: mới ${r.created}, cập nhật ${r.updated}`)
                      void page.reload()
                    } catch (err) {
                      toast.error(err)
                    }
                  }}
                />
                <Button onClick={() => fileRef.current?.click()}>Nhập file</Button>
              </>
            )}
            {s.can('partners.supplier.export') && (
              <Button onClick={() => void saveBlob('/api/v1/partners/suppliers/export', 'nha-cung-cap.xlsx')}>
                Xuất Excel
              </Button>
            )}
            {s.can('partners.supplier.create') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + Nhà cung cấp
              </Button>
            )}
          </>
        }
      />
      <ErrorBanner error={page.error} />
      <DataTable
        id="suppliers"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="nha-cung-cap"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 280 }}
              placeholder="Tìm mã, tên, điện thoại"
              aria-label="Tìm nhà cung cấp"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Nhóm"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
            >
              <option value="">Mọi nhóm</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
              <option value="ALL">Tất cả</option>
            </select>
          </>
        }
        columns={[
          { key: 'code', title: 'Mã NCC', width: 120 },
          { key: 'name', title: 'Tên nhà cung cấp' },
          { key: 'phone', title: 'Điện thoại', width: 130 },
          { key: 'groupName', title: 'Nhóm', width: 140 },
          ...(showDebt
            ? [
                {
                  key: 'debt',
                  title: 'Nợ cần trả',
                  align: 'right' as const,
                  width: 140,
                  render: (x: SupplierDto) => formatMoney(x.debt),
                },
              ]
            : []),
          {
            key: 'status',
            title: 'Trạng thái',
            width: 130,
            render: (x: SupplierDto) => <StatusBadge status={x.status} />,
          },
        ]}
      />
      <SupplierForm
        open={creating}
        supplier={null}
        groups={groups}
        onClose={() => setCreating(false)}
        onSaved={(n) => {
          setCreating(false)
          toast.success(`Đã thêm ${n.code}`)
          void page.reload()
        }}
      />
      <SupplierDetail
        id={open}
        groups={groups}
        onClose={() => setOpen(null)}
        onChanged={() => void page.reload()}
      />
    </div>
  )
}
