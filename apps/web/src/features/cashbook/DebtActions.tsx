/**
 * Hộp thoại công nợ dùng chung cho NCC (S08) và khách hàng (S11):
 * thanh toán (phiếu thu/chi kèm phân bổ), chiết khấu thanh toán, điều chỉnh công nợ.
 */
import { useEffect, useMemo, useState } from 'react'
import type {
  AllocationPreviewDto,
  FundDto,
  OpenDebtDocDto,
  PostResultDto,
  VoucherTypeDto,
} from '@kiot/api-client'
import {
  Button,
  ErrorBanner,
  Field,
  Modal,
  MoneyInput,
  SelectField,
  TextField,
  formatMoney,
  useToast,
} from '@kiot/ui'
import { toD } from '@kiot/domain-core'
import { api } from '../../lib/api'

export type PartnerKind = 'SUPPLIER' | 'CUSTOMER'
export interface PartnerRef {
  type: PartnerKind
  id: string
  name: string
  debt: string
}

const newKey = () => crypto.randomUUID()

export function useFundsAndTypes(open: boolean) {
  const [funds, setFunds] = useState<FundDto[]>([])
  const [types, setTypes] = useState<VoucherTypeDto[]>([])
  useEffect(() => {
    if (!open) return
    void api.get<{ items: FundDto[] }>('/api/v1/cashbook/funds').then((r) => setFunds(r.items))
    void api.get<{ items: VoucherTypeDto[] }>('/api/v1/cashbook/voucher-types').then((r) => setTypes(r.items))
  }, [open])
  return {
    funds: funds.filter((f) => f.status === 'ACTIVE'),
    types: types.filter((t) => t.status === 'ACTIVE'),
  }
}

/** Thanh toán công nợ: NCC → phiếu chi "Chi trả NCC"; khách → phiếu thu "Thu nợ khách". */
export function DebtPaymentDialog({
  partner,
  openDocs,
  onClose,
  onDone,
}: {
  partner: PartnerRef | null
  openDocs: OpenDebtDocDto[]
  onClose: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const open = !!partner
  const { funds, types } = useFundsAndTypes(open)
  const isSupplier = partner?.type === 'SUPPLIER'
  const [fundId, setFundId] = useState('')
  const [amount, setAmount] = useState('')
  const [mode, setMode] = useState<'AUTO_OLDEST' | 'MANUAL'>('AUTO_OLDEST')
  const [manual, setManual] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<AllocationPreviewDto | null>(null)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(newKey, [open])
  const debits = openDocs.filter((d) => d.side === 'DEBIT')
  useEffect(() => {
    if (!open) return
    setAmount(partner!.debt.startsWith('-') ? '' : partner!.debt)
    setMode('AUTO_OLDEST')
    setManual({})
    setNote('')
    setErr(null)
  }, [open])
  useEffect(() => {
    if (!fundId && funds.length) setFundId(funds.find((f) => f.type === 'CASH')?.id ?? funds[0]!.id)
  }, [funds])
  useEffect(() => {
    if (!open || mode !== 'AUTO_OLDEST' || !amount) return setPreview(null)
    const t = setTimeout(() => {
      api
        .post<AllocationPreviewDto>('/api/v1/cashbook/debt-payments/preview', {
          partnerType: partner!.type,
          partnerId: partner!.id,
          amount,
        })
        .then(setPreview)
        .catch(() => setPreview(null))
    }, 300)
    return () => clearTimeout(t)
  }, [amount, mode, open])
  if (!partner) return null
  const sysCode = isSupplier ? 'SUPPLIER_PAYMENT' : 'DEBT_COLLECTION'
  const type = types.find((t) => t.systemCode === sysCode)
  const manualTotal = Object.values(manual)
    .filter(Boolean)
    .reduce((s, v) => s.plus(v), toD(0))
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api.command<PostResultDto>(
        '/api/v1/cashbook/cash-docs',
        {
          docType: isSupplier ? 'PC' : 'PT',
          fundId,
          voucherTypeId: type?.id,
          amount: mode === 'MANUAL' ? manualTotal.toString() : amount,
          partnerType: partner.type,
          partnerId: partner.id,
          allocationMode: mode,
          allocations:
            mode === 'MANUAL'
              ? debits
                  .filter((d) => manual[d.docId])
                  .map((d) => ({ docType: d.docType, docId: d.docId, amount: manual[d.docId] }))
              : undefined,
          note: note || null,
        },
        key,
      )
      toast.success(`Đã lập ${r.code}`)
      onDone()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      wide
      title={`${isSupplier ? 'Thanh toán cho' : 'Thu nợ'} ${partner.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={busy || !fundId || !type || (mode === 'AUTO_OLDEST' ? !amount : manualTotal.lte(0))}
            onClick={submit}
          >
            {isSupplier ? 'Lập phiếu chi' : 'Lập phiếu thu'}
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <p>
        Nợ hiện tại: <b>{formatMoney(partner.debt)}</b>
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <SelectField
          label="Quỹ"
          value={fundId}
          onChange={setFundId}
          options={funds.map((f) => ({ value: f.id, label: f.name }))}
        />
        <Field label="Cách phân bổ">
          <select
            className="k-select"
            aria-label="Cách phân bổ"
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            <option value="AUTO_OLDEST">Tự động: trừ phiếu cũ trước</option>
            <option value="MANUAL">Chọn từng phiếu</option>
          </select>
        </Field>
      </div>
      {mode === 'AUTO_OLDEST' ? (
        <>
          <Field label="Số tiền trả">
            <MoneyInput aria-label="Số tiền trả" value={amount} onChange={setAmount} />
          </Field>
          {preview && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Phiếu</th>
                  <th className="k-num">Còn nợ</th>
                  <th className="k-num">Trả lần này</th>
                </tr>
              </thead>
              <tbody>
                {preview.allocations.map((a) => (
                  <tr key={a.docId}>
                    <td>{a.code}</td>
                    <td className="k-num">{formatMoney(a.remainingBefore)}</td>
                    <td className="k-num">{formatMoney(a.amount)}</td>
                  </tr>
                ))}
                {preview.unallocated !== '0' && (
                  <tr>
                    <td colSpan={2}>Chưa phân bổ (tiền dư / trả trước)</td>
                    <td className="k-num">{formatMoney(preview.unallocated)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </>
      ) : (
        <table className="k-table">
          <thead>
            <tr>
              <th>Phiếu</th>
              <th>Ngày</th>
              <th className="k-num">Còn nợ</th>
              <th className="k-num">Trả lần này</th>
            </tr>
          </thead>
          <tbody>
            {debits.map((d) => (
              <tr key={d.docId}>
                <td>{d.code}</td>
                <td>{d.txnTime.slice(0, 10)}</td>
                <td className="k-num">{formatMoney(d.remaining)}</td>
                <td className="k-num" style={{ width: 160 }}>
                  <MoneyInput
                    aria-label={`Trả ${d.code}`}
                    value={manual[d.docId] ?? ''}
                    onChange={(v) => setManual((m) => ({ ...m, [d.docId]: v }))}
                  />
                </td>
              </tr>
            ))}
            <tr>
              <td colSpan={3}>
                <b>Tổng tiền</b>
              </td>
              <td className="k-num">
                <b>{formatMoney(manualTotal.toString())}</b>
              </td>
            </tr>
          </tbody>
        </table>
      )}
      <TextField label="Ghi chú" value={note} onChange={setNote} />
    </Modal>
  )
}

/** Chiết khấu thanh toán (giảm nợ không qua quỹ) hoặc điều chỉnh công nợ (đặt lại số nợ). */
export function DebtAdjustDialog({
  partner,
  kind,
  onClose,
  onDone,
}: {
  partner: PartnerRef | null
  kind: 'discount' | 'adjust'
  onClose: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const open = !!partner
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(newKey, [open, kind])
  useEffect(() => {
    if (!open) return
    setValue(kind === 'adjust' ? partner!.debt : '')
    setNote('')
    setErr(null)
  }, [open, kind])
  if (!partner) return null
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r =
        kind === 'discount'
          ? await api.command<PostResultDto>(
              '/api/v1/cashbook/payment-discounts',
              { partnerType: partner.type, partnerId: partner.id, amount: value, note: note || null },
              key,
            )
          : await api.command<PostResultDto>(
              '/api/v1/cashbook/debt-adjustments',
              { partnerType: partner.type, partnerId: partner.id, newDebt: value, note: note || null },
              key,
            )
      toast.success(`Đã lập ${r.code}`)
      onDone()
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      title={`${kind === 'discount' ? 'Chiết khấu thanh toán' : 'Điều chỉnh công nợ'} — ${partner.name}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={busy || !value} onClick={submit}>
            Lưu
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <p>
        Nợ hiện tại: <b>{formatMoney(partner.debt)}</b>
      </p>
      <Field label={kind === 'discount' ? 'Số tiền chiết khấu' : 'Nợ sau điều chỉnh'}>
        <MoneyInput
          aria-label={kind === 'discount' ? 'Số tiền chiết khấu' : 'Nợ sau điều chỉnh'}
          value={value}
          onChange={setValue}
          allowNegative={kind === 'adjust'}
        />
      </Field>
      {kind === 'adjust' && (
        <p className="k-muted">
          Dùng để nhập nợ đầu kỳ hoặc sửa số nợ cho khớp đối chiếu. Ghi tại thời điểm hiện tại.
        </p>
      )}
      <TextField label="Ghi chú" value={note} onChange={setNote} />
    </Modal>
  )
}
