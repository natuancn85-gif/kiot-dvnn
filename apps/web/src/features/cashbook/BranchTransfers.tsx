/**
 * Chuyển tiền giữa chi nhánh (CR-041) — như chuyển hàng: chi nhánh gửi lập phiếu (phiếu chi ở quỹ gửi, "Đang chuyển"),
 * chi nhánh nhận bấm "Nhận" → tiền vào tiền mặt chi nhánh nhận. Hủy được khi chưa nhận (ở chi nhánh gửi).
 */
import { useEffect, useMemo, useState } from 'react'
import type { BranchTransferDto, FundDto } from '@kiot/api-client'
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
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

export function BranchTransferSendDialog({
  open,
  funds,
  onClose,
  onSaved,
}: {
  open: boolean
  funds: FundDto[]
  onClose: () => void
  onSaved: (t: BranchTransferDto) => void
}) {
  const [branches, setBranches] = useState<{ id: string; code: string; name: string }[]>([])
  const [fromFundId, setFrom] = useState('')
  const [toBranchId, setTo] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open])
  useEffect(() => {
    if (!open) return
    setErr(null)
    setAmount('')
    setNote('')
    setFrom(funds.find((f) => f.type === 'CASH')?.id ?? funds[0]?.id ?? '')
    void api
      .get<{ items: { id: string; code: string; name: string }[] }>(
        '/api/v1/cashbook/branch-transfers/branches',
      )
      .then((r) => {
        setBranches(r.items)
        setTo(r.items[0]?.id ?? '')
      })
      .catch(setErr)
  }, [open])
  if (!open) return null
  return (
    <Modal
      open
      title="Chuyển tiền sang chi nhánh khác"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !amount || !fromFundId || !toBranchId}
            onClick={async () => {
              setBusy(true)
              setErr(null)
              try {
                onSaved(
                  await api.command<BranchTransferDto>(
                    '/api/v1/cashbook/branch-transfers',
                    { fromFundId, toBranchId, amount, note: note.trim() || null },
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
        label="Chuyển từ quỹ"
        value={fromFundId}
        onChange={setFrom}
        options={funds.map((f) => ({ value: f.id, label: f.name }))}
      />
      <SelectField
        label="Chi nhánh nhận"
        value={toBranchId}
        onChange={setTo}
        options={branches.map((b) => ({ value: b.id, label: `${b.code} — ${b.name}` }))}
      />
      <Field label="Số tiền">
        <MoneyInput aria-label="Số tiền chuyển chi nhánh" value={amount} onChange={setAmount} />
      </Field>
      <TextField label="Ghi chú" value={note} onChange={setNote} />
      <p className="k-muted">
        Lập phiếu chi ở quỹ gửi ngay. Chi nhánh nhận bấm "Nhận" thì tiền vào tiền mặt của chi nhánh đó; chưa
        nhận thì hủy được và tiền về lại quỹ gửi.
      </p>
    </Modal>
  )
}

type View = 'pending' | 'in' | 'out'

export function BranchTransfersDialog({
  open,
  onClose,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const [view, setView] = useState<View>('pending')
  const [rows, setRows] = useState<BranchTransferDto[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState<BranchTransferDto | null>(null)
  const cancelKey = useMemo(() => crypto.randomUUID(), [cancel])
  const load = async () => {
    setLoading(true)
    setErr(null)
    try {
      const r = await api.get<{ items: BranchTransferDto[] }>('/api/v1/cashbook/branch-transfers', {
        ...(view === 'pending'
          ? { direction: 'IN', status: 'SENT' }
          : { direction: view === 'in' ? 'IN' : 'OUT' }),
      })
      setRows(r.items)
    } catch (e) {
      setErr(e)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (open) void load()
  }, [open, view, s.branchId])
  if (!open) return null
  const receive = async (t: BranchTransferDto) => {
    setErr(null)
    try {
      const r = await api.post<BranchTransferDto>(`/api/v1/cashbook/branch-transfers/${t.id}/receive`, {})
      toast.success(`Đã nhận ${formatMoney(r.amount)} (${r.receiveDocCode ?? r.code}) vào tiền mặt`)
      onChanged()
      void load()
    } catch (e) {
      setErr(e)
    }
  }
  return (
    <Modal open wide title="Chuyển tiền chi nhánh" onClose={onClose}>
      <ErrorBanner error={err} />
      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { key: 'pending', label: 'Chờ nhận' },
          { key: 'in', label: 'Chuyển đến' },
          { key: 'out', label: 'Chuyển đi' },
        ]}
      />
      <DataTable
        id="branch-transfers"
        rows={rows}
        rowKey={(t) => t.id}
        loading={loading}
        exportName="chuyen-tien-chi-nhanh"
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 120 },
          {
            key: 'sentAt',
            title: 'Ngày chuyển',
            width: 140,
            render: (t) => formatDateTime(t.sentAt),
            exportValue: (t) => t.sentAt,
          },
          {
            key: 'from',
            title: 'Từ',
            render: (t) => `${t.fromBranchName} · ${t.fromFundName}`,
            exportValue: (t) => t.fromBranchName,
          },
          {
            key: 'to',
            title: 'Đến',
            render: (t) => t.toBranchName,
            exportValue: (t) => t.toBranchName,
          },
          {
            key: 'amount',
            title: 'Số tiền',
            align: 'right',
            width: 130,
            render: (t) => formatMoney(t.amount),
            exportValue: (t) => t.amount,
          },
          { key: 'note', title: 'Ghi chú', render: (t) => t.note ?? '' },
          {
            key: 'docs',
            title: 'Phiếu chi / thu',
            render: (t) => [t.sendDocCode, t.receiveDocCode].filter(Boolean).join(' / '),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 120,
            render: (t) => <StatusBadge status={t.status} />,
          },
          {
            key: 'act',
            title: '',
            width: 110,
            render: (t) =>
              t.status === 'SENT' && t.toBranchId === s.branchId && s.can('cashbook.receipt.create') ? (
                <Button size="sm" variant="primary" onClick={() => void receive(t)}>
                  Nhận
                </Button>
              ) : t.status === 'SENT' && t.fromBranchId === s.branchId && s.can('cashbook.voucher.cancel') ? (
                <Button size="sm" variant="danger" onClick={() => setCancel(t)}>
                  Hủy
                </Button>
              ) : null,
          },
        ]}
      />
      {!loading && !rows.length && (
        <p className="k-muted">
          {view === 'pending'
            ? 'Không có phiếu chuyển tiền nào đang chờ chi nhánh này nhận.'
            : 'Chưa có phiếu.'}
        </p>
      )}
      <ConfirmDialog
        open={!!cancel}
        danger
        requireReason
        title={`Hủy ${cancel?.code ?? ''}`}
        message="Phiếu chi được ghi đảo tại thời điểm hủy, tiền về lại quỹ gửi."
        confirmText="Hủy phiếu"
        onClose={() => setCancel(null)}
        onConfirm={async (reason) => {
          const t = cancel!
          setCancel(null)
          try {
            await api.command(`/api/v1/cashbook/branch-transfers/${t.id}/cancel`, { reason }, cancelKey)
            toast.success(`Đã hủy ${t.code}`)
            onChanged()
            void load()
          } catch (e) {
            setErr(e)
          }
        }}
      />
    </Modal>
  )
}
