/**
 * Gói 5 (CR-023, KV-018, QĐ-06) — đặt hàng ở máy bán (cần mạng):
 * - `SaveOrderDialog`: lưu giỏ đang mở thành phiếu đặt (ngày giao, ghi chú, tiền cọc của khách có hồ sơ).
 * - `PickOrderDialog`: chọn phiếu đặt còn mở → mở thành giỏ mới (hàng còn lại chưa giao, giá đã chốt); thanh toán tự trừ cọc.
 */
import { useEffect, useMemo, useState } from 'react'
import type { OrderDetailDto, OrderSummaryDto } from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import { Button, Modal, MoneyInput, errorText, formatDateTime, formatMoney, useToast } from '@kiot/ui'
import { api } from './api'
import type { Catalog } from './catalog'
import { fundTypeOf } from './PayDialog'

export function SaveOrderDialog({
  open,
  catalog,
  body,
  hasCustomer,
  total,
  onClose,
  onSaved,
}: {
  open: boolean
  catalog: Catalog
  /** Giỏ hàng dạng lệnh hóa đơn (không thanh toán). */
  body: Record<string, unknown> | null
  hasCustomer: boolean
  total: string
  onClose: () => void
  onSaved: (code: string) => void
}) {
  const toast = useToast()
  const [expected, setExpected] = useState('')
  const [note, setNote] = useState('')
  const [deposit, setDeposit] = useState('')
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'CARD'>('CASH')
  const [fundId, setFundId] = useState('')
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [open])
  // Xóa ô khi ĐÓNG hộp (không phải khi mở): đặt lại lúc mở chạy sau khi hộp đã hiện → số cọc vừa gõ nhanh bị xóa mất.
  useEffect(() => {
    if (!open) {
      setExpected('')
      setNote('')
      setDeposit('')
      setMethod('CASH')
    }
  }, [open])
  const funds = method === 'CASH' ? [] : catalog.funds.filter((f) => f.type === fundTypeOf(method))
  useEffect(() => setFundId(funds[0]?.id ?? ''), [method])
  if (!open || !body) return null
  const dep = toD(deposit || '0')
  const submit = async () => {
    if (dep.gt(total)) return toast.error('Tiền cọc không được lớn hơn tổng tiền')
    if (dep.gt(0) && method !== 'CASH' && !fundId) return toast.error('Chọn tài khoản nhận cọc')
    setBusy(true)
    try {
      const r = await api.command<{ code: string }>(
        '/api/v1/sales/orders',
        {
          customerId: body.customerId ?? null,
          priceBookId: body.priceBookId ?? null,
          lines: body.lines,
          ...(body.discount ? { discount: body.discount } : {}),
          ...(body.discountRatio ? { discountRatio: body.discountRatio } : {}),
          ...(body.soldBy ? { soldBy: body.soldBy } : {}),
          expectedAt: expected ? new Date(`${expected}T12:00:00`).toISOString() : null,
          note: note.trim() || null,
          ...(dep.gt(0)
            ? { deposit: { method, amount: dep.toString(), ...(method !== 'CASH' ? { fundId } : {}) } }
            : {}),
        },
        key,
      )
      onSaved(r.code)
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      title="Lưu giỏ thành phiếu đặt hàng"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Bỏ qua
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            Lưu phiếu đặt
          </Button>
        </>
      }
    >
      <div className="p-row">
        <span>Tổng tiền</span>
        <b>{formatMoney(total)}</b>
      </div>
      <label className="p-field">
        Ngày giao dự kiến
        <input
          className="k-input"
          type="date"
          aria-label="Ngày giao dự kiến"
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
        />
      </label>
      <label className="p-field">
        Ghi chú
        <input
          className="k-input"
          aria-label="Ghi chú phiếu đặt"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <label className="p-field">
        Tiền cọc {!hasCustomer && <span className="k-muted">(chọn khách để nhận cọc)</span>}
        <MoneyInput aria-label="Tiền cọc" value={deposit} onChange={setDeposit} disabled={!hasCustomer} />
      </label>
      {dep.gt(0) && (
        <label className="p-field">
          Cọc bằng
          <select
            className="k-select"
            aria-label="Phương thức cọc"
            value={method}
            onChange={(e) => setMethod(e.target.value as typeof method)}
          >
            <option value="CASH">Tiền mặt</option>
            <option value="BANK_TRANSFER">Chuyển khoản</option>
            <option value="CARD">Thẻ</option>
          </select>
          {method !== 'CASH' && (
            <select
              className="k-select"
              aria-label="Tài khoản nhận cọc"
              value={fundId}
              onChange={(e) => setFundId(e.target.value)}
            >
              {funds.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </label>
      )}
    </Modal>
  )
}

export function PickOrderDialog({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (o: OrderDetailDto) => void
}) {
  const toast = useToast()
  const [rows, setRows] = useState<OrderSummaryDto[] | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    if (!open) return
    const t = setTimeout(
      () =>
        void api
          .get<OrderSummaryDto[]>('/api/v1/sales/orders', {
            status: 'ACTIVE',
            ...(q.trim() ? { q: q.trim() } : {}),
          })
          .then(setRows)
          .catch((e) => {
            setRows([])
            toast.error(errorText(e))
          }),
      200,
    )
    return () => clearTimeout(t)
  }, [open, q])
  if (!open) return null
  const pick = async (id: string) => {
    try {
      onPick(await api.get<OrderDetailDto>(`/api/v1/sales/orders/${id}`))
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  return (
    <Modal open wide title="Phiếu đặt hàng đang xử lý" onClose={onClose}>
      <input
        className="k-input"
        style={{ width: '100%', marginBottom: 8 }}
        aria-label="Tìm phiếu đặt"
        placeholder="Mã phiếu, tên / SĐT khách"
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
      />
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Thời gian</th>
            <th>Khách</th>
            <th>Ngày giao</th>
            <th className="k-num">Tổng</th>
            <th className="k-num">Cọc còn</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {(rows ?? []).map((o) => (
            <tr key={o.id}>
              <td>{o.code}</td>
              <td>{formatDateTime(o.txnTime)}</td>
              <td>{o.customerName ?? 'Khách lẻ'}</td>
              <td>{o.expectedAt ? formatDateTime(o.expectedAt).slice(0, 10) : ''}</td>
              <td className="k-num">{formatMoney(o.total)}</td>
              <td className="k-num">{formatMoney(toD(o.deposit).minus(o.depositUsed).toString())}</td>
              <td>
                <Button size="sm" onClick={() => void pick(o.id)}>
                  Lập hóa đơn
                </Button>
              </td>
            </tr>
          ))}
          {rows && !rows.length && (
            <tr>
              <td colSpan={7} className="k-muted">
                Không có phiếu đặt đang xử lý
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
