/**
 * Hóa đơn điện tử (CR-037 — học theo KiotViet): danh sách hóa đơn bán theo trạng thái HĐĐT, chọn nhiều hóa đơn để phát hành,
 * xem chi tiết (ký hiệu, số, mã tra cứu, lỗi), phát hành lại hóa đơn lỗi, bỏ HĐĐT thử nghiệm.
 * Hóa đơn đã phát hành không hủy / sửa được (QĐ-11).
 */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { businessDate } from '@kiot/domain-core'
import {
  Badge,
  Button,
  type Column,
  ConfirmDialog,
  DataTable,
  type DateRange,
  DateRangePicker,
  ErrorBanner,
  Modal,
  PageHeader,
  Tabs,
  TextField,
  formatDateTime,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import {
  type Buyer,
  E_STATUS,
  type EInvoiceAccount,
  type EInvoiceDoc,
  type EInvoiceRow,
  type IssueOutcome,
} from './types'
import { sumOf } from '../reports/report-ui'
import './accounting.css'

type Tab = 'ALL' | 'NOT_ISSUED' | 'ISSUED' | 'ERROR' | 'PROCESSING'
const TABS: { key: Tab; label: string }[] = [
  { key: 'NOT_ISSUED', label: 'Chưa phát hành' },
  { key: 'ISSUED', label: 'Đã phát hành' },
  { key: 'ERROR', label: 'Lỗi' },
  { key: 'PROCESSING', label: 'Đang phát hành' },
  { key: 'ALL', label: 'Tất cả' },
]
const EMPTY_BUYER: Buyer = { name: '', organization: '', taxCode: '', address: '', email: '', phone: '' }

export function EStatusBadge({ status }: { status: string }) {
  const s = E_STATUS[status] ?? { label: 'Khác' }
  return <Badge tone={s.tone}>{s.label}</Badge>
}

export function EInvoicesPage() {
  const { can } = useSession()
  const toast = useToast()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [tab, setTab] = useState<Tab>('NOT_ISSUED')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<EInvoiceRow[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [accounts, setAccounts] = useState<EInvoiceAccount[] | null>(null)
  const [issueFor, setIssueFor] = useState<EInvoiceRow[] | null>(null)
  const [detail, setDetail] = useState<string | null>(null)

  const load = useCallback(
    async (more?: string) => {
      setLoading(true)
      setErr(null)
      try {
        const r = await api.get<{ items: EInvoiceRow[]; nextCursor: string | null }>(
          '/api/v1/accounting/einvoice/invoices',
          {
            from: range.from,
            to: range.to,
            ...(tab === 'ALL' ? {} : { status: tab }),
            ...(q.trim() ? { q: q.trim() } : {}),
            ...(more ? { cursor: more } : {}),
          },
        )
        setRows((old) => (more ? [...old, ...r.items] : r.items))
        setCursor(r.nextCursor)
        if (!more) setSelected([])
      } catch (e) {
        setErr(e)
      } finally {
        setLoading(false)
      }
    },
    [range.from, range.to, tab, q],
  )
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    void api
      .get<{ items: EInvoiceAccount[] }>('/api/v1/accounting/einvoice/accounts')
      .then((r) => setAccounts(r.items))
      .catch(() => setAccounts([]))
  }, [])

  const active = accounts?.filter((a) => a.status === 'ACTIVE') ?? []
  const canIssue = can('accounting.einvoice.issue')
  const issuable = (r: EInvoiceRow) => ['NONE', 'DRAFT', 'ERROR'].includes(r.eInvoiceStatus)
  const pick = rows.filter((r) => selected.includes(r.invoiceId) && issuable(r))

  const done = (items: IssueOutcome[]) => {
    const ok = items.filter((x) => x.status === 'ISSUED').length
    const bad = items.filter((x) => x.status !== 'ISSUED')
    if (ok) toast.success(`Đã phát hành ${ok} hóa đơn điện tử`)
    for (const b of bad.slice(0, 3)) toast.error(b.message ?? 'Không phát hành được')
    setIssueFor(null)
    void load()
  }

  const cols: Column<EInvoiceRow>[] = [
    { key: 'code', title: 'Mã hóa đơn', width: 130, render: (r) => <b>{r.code}</b> },
    {
      key: 'txnTime',
      title: 'Thời gian',
      width: 150,
      render: (r) => formatDateTime(r.txnTime),
      exportValue: (r) => formatDateTime(r.txnTime),
    },
    { key: 'customerName', title: 'Khách hàng', render: (r) => r.customerName ?? 'Khách lẻ' },
    { key: 'customerTaxCode', title: 'MST người mua', width: 130, render: (r) => r.customerTaxCode ?? '' },
    { key: 'total', title: 'Tổng tiền', align: 'right', width: 130, render: (r) => formatMoney(r.total) },
    {
      key: 'vatTotal',
      title: 'Tiền thuế',
      align: 'right',
      width: 110,
      hidden: true,
      render: (r) => formatMoney(r.vatTotal),
    },
    {
      key: 'eInvoiceStatus',
      title: 'Trạng thái HĐĐT',
      width: 160,
      render: (r) => <EStatusBadge status={r.eInvoiceStatus} />,
      exportValue: (r) => E_STATUS[r.eInvoiceStatus]?.label ?? r.eInvoiceStatus,
    },
    {
      key: 'invoiceNo',
      title: 'Ký hiệu – Số HĐĐT',
      width: 170,
      render: (r) => (r.invoiceNo ? `${r.series ?? ''} – ${r.invoiceNo}` : ''),
    },
    {
      key: 'errorMessage',
      title: 'Ghi chú',
      render: (r) => (r.errorMessage ? <span className="k-error-text">{r.errorMessage}</span> : ''),
    },
  ]

  return (
    <div className="k-page">
      <PageHeader
        title="Hóa đơn điện tử"
        actions={
          canIssue ? (
            <Button
              variant="primary"
              disabled={!pick.length || !active.length}
              title={!active.length ? 'Chưa có kết nối HĐĐT đang dùng' : undefined}
              onClick={() => setIssueFor(pick)}
            >
              Phát hành HĐĐT{pick.length ? ` (${pick.length})` : ''}
            </Button>
          ) : undefined
        }
      />
      {accounts && !active.length && (
        <div className="k-alert k-alert--info" role="note">
          Chưa có kết nối hóa đơn điện tử đang dùng.{' '}
          {can('accounting.einvoice.config') ? (
            <Link to="/accounting/einvoice-accounts">Thêm kết nối</Link>
          ) : (
            'Nhờ quản trị thêm kết nối ở Thuế & Kế toán › Kết nối HĐĐT.'
          )}
        </div>
      )}
      {active.some((a) => a.provider === 'SANDBOX') && (
        <div className="k-alert k-alert--info" role="note">
          Đang dùng kết nối <b>thử nghiệm</b>: số hóa đơn là số giả, không gửi cơ quan thuế.
        </div>
      )}
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
        <input
          className="k-input"
          placeholder="Mã hóa đơn, tên / SĐT khách"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ maxWidth: 260 }}
        />
      </div>
      <ErrorBanner error={err} />
      <DataTable
        id="einvoices"
        rows={rows}
        rowKey={(r) => r.invoiceId}
        columns={cols}
        loading={loading}
        hasMore={!!cursor}
        onLoadMore={() => cursor && void load(cursor)}
        selectable={canIssue}
        selected={selected}
        onSelect={setSelected}
        onRowClick={(r) => r.documentId && setDetail(r.documentId)}
        exportName="hoa-don-dien-tu"
        empty="Không có hóa đơn trong kỳ"
      />
      <p className="k-muted">
        Hóa đơn đã phát hành HĐĐT không hủy / sửa được. Bấm vào dòng đã phát hành / lỗi để xem chi tiết.
      </p>
      {issueFor && (
        <IssueDialog rows={issueFor} accounts={active} onClose={() => setIssueFor(null)} onDone={done} />
      )}
      {detail && (
        <DetailDialog
          id={detail}
          canIssue={canIssue}
          onClose={() => setDetail(null)}
          onChanged={() => {
            setDetail(null)
            void load()
          }}
        />
      )}
    </div>
  )
}

function BuyerFields({ value, onChange }: { value: Buyer; onChange: (b: Buyer) => void }) {
  const f = (k: keyof Buyer, label: string, extra: Record<string, unknown> = {}) => (
    <TextField
      label={label}
      value={value[k] ?? ''}
      onChange={(v) => onChange({ ...value, [k]: v })}
      {...extra}
    />
  )
  return (
    <div className="k-grid-2">
      {f('name', 'Tên người mua')}
      {f('organization', 'Tên đơn vị')}
      {f('taxCode', 'Mã số thuế', { inputMode: 'numeric', placeholder: '10 hoặc 12 số' })}
      {f('phone', 'Điện thoại')}
      {f('address', 'Địa chỉ')}
      {f('email', 'Email nhận hóa đơn', { type: 'email' })}
    </div>
  )
}

function IssueDialog({
  rows,
  accounts,
  onClose,
  onDone,
}: {
  rows: EInvoiceRow[]
  accounts: EInvoiceAccount[]
  onClose: () => void
  onDone: (items: IssueOutcome[]) => void
}) {
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [buyer, setBuyer] = useState<Buyer>(EMPTY_BUYER)
  const [edit, setEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const one = rows.length === 1
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const b = edit
        ? Object.fromEntries(Object.entries(buyer).filter(([, v]) => v !== '' && v !== null))
        : undefined
      const r = await api.post<{ items: IssueOutcome[] }>('/api/v1/accounting/einvoice/issue', {
        invoiceIds: rows.map((x) => x.invoiceId),
        ...(accountId ? { accountId } : {}),
        ...(b && Object.keys(b).length ? { buyer: b } : {}),
      })
      onDone(r.items)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      wide={edit}
      title={one ? `Phát hành HĐĐT — ${rows[0]!.code}` : `Phát hành HĐĐT cho ${rows.length} hóa đơn`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={busy || !accountId} onClick={() => void submit()}>
            {busy ? 'Đang phát hành…' : 'Phát hành'}
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      {accounts.length > 1 && (
        <label className="k-field">
          <span>Kết nối / ký hiệu hóa đơn</span>
          <select className="k-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} — {a.series}
              </option>
            ))}
          </select>
        </label>
      )}
      <p>
        Tổng tiền: <b>{formatMoney(sumOf(rows, (r) => r.total))}</b>. Người mua mặc định lấy từ hồ sơ khách
        hàng (thông tin xuất hóa đơn).
      </p>
      {one && (
        <>
          <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={edit} onChange={(e) => setEdit(e.target.checked)} />
            Sửa thông tin người mua cho hóa đơn này
          </label>
          {edit && <BuyerFields value={buyer} onChange={setBuyer} />}
        </>
      )}
      <p className="k-muted">Sau khi phát hành, hóa đơn bán không hủy / sửa được.</p>
    </Modal>
  )
}

function DetailDialog({
  id,
  canIssue,
  onClose,
  onChanged,
}: {
  id: string
  canIssue: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [d, setD] = useState<EInvoiceDoc | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [buyer, setBuyer] = useState<Buyer>(EMPTY_BUYER)
  const [busy, setBusy] = useState(false)
  const [confirmVoid, setConfirmVoid] = useState(false)
  useEffect(() => {
    void api
      .get<EInvoiceDoc>(`/api/v1/accounting/einvoice/documents/${id}`)
      .then((x) => {
        setD(x)
        setBuyer({
          ...EMPTY_BUYER,
          ...Object.fromEntries(Object.entries(x.buyer).map(([k, v]) => [k, v ?? ''])),
        })
      })
      .catch(setErr)
  }, [id])
  const retry = async () => {
    setBusy(true)
    try {
      const b = Object.fromEntries(Object.entries(buyer).filter(([, v]) => v !== ''))
      const r = await api.post<IssueOutcome>(`/api/v1/accounting/einvoice/documents/${id}/retry`, {
        buyer: b,
      })
      if (r.status === 'ISSUED') toast.success('Đã phát hành hóa đơn điện tử')
      else toast.error(r.message ?? 'Chưa phát hành được')
      onChanged()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const row = (k: string, v: string | null | undefined) => (
    <div className="k-row-between">
      <span>{k}</span>
      <b>{v || '—'}</b>
    </div>
  )
  return (
    <Modal
      open
      wide
      title={d ? `Hóa đơn điện tử — ${d.invoiceCode}` : 'Hóa đơn điện tử'}
      onClose={onClose}
      footer={
        <>
          {d?.provider === 'SANDBOX' && canIssue && d.status !== 'PENDING' && (
            <Button variant="danger" onClick={() => setConfirmVoid(true)}>
              Bỏ HĐĐT thử nghiệm
            </Button>
          )}
          {d?.status === 'ERROR' && canIssue && (
            <Button variant="primary" disabled={busy} onClick={() => void retry()}>
              Phát hành lại
            </Button>
          )}
          <Button onClick={onClose}>Đóng</Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      {d && (
        <div className="k-grid-2">
          <div>
            {row('Trạng thái', E_STATUS[d.status === 'PENDING' ? 'PROCESSING' : d.status]?.label)}
            {row('Kết nối', d.accountName)}
            {row('Mẫu số – Ký hiệu', [d.templateCode, d.series].filter(Boolean).join(' – '))}
            {row('Số hóa đơn', d.invoiceNo)}
            {row('Mã tra cứu', d.lookupCode)}
            {row('Ngày phát hành', d.issuedAt ? formatDateTime(d.issuedAt) : null)}
            {row('Tổng tiền', formatMoney(d.total))}
            {row('Tiền thuế GTGT', formatMoney(d.vatTotal))}
            {d.errorMessage && (
              <p className="k-error-text">
                {d.errorMessage} (đã thử {d.attempts} lần)
              </p>
            )}
          </div>
          <div>
            {d.status === 'ERROR' && canIssue ? (
              <>
                <p className="k-muted">Sửa thông tin người mua rồi bấm "Phát hành lại".</p>
                <BuyerFields value={buyer} onChange={setBuyer} />
              </>
            ) : (
              <>
                {row('Người mua', d.buyer.name)}
                {row('Đơn vị', d.buyer.organization)}
                {row('Mã số thuế', d.buyer.taxCode)}
                {row('Địa chỉ', d.buyer.address)}
                {row('Email', d.buyer.email)}
              </>
            )}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmVoid}
        danger
        title="Bỏ hóa đơn điện tử thử nghiệm?"
        message="Hóa đơn bán trở về 'Chưa phát hành' và hủy / sửa được lại."
        onClose={() => setConfirmVoid(false)}
        onConfirm={async () => {
          try {
            await api.post(`/api/v1/accounting/einvoice/documents/${id}/void-sandbox`)
            toast.success('Đã bỏ HĐĐT thử nghiệm')
            onChanged()
          } catch (e) {
            setErr(e)
          } finally {
            setConfirmVoid(false)
          }
        }}
      />
    </Modal>
  )
}
