/**
 * Thanh toán nhiều phương thức (04 C1): mỗi dòng 1 phương thức + tài khoản nhận; phần còn lại tự hiện.
 * Tiền mặt nhận vào quỹ tiền mặt chi nhánh; chuyển khoản / thẻ / ví chọn tài khoản (đồng bộ từ sổ quỹ).
 */
import { useEffect, useState } from 'react'
import { toD } from '@kiot/domain-core'
import { Button, Modal, MoneyInput, formatMoney } from '@kiot/ui'
import type { PaymentInput } from './cart'
import type { Catalog } from './catalog'

export const METHOD_LABEL: Record<PaymentInput['method'], string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
}
export const fundTypeOf = (m: PaymentInput['method']) =>
  m === 'WALLET' ? 'WALLET' : m === 'CASH' ? 'CASH' : 'BANK'

export function PayDialog({
  open,
  catalog,
  need,
  initial,
  onClose,
  onDone,
}: {
  open: boolean
  catalog: Catalog
  need: string
  initial: PaymentInput[]
  onClose: () => void
  onDone: (p: PaymentInput[]) => void
}) {
  const [rows, setRows] = useState<PaymentInput[]>([])
  useEffect(() => {
    if (open) setRows(initial.length ? initial : [{ method: 'CASH', amount: need }])
  }, [open])
  const total = rows.reduce((t, r) => t.plus(toD(r.amount || '0')), toD(0))
  const rest = toD(need || '0').minus(total)
  const fundsFor = (m: PaymentInput['method']) => catalog.funds.filter((f) => f.type === fundTypeOf(m))
  const set = (i: number, p: Partial<PaymentInput>) =>
    setRows((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const missingFund = rows.some((r) => r.method !== 'CASH' && toD(r.amount || '0').gt(0) && !r.fundId)
  return (
    <Modal
      open={open}
      title="Thanh toán nhiều phương thức"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button variant="primary" disabled={missingFund} onClick={() => onDone(rows)}>
            Xong
          </Button>
        </>
      }
    >
      {rows.map((r, i) => (
        <div className="p-payrow" key={i}>
          <select
            className="k-input"
            aria-label={`Phương thức ${i + 1}`}
            value={r.method}
            onChange={(e) => {
              const m = e.target.value as PaymentInput['method']
              const f = fundsFor(m)
              set(i, { method: m, fundId: m === 'CASH' ? undefined : (f[0]?.id ?? undefined) })
            }}
          >
            {(Object.keys(METHOD_LABEL) as PaymentInput['method'][]).map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
          {r.method !== 'CASH' ? (
            <select
              className="k-input"
              aria-label={`Tài khoản ${i + 1}`}
              value={r.fundId ?? ''}
              onChange={(e) => set(i, { fundId: e.target.value || undefined })}
            >
              <option value="">— chọn tài khoản —</option>
              {fundsFor(r.method).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.accountNumber ? ` · ${f.accountNumber}` : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="k-muted">Quỹ tiền mặt</span>
          )}
          <MoneyInput
            aria-label={`Số tiền ${i + 1}`}
            value={r.amount}
            onChange={(v) => set(i, { amount: v })}
          />
          <Button
            size="sm"
            aria-label={`Xóa dòng ${i + 1}`}
            onClick={() => setRows((x) => x.filter((_, j) => j !== i))}
          >
            ✕
          </Button>
        </div>
      ))}
      <div className="p-row">
        <Button
          size="sm"
          onClick={() => {
            const m: PaymentInput['method'] = 'BANK_TRANSFER'
            setRows((x) => [
              ...x,
              { method: m, amount: rest.gt(0) ? rest.toString() : '', fundId: fundsFor(m)[0]?.id },
            ])
          }}
        >
          + Thêm phương thức
        </Button>
        <span>
          {rest.gt(0) ? (
            <>
              Còn thiếu <b>{formatMoney(rest.toString())}</b>
            </>
          ) : rest.lt(0) ? (
            <>
              Thừa <b>{formatMoney(rest.neg().toString())}</b>
            </>
          ) : (
            'Đủ tiền'
          )}
        </span>
      </div>
    </Modal>
  )
}
