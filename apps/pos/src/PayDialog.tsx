/**
 * Thanh toán nhiều phương thức (04 C1): mỗi dòng 1 phương thức + tài khoản nhận; phần còn lại tự hiện.
 * Tiền mặt nhận vào quỹ tiền mặt chi nhánh; chuyển khoản / thẻ / ví chọn tài khoản (đồng bộ từ sổ quỹ).
 */
import { useEffect, useState } from 'react'
import { pointsToMoney, toD } from '@kiot/domain-core'
import { Button, Modal, MoneyInput, QtyInput, errorText, formatMoney, useToast } from '@kiot/ui'
import { api } from './api'
import type { PaymentInput } from './cart'
import type { Catalog } from './catalog'

export const METHOD_LABEL: Record<PaymentInput['method'], string> = {
  CASH: 'Tiền mặt',
  BANK_TRANSFER: 'Chuyển khoản',
  CARD: 'Thẻ',
  WALLET: 'Ví điện tử',
  VOUCHER: 'Voucher',
  POINTS: 'Điểm',
}
export const fundTypeOf = (m: PaymentInput['method']) =>
  m === 'WALLET' ? 'WALLET' : m === 'CASH' ? 'CASH' : 'BANK'

export function PayDialog({
  open,
  catalog,
  need,
  initial,
  online = true,
  customerPoints = null,
  onClose,
  onDone,
}: {
  open: boolean
  catalog: Catalog
  need: string
  /** Voucher chỉ dùng khi có mạng (máy chủ đánh dấu đã dùng). */
  online?: boolean
  /** Gói 3: điểm của khách (null = khách lẻ / chưa chọn khách). */
  customerPoints?: string | null
  initial: PaymentInput[]
  onClose: () => void
  onDone: (p: PaymentInput[]) => void
}) {
  const toast = useToast()
  const [rows, setRows] = useState<PaymentInput[]>([])
  useEffect(() => {
    if (open) setRows(initial.length ? initial : [{ method: 'CASH', amount: need }])
  }, [open])
  const total = rows.reduce((t, r) => t.plus(toD(r.amount || '0')), toD(0))
  const rest = toD(need || '0').minus(total)
  const fundsFor = (m: PaymentInput['method']) => catalog.funds.filter((f) => f.type === fundTypeOf(m))
  const set = (i: number, p: Partial<PaymentInput>) =>
    setRows((x) => x.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const missingFund = rows.some(
    (r) =>
      r.method !== 'CASH' &&
      r.method !== 'VOUCHER' &&
      r.method !== 'POINTS' &&
      toD(r.amount || '0').gt(0) &&
      !r.fundId,
  )
  const pointValue = String(catalog.setting<number>('loyalty_point_value') ?? 1000)
  const canPoints =
    online && customerPoints !== null && catalog.setting<boolean>('loyalty_redeem_enabled') === true
  const badPoints = rows.some(
    (r) =>
      r.method === 'POINTS' &&
      (!toD(r.points || '0').gt(0) || toD(r.points || '0').gt(toD(customerPoints ?? '0'))),
  )
  const badVoucher = rows.some(
    (r) => r.method === 'VOUCHER' && (!r.voucherCode || !toD(r.amount || '0').gt(0)),
  )
  /** Kiểm mã voucher ở máy chủ → số trừ = min(mệnh giá, phần còn thiếu tính cả dòng này). */
  const checkVoucher = async (i: number) => {
    const r = rows[i]!
    if (!r.voucherCode?.trim()) return toast.error('Nhập mã voucher')
    const left = rest.plus(toD(r.amount || '0'))
    try {
      const v = await api.get<{ code: string; value: string; campaignName: string }>(
        '/api/v1/promotions/vouchers/check',
        { code: r.voucherCode.trim(), branchId: catalog.branchId, total: toD(need || '0').toString() },
      )
      const amt = toD(v.value).lt(left) ? toD(v.value) : left.gt(0) ? left : toD(0)
      set(i, { voucherCode: v.code, amount: amt.toString() })
      toast.success(`${v.campaignName}: trừ ${formatMoney(amt.toString())}`)
    } catch (e) {
      set(i, { amount: '' })
      toast.error(errorText(e))
    }
  }
  return (
    <Modal
      open={open}
      title="Thanh toán nhiều phương thức"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={missingFund || badVoucher || badPoints}
            onClick={() => onDone(rows)}
          >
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
              set(i, {
                method: m,
                fundId:
                  m === 'CASH' || m === 'VOUCHER' || m === 'POINTS' ? undefined : (f[0]?.id ?? undefined),
                ...(m === 'VOUCHER' ? { amount: '', voucherCode: '' } : { voucherCode: undefined }),
                ...(m === 'POINTS' ? { amount: '', points: '' } : { points: undefined }),
              })
            }}
          >
            {(Object.keys(METHOD_LABEL) as PaymentInput['method'][])
              .filter((m) => m !== 'VOUCHER' || online)
              .filter((m) => m !== 'POINTS' || canPoints)
              .map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
          </select>
          {r.method === 'POINTS' ? (
            <span className="p-row">
              <QtyInput
                aria-label={`Số điểm ${i + 1}`}
                maxScale={0}
                value={r.points ?? ''}
                onChange={(v) =>
                  set(i, { points: v, amount: v ? pointsToMoney(v, pointValue).toString() : '' })
                }
                style={{ width: 80 }}
              />
              <span className="k-muted">/ {customerPoints} điểm</span>
            </span>
          ) : r.method === 'VOUCHER' ? (
            <span className="p-row">
              <input
                className="k-input"
                aria-label={`Mã voucher ${i + 1}`}
                placeholder="Mã voucher"
                maxLength={30}
                value={r.voucherCode ?? ''}
                onChange={(e) => set(i, { voucherCode: e.target.value.toUpperCase(), amount: '' })}
                onKeyDown={(e) => e.key === 'Enter' && void checkVoucher(i)}
              />
              <Button size="sm" onClick={() => void checkVoucher(i)}>
                Kiểm
              </Button>
            </span>
          ) : r.method !== 'CASH' ? (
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
          {r.method === 'VOUCHER' || r.method === 'POINTS' ? (
            <span className="k-num" aria-label={`Số tiền ${i + 1}`}>
              {r.amount ? formatMoney(r.amount) : '—'}
            </span>
          ) : (
            <MoneyInput
              aria-label={`Số tiền ${i + 1}`}
              value={r.amount}
              onChange={(v) => set(i, { amount: v })}
            />
          )}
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
