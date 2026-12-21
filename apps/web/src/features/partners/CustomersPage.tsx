/** Khách hàng (S10): theo chi nhánh (QĐ-09), thêm/sửa (gồm thông tin HĐĐT, hạn mức nợ, nhóm), nhập/xuất Excel, công nợ, lịch sử. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  CustomerDto,
  CustomerGroupDto,
  Page,
  PartnerDebtDto,
  PartnerHistoryRowDto,
} from '@kiot/api-client'
import {
  DateInput,
  MultiSelect,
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
  SelectField,
  StatusBadge,
  Tabs,
  TextField,
  formatDateTime,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import { DebtAdjustDialog, DebtPaymentDialog, type PartnerRef } from '../cashbook/DebtActions'
import { saveBlob } from '../catalog/shared'
import {
  DOC_LABEL,
  DebtExportButton,
  DocLink,
  CustomerOrderHistory,
  CustomerSalesHistory,
} from './PartnerHistory'

const EINV_FIELDS: [string, string][] = [
  ['buyerName', 'Tên người mua'],
  ['unitName', 'Tên đơn vị'],
  ['address', 'Địa chỉ xuất HĐ'],
  ['email', 'Email nhận HĐ'],
  ['phone', 'SĐT'],
  ['budgetCode', 'Mã ĐVQHNS'],
  ['bankName', 'Ngân hàng'],
  ['bankAccount', 'Số tài khoản'],
]

type Form = Record<
  | 'code'
  | 'name'
  | 'phone'
  | 'subPhone'
  | 'email'
  | 'birthDate'
  | 'gender'
  | 'type'
  | 'organization'
  | 'taxCode'
  | 'idNumber'
  | 'passport'
  | 'facebook'
  | 'address'
  | 'area'
  | 'ward'
  | 'debtLimit'
  | 'debtDaysLimit'
  | 'note',
  string
> & { groupIds: string[]; einv: Record<string, string> }
const EMPTY: Form = {
  code: '',
  name: '',
  phone: '',
  subPhone: '',
  email: '',
  birthDate: '',
  gender: '',
  type: 'PERSON',
  organization: '',
  taxCode: '',
  idNumber: '',
  passport: '',
  facebook: '',
  address: '',
  area: '',
  ward: '',
  debtLimit: '',
  debtDaysLimit: '',
  note: '',
  groupIds: [],
  einv: {},
}
const nul = (v: string) => (v.trim() ? v.trim() : null)

export function CustomerForm({
  open,
  customer,
  groups,
  onClose,
  onSaved,
}: {
  open: boolean
  customer: CustomerDto | null
  groups: CustomerGroupDto[]
  onClose: () => void
  onSaved: (c: CustomerDto) => void
}) {
  // CR-050: không có quyền Xem điện thoại → số bị che, không sửa được.
  const phoneLocked = !!customer && !useSession().can('partners.customer.phone')
  const [f, setF] = useState<Form>(EMPTY)
  const [tab, setTab] = useState<'main' | 'more' | 'einv'>('main')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setTab('main')
    const c = customer
    setF(
      c
        ? {
            code: c.code,
            name: c.name,
            phone: c.phone ?? '',
            subPhone: c.subPhone ?? '',
            email: c.email ?? '',
            birthDate: c.birthDate ?? '',
            gender: c.gender ?? '',
            type: c.type,
            organization: c.organization ?? '',
            taxCode: c.taxCode ?? '',
            idNumber: c.idNumber ?? '',
            passport: c.passport ?? '',
            facebook: c.facebook ?? '',
            address: c.address ?? '',
            area: c.area ?? '',
            ward: c.ward ?? '',
            debtLimit: c.debtLimit ?? '',
            debtDaysLimit: c.debtDaysLimit === null ? '' : String(c.debtDaysLimit),
            note: c.note ?? '',
            groupIds: c.groupIds,
            einv: c.einvoiceInfo ?? {},
          }
        : EMPTY,
    )
  }, [open, customer])
  const set = (k: keyof Omit<Form, 'groupIds' | 'einv'>) => (v: string) => setF((x) => ({ ...x, [k]: v }))
  const save = async () => {
    setBusy(true)
    setErr(null)
    const einv = Object.fromEntries(Object.entries(f.einv).filter(([, v]) => v.trim()))
    const body = {
      code: f.code.trim() || undefined,
      name: f.name.trim(),
      // CR-050: SĐT đã che (không có quyền Xem điện thoại) → không gửi, máy chủ giữ số cũ.
      phone: phoneLocked ? undefined : nul(f.phone),
      subPhone: phoneLocked ? undefined : nul(f.subPhone),
      email: nul(f.email),
      birthDate: nul(f.birthDate),
      gender: f.gender || null,
      type: f.type,
      organization: nul(f.organization),
      taxCode: nul(f.taxCode),
      idNumber: nul(f.idNumber),
      passport: nul(f.passport),
      facebook: nul(f.facebook),
      address: nul(f.address),
      area: nul(f.area),
      ward: nul(f.ward),
      debtLimit: nul(f.debtLimit),
      debtDaysLimit: /^\d+$/.test(f.debtDaysLimit) ? Number.parseInt(f.debtDaysLimit, 10) : null,
      groupIds: f.groupIds,
      einvoiceInfo: Object.keys(einv).length ? einv : null,
      note: nul(f.note),
    }
    try {
      onSaved(
        customer
          ? await api.put<CustomerDto>(`/api/v1/partners/customers/${customer.id}`, body)
          : await api.post<CustomerDto>('/api/v1/partners/customers', body),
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
      title={customer ? `Sửa ${customer.code}` : 'Thêm khách hàng'}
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
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'main', label: 'Thông tin' },
          { key: 'more', label: 'Công nợ & nhóm' },
          { key: 'einv', label: 'Xuất hóa đơn' },
        ]}
      />
      {tab === 'main' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
          <TextField
            label="Mã khách hàng"
            placeholder="Tự sinh nếu bỏ trống"
            value={f.code}
            onChange={set('code')}
          />
          <TextField label="Tên khách hàng *" value={f.name} onChange={set('name')} />
          <TextField label="Điện thoại *" value={f.phone} onChange={set('phone')} disabled={phoneLocked} />
          <TextField label="SĐT phụ" value={f.subPhone} onChange={set('subPhone')} disabled={phoneLocked} />
          <TextField label="Ngày sinh" type="date" value={f.birthDate} onChange={set('birthDate')} />
          <SelectField
            label="Giới tính"
            value={f.gender}
            onChange={set('gender')}
            placeholder="—"
            options={[
              { value: 'MALE', label: 'Nam' },
              { value: 'FEMALE', label: 'Nữ' },
              { value: 'OTHER', label: 'Khác' },
            ]}
          />
          <TextField label="Email" value={f.email} onChange={set('email')} />
          <SelectField
            label="Loại khách"
            value={f.type}
            onChange={set('type')}
            options={[
              { value: 'PERSON', label: 'Cá nhân' },
              { value: 'ORGANIZATION', label: 'Tổ chức / hộ kinh doanh' },
            ]}
          />
          <TextField label="Địa chỉ" value={f.address} onChange={set('address')} />
          <TextField label="Khu vực" value={f.area} onChange={set('area')} />
          <TextField label="Phường/Xã" value={f.ward} onChange={set('ward')} />
          <TextField label="Công ty" value={f.organization} onChange={set('organization')} />
          <TextField label="Mã số thuế" value={f.taxCode} onChange={set('taxCode')} />
          <TextField label="CCCD" value={f.idNumber} onChange={set('idNumber')} />
          <TextField label="Hộ chiếu" value={f.passport} onChange={set('passport')} />
          <TextField label="Facebook" value={f.facebook} onChange={set('facebook')} />
          <TextField label="Ghi chú" value={f.note} onChange={set('note')} />
        </div>
      )}
      {tab === 'more' && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
            <Field label="Hạn mức nợ (VNĐ)">
              <MoneyInput aria-label="Hạn mức nợ" value={f.debtLimit} onChange={set('debtLimit')} />
            </Field>
            <TextField label="Số ngày nợ tối đa" value={f.debtDaysLimit} onChange={set('debtDaysLimit')} />
          </div>
          <Field label="Nhóm khách hàng">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              {groups.map((g) => (
                <Checkbox
                  key={g.id}
                  label={g.name}
                  checked={f.groupIds.includes(g.id)}
                  onChange={(on) =>
                    setF((x) => ({
                      ...x,
                      groupIds: on ? [...x.groupIds, g.id] : x.groupIds.filter((y) => y !== g.id),
                    }))
                  }
                />
              ))}
              {!groups.length && <span className="k-muted">Chưa có nhóm khách</span>}
            </div>
          </Field>
        </>
      )}
      {tab === 'einv' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 12px' }}>
          {EINV_FIELDS.map(([k, label]) => (
            <TextField
              key={k}
              label={label}
              value={f.einv[k] ?? ''}
              onChange={(v) => setF((x) => ({ ...x, einv: { ...x.einv, [k]: v } }))}
            />
          ))}
          <p className="k-muted">Dùng khi xuất hóa đơn điện tử (giai đoạn 2).</p>
        </div>
      )}
    </Modal>
  )
}

function CustomerDetail({
  id,
  groups,
  onClose,
  onChanged,
}: {
  id: string | null
  groups: CustomerGroupDto[]
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [c, setC] = useState<CustomerDto | null>(null)
  const [tab, setTab] = useState<'info' | 'sales' | 'orders' | 'debt' | 'history' | 'points'>('info')
  const [pts, setPts] = useState<
    {
      id: string
      txnTime: string
      docType: string
      docCode: string | null
      pointsChange: string
      balanceAfter: string
      reason: string
      isReversal: boolean
    }[]
  >([])
  const [debt, setDebt] = useState<PartnerDebtDto | null>(null)
  const [hist, setHist] = useState<PartnerHistoryRowDto[]>([])
  const [edit, setEdit] = useState(false)
  const [dlg, setDlg] = useState<'pay' | 'discount' | 'adjust' | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const load = async () => {
    if (!id) return
    setC(await api.get<CustomerDto>(`/api/v1/partners/customers/${id}`))
    if (s.can('partners.points.view'))
      setPts((await api.get<Page<(typeof pts)[number]>>(`/api/v1/partners/customers/${id}/points`)).items)
    if (s.can('partners.customer.debt.view')) {
      setDebt(await api.get<PartnerDebtDto>(`/api/v1/partners/customers/${id}/debt`))
      setHist((await api.get<Page<PartnerHistoryRowDto>>(`/api/v1/partners/customers/${id}/history`)).items)
    }
  }
  useEffect(() => {
    setErr(null)
    setTab('info')
    setC(null)
    void load().catch(setErr)
  }, [id])
  const ref: PartnerRef | null = useMemo(
    () => (c ? { type: 'CUSTOMER', id: c.id, name: c.name, debt: c.debt } : null),
    [c],
  )
  if (!id) return null
  const mine = c?.branchId === s.branchId
  const refresh = async () => {
    setDlg(null)
    await load().catch(setErr)
    onChanged()
  }
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      toast.success(msg)
      await refresh()
    } catch (e) {
      setErr(e)
    }
  }
  const over = !!c && c.debtLimit !== null && toD(c.debt).gt(c.debtLimit)
  return (
    <Modal open wide title={c ? `${c.code} — ${c.name}` : 'Khách hàng'} onClose={onClose}>
      <ErrorBanner error={err} />
      {c && (
        <>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'info', label: 'Thông tin' },
              ...(s.can('sales.invoice.view') || s.can('sales.return.view')
                ? [{ key: 'sales' as const, label: 'Lịch sử bán / trả hàng' }]
                : []),
              ...(s.can('sales.order.view') ? [{ key: 'orders' as const, label: 'Lịch sử đặt hàng' }] : []),
              ...(s.can('partners.customer.debt.view')
                ? [
                    { key: 'debt' as const, label: 'Nợ cần thu' },
                    { key: 'history' as const, label: 'Lịch sử công nợ' },
                  ]
                : []),
              ...(s.can('partners.points.view')
                ? [{ key: 'points' as const, label: `Lịch sử điểm (${c.points})` }]
                : []),
            ]}
          />
          {tab === 'info' && (
            <>
              <table className="k-table">
                <tbody>
                  <tr>
                    <th>Điện thoại</th>
                    <td>{[c.phone, c.subPhone].filter(Boolean).join(' / ')}</td>
                    <th>Chi nhánh</th>
                    <td>{c.branchName}</td>
                  </tr>
                  <tr>
                    <th>Ngày sinh</th>
                    <td>{c.birthDate}</td>
                    <th>Nhóm</th>
                    <td>{c.groupNames.join(', ')}</td>
                  </tr>
                  <tr>
                    <th>Địa chỉ</th>
                    <td>{[c.address, c.ward, c.area].filter(Boolean).join(', ')}</td>
                    <th>Mã số thuế</th>
                    <td>{c.taxCode}</td>
                  </tr>
                  <tr>
                    <th>Nợ hiện tại</th>
                    <td>
                      {formatMoney(c.debt)} {over && <Badge tone="danger">Vượt hạn mức</Badge>}
                    </td>
                    <th>Hạn mức</th>
                    <td>
                      {c.debtLimit ? formatMoney(c.debtLimit) : '—'}
                      {c.debtDaysLimit !== null && ` · ${c.debtDaysLimit} ngày`}
                    </td>
                  </tr>
                  <tr>
                    <th>Tổng bán</th>
                    <td>{formatMoney(c.totalInvoiced)}</td>
                    <th>Tổng bán trừ trả</th>
                    <td>{formatMoney(c.totalNet)}</td>
                  </tr>
                  <tr>
                    <th>Điểm</th>
                    <td>{c.points}</td>
                    <th>Lần mua cuối</th>
                    <td>{c.lastPurchaseAt ? formatDateTime(c.lastPurchaseAt) : '—'}</td>
                  </tr>
                  <tr>
                    <th>Trạng thái</th>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <th>Người phụ trách</th>
                    <td>{c.ownerName}</td>
                  </tr>
                </tbody>
              </table>
              {mine && (
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                  {s.can('partners.customer.delete') && (
                    <Button variant="danger" onClick={() => setConfirmDel(true)}>
                      Xóa
                    </Button>
                  )}
                  {s.can('partners.customer.update') && (
                    <>
                      <Button
                        onClick={() =>
                          act(
                            () =>
                              api.post(
                                `/api/v1/partners/customers/${c.id}/${c.status === 'ACTIVE' ? 'deactivate' : 'activate'}`,
                                {},
                              ),
                            c.status === 'ACTIVE' ? 'Đã ngừng hoạt động' : 'Đã cho hoạt động',
                          )
                        }
                      >
                        {c.status === 'ACTIVE' ? 'Ngừng hoạt động' : 'Cho hoạt động'}
                      </Button>
                      <Button variant="primary" onClick={() => setEdit(true)}>
                        Sửa
                      </Button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          {tab === 'sales' && <CustomerSalesHistory customerId={c.id} />}
          {tab === 'orders' && <CustomerOrderHistory customerId={c.id} />}
          {tab === 'debt' && debt && (
            <>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 8 }}>
                <span>
                  Nợ cần thu: <b>{formatMoney(debt.debt)}</b>
                </span>
                {debt.unallocatedCredit !== '0' && (
                  <span className="k-muted">
                    Khoản có chưa phân bổ: {formatMoney(debt.unallocatedCredit)}
                  </span>
                )}
                {mine && (
                  <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                    {s.can('partners.customer.debt.adjust') && (
                      <>
                        <Button onClick={() => setDlg('adjust')}>Điều chỉnh</Button>
                        <Button onClick={() => setDlg('discount')}>Chiết khấu TT</Button>
                      </>
                    )}
                    {s.can('partners.customer.debt.pay') && s.can('cashbook.receipt.create') && (
                      <Button variant="primary" onClick={() => setDlg('pay')}>
                        Thu nợ
                      </Button>
                    )}
                  </span>
                )}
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
                          <DocLink docType={d.docType} code={d.code} />{' '}
                          <span className="k-muted">{DOC_LABEL[d.docType] ?? d.docType}</span>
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
            <>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                <DebtExportButton kind="customers" id={c.id} code={c.code} />
              </div>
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
                        <DocLink docType={h.docType} code={h.docCode} />{' '}
                        <span className="k-muted">{DOC_LABEL[h.docType] ?? h.docType}</span>{' '}
                        {h.isReversal && <Badge tone="danger">Hủy</Badge>}
                      </td>
                      <td className="k-num">{formatMoney(h.amountChange)}</td>
                      <td className="k-num">{formatMoney(h.balanceAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {tab === 'points' && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Chứng từ</th>
                  <th>Nội dung</th>
                  <th className="k-num">Điểm</th>
                  <th className="k-num">Điểm sau</th>
                </tr>
              </thead>
              <tbody>
                {pts.map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.txnTime)}</td>
                    <td>
                      {h.docCode} {h.isReversal && <Badge tone="danger">Hủy</Badge>}
                    </td>
                    <td>{h.reason}</td>
                    <td className="k-num">{h.pointsChange}</td>
                    <td className="k-num">{h.balanceAfter}</td>
                  </tr>
                ))}
                {!pts.length && (
                  <tr>
                    <td colSpan={5} className="k-muted">
                      Chưa có giao dịch điểm
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          <CustomerForm
            open={edit}
            customer={c}
            groups={groups}
            onClose={() => setEdit(false)}
            onSaved={(n) => {
              setEdit(false)
              setC(n)
              onChanged()
            }}
          />
          <DebtPaymentDialog
            partner={dlg === 'pay' ? ref : null}
            openDocs={debt?.openDocuments ?? []}
            onClose={() => setDlg(null)}
            onDone={refresh}
          />
          <DebtAdjustDialog
            partner={dlg === 'discount' || dlg === 'adjust' ? ref : null}
            kind={dlg === 'adjust' ? 'adjust' : 'discount'}
            onClose={() => setDlg(null)}
            onDone={refresh}
          />
          <ConfirmDialog
            open={confirmDel}
            danger
            title="Xóa khách hàng"
            message='Chỉ xóa được khách chưa có giao dịch và không còn nợ. Khách đã mua hàng: dùng "Ngừng hoạt động".'
            onClose={() => setConfirmDel(false)}
            onConfirm={async () => {
              setConfirmDel(false)
              try {
                await api.del(`/api/v1/partners/customers/${c.id}`)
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

/** Số ngày từ khoản nợ cũ nhất còn mở tới hôm nay (KV-035). Trống khi không nợ. */
function debtDays(oldest: string | null): string {
  if (!oldest) return ''
  const days = Math.floor((Date.now() - new Date(oldest).getTime()) / 86_400_000)
  return String(Math.max(0, days))
}

export function CustomersPage() {
  const s = useSession()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('ACTIVE')
  // Lọc nhiều điều kiện (như KiotViet): nhóm khách, người tạo, người phụ trách chọn nhiều.
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [owners, setOwners] = useState<string[]>([])
  const users = useBranchUsers()
  const [branch, setBranch] = useState('')
  const [withDebt, setWithDebt] = useState(false)
  // Vòng 6 (KV-035): sắp xếp + bộ lọc thêm.
  const [sort, setSort] = useState('created')
  const [more, setMore] = useState(false)
  const [x, setX] = useState({
    createdFrom: '',
    createdTo: '',
    birthMonth: '',
    gender: '',
    type: '',
    debtFrom: '',
    debtTo: '',
    netFrom: '',
    netTo: '',
    lastFrom: '',
    lastTo: '',
    debtDaysFrom: '',
    debtDaysTo: '',
  })
  const setF = (k: keyof typeof x, v: string) => setX((o) => ({ ...o, [k]: v }))
  const [groups, setGroups] = useState<CustomerGroupDto[]>([])
  const [creating, setCreating] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void api
      .get<{ items: CustomerGroupDto[] }>('/api/v1/partners/customer-groups')
      .then((r) => setGroups(r.items))
      .catch(() => setGroups([]))
  }, [s.branchId])
  const extra = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== ''))
  const filter = {
    q,
    status,
    groupId: groupIds.join(','),
    createdBy: createdBy.join(','),
    ownerUserId: owners.join(','),
    branchId: branch,
    withDebt: withDebt ? 'true' : '',
    sort,
    ...extra,
  }
  const page = usePage<CustomerDto>(
    (cursor) => api.get<Page<CustomerDto>>('/api/v1/partners/customers', { ...filter, cursor }),
    [
      q,
      status,
      groupIds.join(','),
      createdBy.join(','),
      owners.join(','),
      branch,
      withDebt,
      sort,
      JSON.stringify(x),
      s.branchId,
    ],
  )
  const showDebt = s.can('partners.customer.debt.view')
  const sums = page.sums
  const otherBranches = s.can('partners.other_branch.view') && (s.me?.branches.length ?? 0) > 1
  return (
    <div className="k-page">
      <PageHeader
        title="Khách hàng"
        actions={
          <>
            {s.can('partners.customer.import') && (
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
                        '/api/v1/partners/customers/import',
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
            {s.can('partners.customer.export') && (
              <Button
                onClick={() => void saveBlob('/api/v1/partners/customers/export', 'khach-hang.xlsx', filter)}
              >
                Xuất Excel
              </Button>
            )}
            {s.can('partners.customer.create') && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                + Khách hàng
              </Button>
            )}
          </>
        }
      />
      <ErrorBanner error={page.error} />
      <DataTable
        id="customers"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="khach-hang"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
              placeholder="Tìm mã, tên, điện thoại"
              aria-label="Tìm khách hàng"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Nhóm"
              options={groups.map((g) => ({ value: g.id, label: g.name }))}
              value={groupIds}
              onChange={setGroupIds}
            />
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
            {otherBranches && (
              <select
                className="k-select"
                aria-label="Chi nhánh"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
              >
                <option value="">Chi nhánh đang làm</option>
                <option value="ALL">Tất cả chi nhánh</option>
                {s.me!.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            <Checkbox label="Đang nợ" checked={withDebt} onChange={setWithDebt} />
            <select
              className="k-select"
              aria-label="Sắp xếp"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="created">Mới tạo lên đầu</option>
              <option value="code">Theo mã</option>
              <option value="name">Theo tên</option>
            </select>
            <Button size="sm" onClick={() => setMore((m) => !m)}>
              {more ? 'Ẩn bộ lọc' : 'Thêm bộ lọc'}
            </Button>
            {more && (
              <div className="k-filter-more" data-testid="customer-more-filters">
                <label className="k-muted">
                  Tạo từ
                  <DateInput
                    aria-label="Tạo từ ngày"
                    value={x.createdFrom}
                    onChange={(v) => setF('createdFrom', v)}
                  />
                  đến
                  <DateInput
                    aria-label="Tạo đến ngày"
                    value={x.createdTo}
                    onChange={(v) => setF('createdTo', v)}
                  />
                </label>
                <select
                  className="k-select"
                  aria-label="Tháng sinh"
                  value={x.birthMonth}
                  onChange={(e) => setF('birthMonth', e.target.value)}
                >
                  <option value="">Sinh nhật: mọi tháng</option>
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={String(i + 1)}>
                      Tháng {i + 1}
                    </option>
                  ))}
                </select>
                <select
                  className="k-select"
                  aria-label="Giới tính"
                  value={x.gender}
                  onChange={(e) => setF('gender', e.target.value)}
                >
                  <option value="">Giới tính: tất cả</option>
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                </select>
                <select
                  className="k-select"
                  aria-label="Loại khách"
                  value={x.type}
                  onChange={(e) => setF('type', e.target.value)}
                >
                  <option value="">Loại khách: tất cả</option>
                  <option value="PERSON">Cá nhân</option>
                  <option value="ORGANIZATION">Công ty</option>
                </select>
                {showDebt && (
                  <label className="k-muted">
                    Nợ từ
                    <MoneyInput aria-label="Nợ từ" value={x.debtFrom} onChange={(v) => setF('debtFrom', v)} />
                    tới
                    <MoneyInput aria-label="Nợ tới" value={x.debtTo} onChange={(v) => setF('debtTo', v)} />
                  </label>
                )}
                <label className="k-muted">
                  Tổng bán từ
                  <MoneyInput
                    aria-label="Tổng bán từ"
                    value={x.netFrom}
                    onChange={(v) => setF('netFrom', v)}
                  />
                  tới
                  <MoneyInput aria-label="Tổng bán tới" value={x.netTo} onChange={(v) => setF('netTo', v)} />
                </label>
                <label className="k-muted">
                  Giao dịch cuối từ
                  <DateInput
                    aria-label="Giao dịch cuối từ ngày"
                    value={x.lastFrom}
                    onChange={(v) => setF('lastFrom', v)}
                  />
                  đến
                  <DateInput
                    aria-label="Giao dịch cuối đến ngày"
                    value={x.lastTo}
                    onChange={(v) => setF('lastTo', v)}
                  />
                </label>
                {showDebt && (
                  <label className="k-muted">
                    Số ngày nợ từ
                    <input
                      className="k-input"
                      style={{ width: 70 }}
                      inputMode="numeric"
                      aria-label="Số ngày nợ từ"
                      value={x.debtDaysFrom}
                      onChange={(e) => setF('debtDaysFrom', e.target.value.replace(/\D/g, '').slice(0, 5))}
                    />
                    tới
                    <input
                      className="k-input"
                      style={{ width: 70 }}
                      inputMode="numeric"
                      aria-label="Số ngày nợ tới"
                      value={x.debtDaysTo}
                      onChange={(e) => setF('debtDaysTo', e.target.value.replace(/\D/g, '').slice(0, 5))}
                    />
                  </label>
                )}
                <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
                <UserMultiSelect label="Người phụ trách" users={users} value={owners} onChange={setOwners} />
              </div>
            )}
          </>
        }
        total={page.total}
        sums={
          sums && {
            ...(showDebt ? { debt: formatMoney(sums.debt ?? '0') } : {}),
            totalInvoiced: formatMoney(sums.totalInvoiced ?? '0'),
            totalNet: formatMoney(sums.totalNet ?? '0'),
          }
        }
        columns={[
          { key: 'code', title: 'Mã KH', width: 110 },
          { key: 'name', title: 'Tên khách hàng' },
          { key: 'phone', title: 'Điện thoại', width: 120 },
          ...(branch ? [{ key: 'branchName', title: 'Chi nhánh', width: 140 }] : []),
          {
            key: 'groupNames',
            title: 'Nhóm',
            width: 140,
            render: (x: CustomerDto) => x.groupNames.join(', '),
            exportValue: (x: CustomerDto) => x.groupNames.join(', '),
          },
          ...(s.can('partners.customer.debt.view')
            ? [
                {
                  key: 'debt',
                  title: 'Nợ hiện tại',
                  align: 'right' as const,
                  width: 130,
                  render: (x: CustomerDto) => formatMoney(x.debt),
                },
              ]
            : []),
          ...(showDebt
            ? [
                {
                  key: 'debtDays',
                  title: 'Số ngày nợ',
                  align: 'right' as const,
                  width: 100,
                  render: (c: CustomerDto) => debtDays(c.oldestOpenDebtAt),
                  exportValue: (c: CustomerDto) => debtDays(c.oldestOpenDebtAt),
                },
              ]
            : []),
          {
            key: 'totalInvoiced',
            title: 'Tổng bán',
            align: 'right',
            width: 130,
            render: (c: CustomerDto) => formatMoney(c.totalInvoiced),
          },
          {
            key: 'totalNet',
            title: 'Tổng bán trừ trả',
            align: 'right',
            width: 140,
            render: (x: CustomerDto) => formatMoney(x.totalNet),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 130,
            render: (x: CustomerDto) => <StatusBadge status={x.status} />,
          },
        ]}
      />
      <CustomerForm
        open={creating}
        customer={null}
        groups={groups}
        onClose={() => setCreating(false)}
        onSaved={(n) => {
          setCreating(false)
          toast.success(`Đã thêm ${n.code}`)
          void page.reload()
        }}
      />
      <CustomerDetail
        id={open}
        groups={groups}
        onClose={() => setOpen(null)}
        onChanged={() => void page.reload()}
      />
    </div>
  )
}
