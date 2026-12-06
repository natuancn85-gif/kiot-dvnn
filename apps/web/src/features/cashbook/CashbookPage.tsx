/** Sổ quỹ (S08): tồn đầu / thu / chi / tồn cuối, danh sách phiếu, lập phiếu thu / chi, chuyển quỹ, hủy / sửa phiếu. */
import { useEffect, useMemo, useState } from 'react'
import type {
  CashDocDetailDto,
  CashSummaryDto,
  CashVoucherDto,
  FundDto,
  Page,
  PostResultDto,
  VoucherTypeDto,
} from '@kiot/api-client'
import {
  MultiSelect,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  PageHeader,
  SearchSuggest,
  SelectField,
  StatusBadge,
  TextField,
  formatDateTime,
  cashDocPrintData,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { businessDate } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { BranchPicker, useBranchScope } from '../../lib/BranchPicker'
import { PrintButton, usePrint } from '../../lib/print'
import { InfoGrid, useBranchName } from '../../lib/InfoGrid'
import { useBranchUsers } from '../../lib/use-branch-users'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { DOC_NAMES } from '../reports/types'
import { BranchTransferSendDialog, BranchTransfersDialog } from './BranchTransfers'
import { FundsDialog } from './FundsDialog'
import { DOC_CANCEL } from '../../lib/doc-cancel'

const PARTNER_TYPES = [
  { value: 'OTHER', label: 'Khác' },
  { value: 'SUPPLIER', label: 'Nhà cung cấp' },
  { value: 'CUSTOMER', label: 'Khách hàng' },
  { value: 'USER', label: 'Nhân viên' },
  { value: 'DELIVERY', label: 'Đối tác giao hàng' },
]

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  QR: 'Quét mã QR',
}
/** CR-050: phiếu thu / chi gắn khách, NCC sửa / hủy được bằng quyền Thanh toán của khách / NCC (như KiotViet). */
const canPay = (
  s: { can(p: string): boolean },
  partnerType: string | null | undefined,
  act: 'pay_update' | 'pay_cancel',
) =>
  partnerType === 'CUSTOMER' || partnerType === 'SUPPLIER'
    ? s.can(`partners.${partnerType === 'CUSTOMER' ? 'customer' : 'supplier'}.debt.${act}`)
    : false

const fundLabel = (f: FundDto) =>
  f.type === 'CASH' ? f.name : [f.name, f.bankName, f.accountNumber].filter(Boolean).join(' — ')

interface CashForm {
  docType: 'PT' | 'PC'
  fundId: string
  voucherTypeId: string
  amount: string
  partnerType: string
  partnerId: string
  payerPayeeName: string
  businessResult: boolean
  note: string
}

/** Lập / sửa phiếu thu chi tay. Thanh toán công nợ làm ở màn hình NCC / khách hàng (có phân bổ). */
function CashDocForm({
  open,
  docType,
  edit,
  funds,
  types,
  onClose,
  onSaved,
}: {
  open: boolean
  docType: 'PT' | 'PC'
  edit: CashDocDetailDto | null
  funds: FundDto[]
  types: VoucherTypeDto[]
  onClose: () => void
  onSaved: (r: PostResultDto) => void
}) {
  const [f, setF] = useState<CashForm | null>(null)
  const s = useSession()
  const { print } = usePrint()
  // KV-053: tạo nhanh loại thu / chi ngay trong phiếu (như KiotViet), không phải ra màn quỹ.
  const [moreTypes, setMoreTypes] = useState<VoucherTypeDto[]>([])
  const [newType, setNewType] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open])
  const dir = docType === 'PT' ? 'IN' : 'OUT'
  const myTypes = [...types, ...moreTypes].filter(
    (t) =>
      t.direction === dir &&
      t.status === 'ACTIVE' &&
      (!t.systemCode || !AUTO_ONLY_TYPES.has(t.systemCode) || t.id === edit?.voucherTypeId),
  )
  useEffect(() => {
    if (!open) return
    setErr(null)
    const t0 = myTypes.find((t) => !t.systemCode) ?? myTypes[0]
    setF(
      edit
        ? {
            docType: edit.docType,
            fundId: edit.fundId,
            voucherTypeId: edit.voucherTypeId,
            amount: edit.amount,
            partnerType: edit.partnerType ?? 'OTHER',
            partnerId: edit.partnerId ?? '',
            payerPayeeName: edit.payerPayeeName ?? '',
            businessResult: edit.businessResult,
            note: edit.note ?? '',
          }
        : {
            docType,
            fundId: funds.find((x) => x.type === 'CASH')?.id ?? funds[0]?.id ?? '',
            voucherTypeId: t0?.id ?? '',
            amount: '',
            partnerType: 'OTHER',
            partnerId: '',
            payerPayeeName: '',
            businessResult: t0?.defaultBusinessResult ?? false,
            note: '',
          },
    )
  }, [open])
  if (!open || !f) return null
  const set = <K extends keyof CashForm>(k: K, v: CashForm[K]) => setF((x) => (x ? { ...x, [k]: v } : x))
  const addType = async () => {
    setErr(null)
    try {
      const t = await api.post<VoucherTypeDto>('/api/v1/cashbook/voucher-types', {
        name: newType.trim(),
        direction: dir,
      })
      setMoreTypes((x) => [...x, t])
      setNewType('')
      set('voucherTypeId', t.id)
      set('businessResult', t.defaultBusinessResult)
    } catch (e) {
      setErr(e)
    }
  }
  const save = async (andPrint = false) => {
    setBusy(true)
    setErr(null)
    const body = {
      docType: f.docType,
      fundId: f.fundId,
      voucherTypeId: f.voucherTypeId,
      amount: f.amount,
      partnerType: f.partnerType,
      partnerId: f.partnerType === 'SUPPLIER' || f.partnerType === 'CUSTOMER' ? f.partnerId || null : null,
      payerPayeeName: f.payerPayeeName.trim() || null,
      businessResult: f.businessResult,
      note: f.note.trim() || null,
      allocationMode: 'NONE',
    }
    try {
      const r = edit
        ? await api.command<PostResultDto>(`/api/v1/cashbook/cash-docs/${edit.id}/replace`, body, key)
        : await api.command<PostResultDto>('/api/v1/cashbook/cash-docs', body, key)
      // KV-053: "Lưu & In" — in ngay bằng mẫu phiếu thu / chi của chi nhánh.
      if (andPrint)
        void print(f.docType, (shop) =>
          cashDocPrintData(shop, {
            code: r.code,
            txnTime: r.txnTime,
            note: body.note,
            fundName: funds.find((x) => x.id === f.fundId)?.name ?? '',
            voucherTypeName: myTypes.find((t) => t.id === f.voucherTypeId)?.name ?? '',
            method: 'CASH',
            amount: f.amount,
            payerPayeeName: body.payerPayeeName,
            createdByName: s.me?.user.displayName ?? null,
          }),
        )
      onSaved(r)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const title = edit
    ? `Sửa phiếu ${docType === 'PT' ? 'thu' : 'chi'} ${edit.code}`
    : docType === 'PT'
      ? 'Lập phiếu thu'
      : 'Lập phiếu chi'
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            disabled={busy || !f.amount || !f.fundId || !f.voucherTypeId}
            onClick={() => void save(true)}
          >
            Lưu &amp; In
          </Button>
          <Button
            variant="primary"
            disabled={busy || !f.amount || !f.fundId || !f.voucherTypeId}
            onClick={() => void save()}
          >
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div className="k-form-grid">
        <SelectField
          label="Quỹ"
          value={f.fundId}
          onChange={(v) => set('fundId', v)}
          options={funds.map((x) => ({ value: x.id, label: x.name }))}
        />
        <SelectField
          label={docType === 'PT' ? 'Loại thu' : 'Loại chi'}
          value={f.voucherTypeId}
          onChange={(v) => {
            set('voucherTypeId', v)
            set('businessResult', myTypes.find((t) => t.id === v)?.defaultBusinessResult ?? false)
          }}
          options={myTypes.map((t) => ({ value: t.id, label: t.name }))}
        />
        {s.can('cashbook.fund.create') && (
          <div className="k-form-grid__full k-inline-add">
            <TextField
              label={docType === 'PT' ? 'Thêm loại thu mới' : 'Thêm loại chi mới'}
              value={newType}
              onChange={setNewType}
            />
            <Button size="sm" disabled={!newType.trim()} onClick={() => void addType()}>
              Thêm loại
            </Button>
          </div>
        )}
        <Field label="Số tiền">
          <MoneyInput aria-label="Số tiền" value={f.amount} onChange={(v) => set('amount', v)} />
        </Field>
        <SelectField
          label={docType === 'PT' ? 'Đối tượng nộp' : 'Đối tượng nhận'}
          value={f.partnerType}
          onChange={(v) => setF((x) => (x ? { ...x, partnerType: v, partnerId: '' } : x))}
          options={PARTNER_TYPES}
        />
        {(f.partnerType === 'SUPPLIER' || f.partnerType === 'CUSTOMER') && (
          <Field label={f.partnerType === 'SUPPLIER' ? 'Nhà cung cấp' : 'Khách hàng'}>
            {f.partnerId ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <b>{f.payerPayeeName || 'Đã chọn'}</b>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setF((x) => (x ? { ...x, partnerId: '' } : x))}
                >
                  Đổi
                </Button>
              </div>
            ) : (
              <SearchSuggest<{ id: string; code: string; name: string; phone?: string | null }>
                key={f.partnerType}
                ariaLabel={f.partnerType === 'SUPPLIER' ? 'Tìm nhà cung cấp' : 'Tìm khách hàng'}
                placeholder="Gõ mã, tên hoặc SĐT"
                load={async (q) =>
                  (
                    await api.get<Page<{ id: string; code: string; name: string; phone?: string | null }>>(
                      f.partnerType === 'SUPPLIER'
                        ? '/api/v1/partners/suppliers'
                        : '/api/v1/partners/customers',
                      { q, limit: '20' },
                    )
                  ).items
                }
                itemKey={(x) => x.id}
                renderItem={(x) => (
                  <>
                    {x.code} — {x.name} {x.phone && <span className="k-muted">{x.phone}</span>}
                  </>
                )}
                onPick={(x) =>
                  setF((cur) => (cur ? { ...cur, partnerId: x.id, payerPayeeName: x.name } : cur))
                }
              />
            )}
          </Field>
        )}
        <TextField
          label={docType === 'PT' ? 'Tên người nộp' : 'Tên người nhận'}
          value={f.payerPayeeName}
          onChange={(v) => set('payerPayeeName', v)}
        />
        <div className="k-form-grid__full">
          <Checkbox
            label="Hạch toán vào kết quả kinh doanh"
            checked={f.businessResult}
            onChange={(v) => set('businessResult', v)}
          />
        </div>
        <div className="k-form-grid__full">
          <TextField label="Ghi chú" value={f.note} onChange={(v) => set('note', v)} />
        </div>
        {(f.partnerType === 'SUPPLIER' || f.partnerType === 'CUSTOMER') && (
          <p className="k-muted">
            Phiếu này không trừ công nợ. Muốn trả / thu nợ, mở đối tác và bấm "Thanh toán".
          </p>
        )}
      </div>
    </Modal>
  )
}

/**
 * Loại thu / chi hệ thống chỉ do chứng từ tự sinh (CR-045, thử 200 lần G5): không cho chọn ở phiếu lập tay —
 * vd. "Thu nợ khách" lập tay không trừ công nợ → dễ thu 2 lần. Thu / trả nợ đi qua "Thanh toán" ở chi tiết đối tác.
 */
const AUTO_ONLY_TYPES = new Set([
  'FUND_TRANSFER',
  'FUND_TRANSFER_IN',
  'FUND_BRANCH_OUT',
  'FUND_BRANCH_IN',
  'DEBT_COLLECTION',
  'SUPPLIER_PAYMENT',
  'SALE',
  'REFUND',
  'ORDER_DEPOSIT',
  'SUPPLIER_REFUND',
  'SALARY',
])

function TransferDialog({
  open,
  funds,
  onClose,
  onSaved,
}: {
  open: boolean
  funds: FundDto[]
  onClose: () => void
  onSaved: (r: PostResultDto) => void
}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open])
  useEffect(() => {
    if (!open) return
    setErr(null)
    setAmount('')
    setFrom(funds.find((f) => f.type === 'CASH')?.id ?? '')
    setTo(funds.find((f) => f.type !== 'CASH')?.id ?? '')
  }, [open])
  if (!open) return null
  return (
    <Modal
      open
      title="Chuyển quỹ"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !amount || !from || !to || from === to}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                onSaved(
                  await api.command<PostResultDto>(
                    '/api/v1/cashbook/cash-docs/fund-transfer',
                    { fromFundId: from, toFundId: to, amount },
                    key,
                  ),
                )
              } catch (e) {
                setErr(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            Chuyển
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <SelectField
        label="Từ quỹ"
        value={from}
        onChange={setFrom}
        options={funds.map((f) => ({ value: f.id, label: f.name }))}
      />
      <SelectField
        label="Sang quỹ"
        value={to}
        onChange={setTo}
        options={funds.map((f) => ({ value: f.id, label: f.name }))}
      />
      <Field label="Số tiền">
        <MoneyInput aria-label="Số tiền chuyển" value={amount} onChange={setAmount} />
      </Field>
      <p className="k-muted">Tạo 1 phiếu chi ở quỹ đi và 1 phiếu thu ở quỹ đến; hủy phiếu thì hủy cả hai.</p>
    </Modal>
  )
}

function VoucherDetail({
  voucher,
  funds,
  types,
  onClose,
  onChanged,
}: {
  voucher: CashVoucherDto | null
  funds: FundDto[]
  types: VoucherTypeDto[]
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [doc, setDoc] = useState<CashDocDetailDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [edit, setEdit] = useState(false)
  const manual = voucher && (voucher.sourceDoc.type === 'PT' || voucher.sourceDoc.type === 'PC')
  const branchName = useBranchName()
  const users = useBranchUsers()
  const fund = voucher ? funds.find((f) => f.id === voucher.fundId) : undefined
  const cancelKey = useMemo(() => crypto.randomUUID(), [cancel])
  useEffect(() => {
    setErr(null)
    setDoc(null)
    if (voucher && manual)
      void api
        .get<CashDocDetailDto>(`/api/v1/cashbook/cash-docs/${voucher.sourceDoc.id}`)
        .then(setDoc)
        .catch(setErr)
  }, [voucher])
  if (!voucher) return null
  const v = voucher
  return (
    <Modal
      open
      wide
      title={`${v.code} — ${v.direction === 'IN' ? 'Phiếu thu' : 'Phiếu chi'}`}
      onClose={onClose}
    >
      <ErrorBanner error={err} />
      <InfoGrid
        items={[
          { label: 'Thời gian', value: formatDateTime(v.txnTime) },
          {
            label: 'Trạng thái',
            value: (
              <>
                <StatusBadge status={doc?.status ?? v.status} />{' '}
                {v.isReversal && <Badge tone="danger">Phiếu đảo</Badge>}
              </>
            ),
          },
          { label: 'Loại', value: v.voucherTypeName },
          { label: 'Số tiền', value: <b>{formatMoney(v.isReversal ? `-${v.amount}` : v.amount)}</b> },
          { label: 'Quỹ', value: fund ? fundLabel(fund) : doc?.fundName },
          { label: 'Phương thức', value: METHOD_LABEL[v.method] ?? v.method },
          { label: v.direction === 'IN' ? 'Người nộp' : 'Người nhận', value: v.payerPayeeName },
          {
            label: 'Đối tượng',
            value: PARTNER_TYPES.find((p) => p.value === (v.partnerType ?? 'OTHER'))?.label,
          },
          { label: 'Chứng từ gốc', value: v.sourceDoc.code },
          { label: 'Chi nhánh', value: branchName(v.branchId) },
          { label: 'Người tạo', value: users.find((u) => u.id === v.createdBy)?.displayName },
          { label: 'Hạch toán KQKD', value: v.businessResult ? 'Có' : 'Không' },
          { label: 'Ghi chú', value: doc?.note ?? v.note, wide: true },
          !!doc?.cancelReason && {
            label: 'Lý do hủy',
            value: `${doc.cancelReason}${doc.cancelledAt ? ` — ${formatDateTime(doc.cancelledAt)}` : ''}`,
            wide: true,
          },
        ]}
      />
      {doc && doc.allocations.length > 0 && (
        <>
          <h4>Phân bổ công nợ</h4>
          <ul>
            {doc.allocations.map((a) => (
              <li key={a.docId}>
                {DOC_NAMES[a.docType] ?? a.docType}: {formatMoney(a.amount)}
              </li>
            ))}
          </ul>
        </>
      )}
      {doc?.relatedDocType === 'FUND_BRANCH_TRANSFER' && (
        <p className="k-muted">Phiếu của chuyển tiền chi nhánh — xem / hủy ở nút "Phiếu chuyển tiền".</p>
      )}
      {!manual && !v.isReversal && (
        <p className="k-muted">Phiếu tự động từ {v.sourceDoc.code} — hủy chứng từ gốc để hủy phiếu này.</p>
      )}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
        <PrintButton
          docType={v.direction === 'IN' ? 'PT' : 'PC'}
          data={(shop) =>
            cashDocPrintData(shop, {
              ...v,
              amount: v.isReversal ? `-${v.amount}` : v.amount,
              note: doc?.note ?? v.note,
              fundName: funds.find((f) => f.id === v.fundId)?.name ?? '',
              sourceDocCode: manual ? null : v.sourceDoc.code,
            })
          }
        />
        {doc &&
          doc.status !== 'CANCELLED' &&
          (s.can('cashbook.voucher.cancel') || canPay(s, doc.partnerType, 'pay_cancel')) &&
          s.can(DOC_CANCEL) &&
          doc.relatedDocType !== 'FUND_BRANCH_TRANSFER' && (
            <Button variant="danger" onClick={() => setCancel(true)}>
              Hủy phiếu
            </Button>
          )}
        {doc &&
          doc.status !== 'CANCELLED' &&
          (s.can('cashbook.voucher.update') || canPay(s, doc.partnerType, 'pay_update')) &&
          s.can(DOC_CANCEL) &&
          doc.relatedDocType !== 'FUND_TRANSFER' &&
          doc.relatedDocType !== 'FUND_BRANCH_TRANSFER' &&
          doc.allocationMode === 'NONE' && (
            <Button variant="primary" onClick={() => setEdit(true)}>
              Sửa
            </Button>
          )}
      </div>
      <ConfirmDialog
        open={cancel}
        danger
        requireReason
        title={`Hủy ${v.code}`}
        message="Ghi phiếu đảo tại thời điểm hủy; ngày của phiếu gốc giữ nguyên."
        confirmText="Hủy phiếu"
        onClose={() => setCancel(false)}
        onConfirm={async (reason) => {
          setCancel(false)
          try {
            await api.command(`/api/v1/cashbook/cash-docs/${doc!.id}/cancel`, { reason }, cancelKey)
            toast.success('Đã hủy phiếu')
            onChanged()
            onClose()
          } catch (e) {
            setErr(e)
          }
        }}
      />
      <CashDocForm
        open={edit}
        docType={doc?.docType ?? 'PC'}
        edit={doc}
        funds={funds}
        types={types}
        onClose={() => setEdit(false)}
        onSaved={(r) => {
          setEdit(false)
          toast.success(`Đã lưu ${r.code}`)
          onChanged()
          onClose()
        }}
      />
    </Modal>
  )
}

export function CashbookPage() {
  const s = useSession()
  const toast = useToast()
  const today = businessDate(new Date())
  // H10: mở từ lịch sử công nợ (?q=<mã phiếu>) → tìm đúng mã, mọi ngày.
  const fromLink = new URLSearchParams(window.location.search).get('q')
  const [range, setRange] = useState<DateRange>({
    from: fromLink ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  })
  const [fundId, setFundId] = useState('')
  // CR-041 (như KiotViet): Quỹ tiền = Tiền mặt / Ngân hàng / Ví / Tổng quỹ; chọn tài khoản khi là ngân hàng / ví.
  const [fundType, setFundType] = useState(fromLink ? '' : 'CASH')
  const scope = useBranchScope()
  const [scopeFunds, setScopeFunds] = useState<FundDto[]>([])
  const [sendOpen, setSendOpen] = useState(false)
  const [listOpen, setListOpen] = useState(
    () => new URLSearchParams(window.location.search).get('chuyen') === '1',
  )
  const [pendingIn, setPendingIn] = useState(0)
  const [newFund, setNewFund] = useState(false)
  const [direction, setDirection] = useState('')
  const [q, setQ] = useState(() => fromLink ?? '')
  // Vòng 6 (KV-037): lọc loại thu chi, trạng thái, hạch toán KQKD, người tạo, đối tượng nộp / nhận.
  const [vf, setVf] = useState({ status: '', businessResult: '' })
  const setV = (k: keyof typeof vf, v: string) => setVf((o) => ({ ...o, [k]: v }))
  // Lọc nhiều điều kiện: loại thu chi, người tạo, người nộp / nhận chọn nhiều giá trị.
  const [mf, setMf] = useState<Record<'typeId' | 'createdBy' | 'partnerType', string[]>>({
    typeId: [],
    createdBy: [],
    partnerType: [],
  })
  const setM = (k: keyof typeof mf, v: string[]) => setMf((o) => ({ ...o, [k]: v }))
  const [users, setUsers] = useState<{ id: string; displayName: string }[]>([])
  const [funds, setFunds] = useState<FundDto[]>([])
  const [types, setTypes] = useState<VoucherTypeDto[]>([])
  const [summary, setSummary] = useState<CashSummaryDto | null>(null)
  const [form, setForm] = useState<'PT' | 'PC' | null>(null)
  const [transfer, setTransfer] = useState(false)
  const [manage, setManage] = useState(false)
  const [open, setOpen] = useState<CashVoucherDto | null>(null)
  const loadMeta = async () => {
    const fs = (await api.get<{ items: FundDto[] }>('/api/v1/cashbook/funds')).items
    setFunds(fs)
    setTypes((await api.get<{ items: VoucherTypeDto[] }>('/api/v1/cashbook/voucher-types')).items)
    return fs
  }
  const loadPending = () =>
    void api
      .get<{ pendingIn: number }>('/api/v1/cashbook/branch-transfers', { direction: 'IN', status: 'SENT' })
      .then((r) => setPendingIn(r.pendingIn))
      .catch(() => setPendingIn(0))
  useEffect(() => {
    setFundId('')
    // KV-037: mặc định mở quỹ tiền mặt (như thu ngân xem két), vẫn chọn được "Tổng quỹ".
    void loadMeta().catch((e) => toast.error(e))
    loadPending()
    void api
      .get<{ items: { id: string; displayName: string }[] }>('/api/v1/inventory/branch-users')
      .then((r) => setUsers(r.items))
      .catch(() => setUsers([]))
  }, [s.branchId])
  // Quỹ của phạm vi chi nhánh đang lọc (để chọn tài khoản / hiện tên quỹ ở chi nhánh khác).
  useEffect(() => {
    if (!scope.param) {
      setScopeFunds(funds)
      return
    }
    void api
      .get<{ items: FundDto[] }>('/api/v1/cashbook/funds', { branchIds: scope.param })
      .then((r) => setScopeFunds(r.items))
      .catch(() => setScopeFunds(funds))
  }, [scope.key, funds])
  const filter = {
    fundIds: fundId,
    fundType,
    from: range.from,
    to: range.to,
    ...(scope.param ? { branchIds: scope.param } : {}),
  }
  const page = usePage<CashVoucherDto>(
    (cursor) =>
      api.get<Page<CashVoucherDto>>('/api/v1/cashbook/vouchers', {
        ...filter,
        direction,
        q,
        ...Object.fromEntries(Object.entries(vf).filter(([, v]) => v !== '')),
        ...Object.fromEntries(Object.entries(mf).flatMap(([k, v]) => (v.length ? [[k, v.join(',')]] : []))),
        cursor,
      }),
    [
      fundId,
      fundType,
      scope.key,
      range.from,
      range.to,
      direction,
      q,
      JSON.stringify(vf),
      JSON.stringify(mf),
      s.branchId,
    ],
  )
  useEffect(() => {
    void api
      .get<CashSummaryDto>('/api/v1/cashbook/summary', filter)
      .then(setSummary)
      .catch(() => setSummary(null))
  }, [fundId, fundType, scope.key, range.from, range.to, s.branchId, page.rows.length])
  const active = funds.filter((f) => f.status === 'ACTIVE')
  const reload = () => {
    void page.reload()
    loadPending()
  }
  const fundName = (id: string) =>
    scopeFunds.find((f) => f.id === id)?.name ?? funds.find((f) => f.id === id)?.name ?? ''
  const branchName = (id: string) => s.me?.branches.find((b) => b.id === id)?.name ?? ''
  const multiBranch = scope.ids.length > 1 || (scope.ids.length === 1 && scope.ids[0] !== s.branchId)
  const accounts = scopeFunds.filter((f) => f.type === fundType)
  return (
    <div className="k-page">
      <PageHeader
        title="Sổ quỹ"
        actions={
          <>
            {s.can('cashbook.fund.create|cashbook.fund.update') && (
              <Button onClick={() => setManage(true)}>Quỹ & loại thu chi</Button>
            )}
            {s.can('cashbook.payment.create') && active.length > 1 && (
              <Button onClick={() => setTransfer(true)}>Chuyển quỹ</Button>
            )}
            {(s.me?.branches.length ?? 0) > 0 && (
              <Button onClick={() => setListOpen(true)} data-testid="branch-transfers-open">
                Phiếu chuyển tiền{pendingIn > 0 ? ` (${pendingIn} chờ nhận)` : ''}
              </Button>
            )}
            {s.can('cashbook.payment.create') && (
              <Button onClick={() => setSendOpen(true)}>Chuyển tiền chi nhánh</Button>
            )}
            {s.can('cashbook.receipt.create') && (
              <Button variant="primary" onClick={() => setForm('PT')}>
                + Phiếu thu
              </Button>
            )}
            {s.can('cashbook.payment.create') && (
              <Button variant="primary" onClick={() => setForm('PC')}>
                + Phiếu chi
              </Button>
            )}
          </>
        }
      />
      <div
        className="k-filters"
        style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 12 }}
      >
        <DateRangePicker value={range} onChange={setRange} />
        <SelectField
          label="Quỹ tiền"
          value={fundType}
          onChange={(v) => {
            setFundType(v)
            setFundId('')
          }}
          placeholder="Tổng quỹ"
          options={[
            { value: 'CASH', label: 'Tiền mặt' },
            { value: 'BANK', label: 'Ngân hàng' },
            { value: 'WALLET', label: 'Ví điện tử' },
          ]}
        />
        {(fundType === 'BANK' || fundType === 'WALLET') && (
          <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end' }}>
            <SelectField
              label="Tài khoản"
              value={fundId}
              onChange={setFundId}
              placeholder="Tất cả tài khoản"
              options={accounts.map((f) => ({
                value: f.id,
                label: [f.name, f.accountNumber].filter(Boolean).join(' — '),
              }))}
            />
            {s.can('cashbook.fund.create') && (
              <Button size="sm" onClick={() => setNewFund(true)}>
                + Thêm
              </Button>
            )}
          </div>
        )}
        <BranchPicker value={scope.ids} onChange={scope.setIds} testId="cash-branch-picker" />
      </div>
      {summary && (
        <div className="k-sum-cards">
          <Card title="Quỹ đầu kỳ">
            <b data-testid="cash-opening">{formatMoney(summary.opening)}</b>
          </Card>
          <Card title="Tổng thu">
            <b data-testid="cash-in">{formatMoney(summary.totalIn)}</b>
          </Card>
          <Card title="Tổng chi">
            <b data-testid="cash-out">{formatMoney(summary.totalOut)}</b>
          </Card>
          <Card title="Tồn quỹ">
            <b data-testid="cash-closing">{formatMoney(summary.closing)}</b>
          </Card>
        </div>
      )}
      <ErrorBanner error={page.error} />
      <DataTable
        id="cash-vouchers"
        rows={page.rows}
        rowKey={(v) => v.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={setOpen}
        exportName={s.can('cashbook.voucher.export') ? 'so-quy' : undefined}
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
              placeholder="Tìm mã phiếu, người nộp/nhận"
              aria-label="Tìm phiếu"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Loại chứng từ"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
            >
              <option value="">Thu và chi</option>
              <option value="IN">Phiếu thu</option>
              <option value="OUT">Phiếu chi</option>
            </select>
            <MultiSelect
              label="Loại thu chi"
              options={types
                .filter((t) => !direction || t.direction === direction)
                .map((t) => ({ value: t.id, label: `${t.direction === 'IN' ? 'Thu' : 'Chi'}: ${t.name}` }))}
              value={mf.typeId}
              onChange={(v) => setM('typeId', v)}
            />
            <select
              className="k-select"
              aria-label="Trạng thái phiếu"
              value={vf.status}
              onChange={(e) => setV('status', e.target.value)}
            >
              <option value="">Trạng thái: tất cả</option>
              <option value="COMPLETED">Đã thanh toán</option>
              <option value="CANCELLED">Đã hủy</option>
            </select>
            <select
              className="k-select"
              aria-label="Hạch toán kết quả kinh doanh"
              value={vf.businessResult}
              onChange={(e) => setV('businessResult', e.target.value)}
            >
              <option value="">Hạch toán KQKD: tất cả</option>
              <option value="true">Có hạch toán</option>
              <option value="false">Không hạch toán</option>
            </select>
            <MultiSelect
              label="Người tạo"
              options={users.map((u) => ({ value: u.id, label: u.displayName }))}
              value={mf.createdBy}
              onChange={(v) => setM('createdBy', v)}
            />
            <MultiSelect
              label="Người nộp / nhận"
              options={PARTNER_TYPES}
              value={mf.partnerType}
              onChange={(v) => setM('partnerType', v)}
            />
          </>
        }
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 150 },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (v) => formatDateTime(v.txnTime),
            exportValue: (v) => v.txnTime,
          },
          ...(multiBranch
            ? [
                {
                  key: 'branch',
                  title: 'Chi nhánh',
                  width: 140,
                  render: (v: CashVoucherDto) => branchName(v.branchId),
                  exportValue: (v: CashVoucherDto) => branchName(v.branchId),
                },
              ]
            : []),
          { key: 'voucherTypeName', title: 'Loại thu chi' },
          { key: 'payerPayeeName', title: 'Người nộp / nhận' },
          {
            key: 'fund',
            title: 'Quỹ',
            width: 160,
            render: (v) => fundName(v.fundId),
            exportValue: (v) => fundName(v.fundId),
          },
          {
            key: 'amount',
            title: 'Giá trị',
            align: 'right',
            width: 140,
            render: (v) => {
              const neg = v.direction === 'OUT' ? !v.isReversal : v.isReversal
              return (
                <span style={{ color: neg ? 'var(--k-danger)' : undefined }}>
                  {formatMoney(neg ? `-${v.amount}` : v.amount)}
                </span>
              )
            },
            exportValue: (v) => ((v.direction === 'OUT') !== v.isReversal ? `-${v.amount}` : v.amount),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 120,
            render: (v) =>
              v.isReversal ? <Badge tone="danger">Phiếu đảo</Badge> : <StatusBadge status={v.status} />,
          },
        ]}
      />
      <CashDocForm
        open={form !== null}
        docType={form ?? 'PT'}
        edit={null}
        funds={active}
        types={types}
        onClose={() => setForm(null)}
        onSaved={(r) => {
          setForm(null)
          toast.success(`Đã lập ${r.code}`)
          reload()
        }}
      />
      <TransferDialog
        open={transfer}
        funds={active}
        onClose={() => setTransfer(false)}
        onSaved={(r) => {
          setTransfer(false)
          toast.success(`Đã chuyển quỹ (${r.code})`)
          reload()
        }}
      />
      <VoucherDetail
        voucher={open}
        funds={active}
        types={types}
        onClose={() => setOpen(null)}
        onChanged={reload}
      />
      <BranchTransferSendDialog
        open={sendOpen}
        funds={active}
        onClose={() => setSendOpen(false)}
        onSaved={(t) => {
          setSendOpen(false)
          toast.success(`Đã lập ${t.code}: chờ ${t.toBranchName} nhận`)
          reload()
        }}
      />
      <BranchTransfersDialog open={listOpen} onClose={() => setListOpen(false)} onChanged={reload} />
      <FundsDialog
        open={newFund}
        startNew
        funds={funds}
        types={types}
        onClose={() => setNewFund(false)}
        onChanged={() => {
          setNewFund(false)
          void loadMeta()
        }}
      />
      <FundsDialog
        open={manage}
        funds={funds}
        types={types}
        onClose={() => setManage(false)}
        onChanged={() => void loadMeta()}
      />
    </div>
  )
}
