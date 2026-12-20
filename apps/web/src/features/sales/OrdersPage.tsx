/**
 * Gói 5 (CR-023, KV-018, QĐ-06): Đặt hàng. Danh sách (lọc trạng thái / tìm), lập / sửa phiếu đặt (khách, hàng, giá, giảm giá,
 * ngày giao, người nhận, tiền cọc), chi tiết (SL đã giao, hóa đơn đã lập, cọc đã trừ), Hủy (trả cọc), Kết thúc.
 * Lập hóa đơn từ phiếu đặt: ở máy bán (Đặt hàng → chọn phiếu) — tiền cọc tự trừ.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  CustomerDto,
  FundDto,
  OrderDetailDto,
  OrderSummaryDto,
  PostResultDto,
  ProductLookupDto,
} from '@kiot/api-client'
import { toD } from '@kiot/domain-core'
import {
  DateInput,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  ErrorBanner,
  Modal,
  MoneyInput,
  MultiSelect,
  PageHeader,
  PriceInput,
  QtyInput,
  SearchSuggest,
  Checkbox,
  SelectField,
  TextField,
  formatDate,
  formatDateTime,
  formatMoney,
  formatQty,
  orderPrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { useChannelOptions, useSellerOptions } from '../../lib/filter-options'
import { dt, InfoGrid, useBranchName } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { METHOD } from './types'

/** Phương thức nhận tiền cọc (khớp API đặt hàng). */
const DEPOSIT_METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'WALLET', 'QR'] as const

const STATE: Record<string, { label: string; tone: 'success' | 'danger' | 'warning' | 'info' }> = {
  OPEN: { label: 'Phiếu đặt', tone: 'info' },
  DELIVERING: { label: 'Đang giao', tone: 'warning' },
  COMPLETED: { label: 'Hoàn thành', tone: 'success' },
  CANCELLED: { label: 'Đã hủy', tone: 'danger' },
}
const StateBadge = ({ s }: { s: string }) => (
  <Badge tone={STATE[s]?.tone ?? 'info'}>{STATE[s]?.label ?? s}</Badge>
)

interface EditLine {
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  unitPrice: string
  lineDiscount: string
}

/** Lập / sửa phiếu đặt. Giá, giảm giá, khuyến mại, thuế: máy chủ tính như hóa đơn. */
function OrderEditor({
  order,
  onClose,
  onSaved,
}: {
  order: OrderDetailDto | null
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const toast = useToast()
  const [customer, setCustomer] = useState<{ id: string; name: string; code: string } | null>(
    order?.customerId
      ? { id: order.customerId, name: order.customerName ?? '', code: order.customerCode ?? '' }
      : null,
  )
  const [lines, setLines] = useState<EditLine[]>(
    (order?.lines ?? [])
      .filter((l) => !l.promotionId)
      .map((l) => ({
        productId: l.productId,
        code: l.code,
        name: l.name,
        unitName: l.unitName,
        qty: l.qty,
        unitPrice: l.unitPrice,
        lineDiscount: l.lineDiscountRatio === null ? l.lineDiscount : '',
      })),
  )
  const [discount, setDiscount] = useState(order && !order.discountRatio ? order.discount : '')
  const [expectedAt, setExpectedAt] = useState(order?.expectedAt?.slice(0, 10) ?? '')
  const [receiverName, setReceiverName] = useState(order?.receiverName ?? '')
  const [receiverPhone, setReceiverPhone] = useState(order?.receiverPhone ?? '')
  const [address, setAddress] = useState(order?.deliveryAddress ?? '')
  const [note, setNote] = useState(order?.note ?? '')
  const [depMethod, setDepMethod] = useState('CASH')
  const [depAmount, setDepAmount] = useState('')
  const [fundId, setFundId] = useState('')
  const [funds, setFunds] = useState<FundDto[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [])
  useEffect(() => {
    if (!order)
      void api
        .get<{ items: FundDto[] }>('/api/v1/cashbook/funds')
        .then((r) => setFunds(r.items.filter((f) => f.type !== 'CASH' && f.status === 'ACTIVE')))
        .catch(() => setFunds([]))
  }, [order])
  const goods = lines.reduce(
    (t, l) =>
      t.plus(
        toD(l.unitPrice || '0')
          .times(l.qty || '0')
          .toDecimalPlaces(0)
          .minus(l.lineDiscount || '0'),
      ),
    toD(0),
  )
  const estimate = goods.minus(discount || '0')
  const body = () => ({
    customerId: customer?.id ?? null,
    lines: lines.map((l) => ({
      productId: l.productId,
      qty: l.qty,
      unitPrice: l.unitPrice,
      ...(l.lineDiscount ? { lineDiscount: l.lineDiscount } : {}),
    })),
    ...(discount ? { discount } : {}),
    expectedAt: expectedAt ? new Date(`${expectedAt}T12:00:00`).toISOString() : null,
    receiverName: receiverName || null,
    receiverPhone: receiverPhone || null,
    deliveryAddress: address || null,
    note: note || null,
  })
  const save = async () => {
    setBusy(true)
    setErr(null)
    try {
      if (order) {
        await api.put(`/api/v1/sales/orders/${order.id}`, body())
        toast.success(`Đã lưu phiếu đặt ${order.code}`)
        onSaved(order.id)
      } else {
        const r = await api.command<PostResultDto>(
          '/api/v1/sales/orders',
          {
            ...body(),
            ...(toD(depAmount || '0').gt(0)
              ? {
                  deposit: {
                    method: depMethod,
                    amount: depAmount,
                    ...(depMethod !== 'CASH' ? { fundId } : {}),
                  },
                }
              : {}),
          },
          key,
        )
        toast.success(`Đã lập phiếu đặt ${r.code}`)
        onSaved(r.docId)
      }
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const loadProducts = useCallback(
    (q: string) =>
      api
        .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
        .then((r) => r.items.filter((p) => p.allowsSale && p.activeInBranch)),
    [],
  )
  const loadCustomers = useCallback(
    (q: string) =>
      api.get<{ items: CustomerDto[] }>('/api/v1/partners/customers', { q, limit: 20 }).then((r) => r.items),
    [],
  )
  return (
    <Modal
      open
      wide
      title={order ? `Sửa phiếu đặt ${order.code}` : 'Đặt hàng'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Bỏ qua
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy || !lines.length}>
            {order ? 'Lưu' : 'Lưu phiếu đặt'}
          </Button>
        </>
      }
    >
      <ErrorBanner error={err} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ width: 320 }}>
          {customer ? (
            <div>
              <div className="k-muted">Khách hàng</div>
              <b>
                {customer.code} — {customer.name}
              </b>{' '}
              {!order && (
                <Button size="sm" variant="ghost" onClick={() => setCustomer(null)}>
                  Đổi
                </Button>
              )}
            </div>
          ) : order ? (
            <div>
              <div className="k-muted">Khách hàng</div>
              <b>Khách lẻ</b>
            </div>
          ) : (
            <SearchSuggest<CustomerDto>
              ariaLabel="Tìm khách"
              placeholder="Tìm khách (tên, SĐT) — trống = khách lẻ"
              load={loadCustomers}
              itemKey={(c) => c.id}
              renderItem={(c) => (
                <>
                  {c.code} — {c.name} {c.phone && <span className="k-muted">{c.phone}</span>}
                </>
              )}
              onPick={(c) => {
                setCustomer({ id: c.id, name: c.name, code: c.code })
                if (!receiverName) setReceiverName(c.name)
                if (!receiverPhone && c.phone) setReceiverPhone(c.phone)
              }}
            />
          )}
        </div>
        <div style={{ width: 160 }}>
          <TextField label="Ngày giao dự kiến" type="date" value={expectedAt} onChange={setExpectedAt} />
        </div>
        <div style={{ width: 180 }}>
          <TextField label="Người nhận" value={receiverName} onChange={setReceiverName} />
        </div>
        <div style={{ width: 140 }}>
          <TextField label="SĐT nhận" value={receiverPhone} onChange={setReceiverPhone} />
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <TextField label="Địa chỉ giao" value={address} onChange={setAddress} />
        </div>
      </div>
      <div style={{ width: 360, marginBottom: 8 }}>
        <SearchSuggest<ProductLookupDto>
          ariaLabel="Tìm hàng đặt"
          placeholder="Quét mã vạch / tìm mã, tên hàng"
          load={loadProducts}
          itemKey={(p) => p.id}
          renderItem={(p) => (
            <>
              {p.code} — {p.fullName} <span className="k-muted">({p.unitName})</span>
            </>
          )}
          onPick={(p) =>
            setLines((x) => {
              const i = x.findIndex((l) => l.productId === p.id)
              if (i >= 0)
                return x.map((l, j) =>
                  j === i
                    ? {
                        ...l,
                        qty: toD(l.qty || '0')
                          .plus(1)
                          .toString(),
                      }
                    : l,
                )
              return [
                ...x,
                {
                  productId: p.id,
                  code: p.code,
                  name: p.fullName,
                  unitName: p.unitName,
                  qty: '1',
                  unitPrice: p.basePrice,
                  lineDiscount: '',
                },
              ]
            })
          }
        />
      </div>
      <table className="k-table">
        <thead>
          <tr>
            <th style={{ whiteSpace: 'nowrap' }}>Mã hàng</th>
            <th>Tên hàng</th>
            <th className="k-num">SL</th>
            <th className="k-num">Đơn giá</th>
            <th className="k-num">Giảm giá</th>
            <th className="k-num">Thành tiền</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const set = (p: Partial<EditLine>) =>
              setLines((x) => x.map((y, j) => (j === i ? { ...y, ...p } : y)))
            return (
              <tr key={l.productId}>
                <td style={{ whiteSpace: 'nowrap' }}>{l.code}</td>
                <td>
                  {l.name} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                </td>
                <td className="k-num" style={{ width: 100 }}>
                  <QtyInput aria-label={`SL ${l.code}`} value={l.qty} onChange={(v) => set({ qty: v })} />
                </td>
                <td className="k-num" style={{ width: 130 }}>
                  <PriceInput
                    aria-label={`Đơn giá ${l.code}`}
                    value={l.unitPrice}
                    onChange={(v) => set({ unitPrice: v })}
                  />
                </td>
                <td className="k-num" style={{ width: 120 }}>
                  <MoneyInput
                    aria-label={`Giảm giá ${l.code}`}
                    value={l.lineDiscount}
                    onChange={(v) => set({ lineDiscount: v })}
                  />
                </td>
                <td className="k-num">
                  {formatMoney(
                    toD(l.unitPrice || '0')
                      .times(l.qty || '0')
                      .toDecimalPlaces(0)
                      .minus(l.lineDiscount || '0')
                      .toString(),
                  )}
                </td>
                <td>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Bỏ ${l.code}`}
                    onClick={() => setLines((x) => x.filter((_, j) => j !== i))}
                  >
                    ✕
                  </Button>
                </td>
              </tr>
            )
          })}
          {!lines.length && (
            <tr>
              <td colSpan={7} className="k-muted">
                Chưa có hàng — tìm và chọn hàng ở ô phía trên
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 24, marginTop: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <TextField label="Ghi chú" value={note} onChange={setNote} />
        </div>
        <table className="k-table k-table--plain" style={{ maxWidth: 420 }}>
          <tbody>
            <tr>
              <td>Tổng tiền hàng</td>
              <td className="k-num">{formatMoney(goods.toString())}</td>
            </tr>
            <tr>
              <td>Giảm giá phiếu</td>
              <td className="k-num" style={{ width: 150 }}>
                <MoneyInput aria-label="Giảm giá phiếu đặt" value={discount} onChange={setDiscount} />
              </td>
            </tr>
            <tr>
              <td>
                <b>Khách cần trả (tạm tính)</b>
              </td>
              <td className="k-num">
                <b>{formatMoney(estimate.toString())}</b>
              </td>
            </tr>
            {!order && (
              <>
                <tr>
                  <td>Tiền cọc</td>
                  <td className="k-num">
                    <MoneyInput
                      aria-label="Tiền cọc"
                      value={depAmount}
                      onChange={setDepAmount}
                      disabled={!customer}
                      placeholder={customer ? '' : 'Chọn khách để cọc'}
                    />
                  </td>
                </tr>
                {toD(depAmount || '0').gt(0) && (
                  <tr>
                    <td>Cọc bằng</td>
                    <td>
                      <SelectField
                        aria-label="Phương thức cọc"
                        value={depMethod}
                        onChange={setDepMethod}
                        options={[
                          { value: 'CASH', label: 'Tiền mặt' },
                          { value: 'BANK_TRANSFER', label: 'Chuyển khoản' },
                          { value: 'CARD', label: 'Thẻ' },
                        ]}
                      />
                      {depMethod !== 'CASH' && (
                        <SelectField
                          aria-label="Tài khoản nhận cọc"
                          value={fundId}
                          onChange={setFundId}
                          placeholder="Chọn tài khoản"
                          options={funds.map((f) => ({ value: f.id, label: f.name }))}
                        />
                      )}
                    </td>
                  </tr>
                )}
              </>
            )}
            {order && toD(order.deposit).gt(0) && (
              <tr>
                <td>Đã cọc</td>
                <td className="k-num">{formatMoney(order.deposit)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}

function OrderDetailModal({
  id,
  onClose,
  onChanged,
}: {
  id: string
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const branchName = useBranchName()
  const [d, setD] = useState<OrderDetailDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [finish, setFinish] = useState(false)
  const [edit, setEdit] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () => setD(await api.get<OrderDetailDto>(`/api/v1/sales/orders/${id}`))
  useEffect(() => {
    setD(null)
    setErr(null)
    void load().catch(setErr)
  }, [id])
  const delivered = !!d && d.lines.some((l) => toD(l.deliveredQty).gt(0))
  const left = d ? toD(d.deposit).minus(d.depositUsed) : toD(0)
  return (
    <Modal open wide title={d ? `Phiếu đặt ${d.code}` : 'Phiếu đặt'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Ngày đặt', value: formatDateTime(d.txnTime) },
              { label: 'Trạng thái', value: <StateBadge s={d.state} /> },
              {
                label: 'Khách hàng',
                value: d.customerName ? `${d.customerCode} — ${d.customerName}` : 'Khách lẻ',
              },
              { label: 'Ngày giao dự kiến', value: formatDate(d.expectedAt) },
              { label: 'Người nhận', value: [d.receiverName, d.receiverPhone].filter(Boolean).join(' — ') },
              { label: 'Địa chỉ giao', value: d.deliveryAddress },
              { label: 'Chi nhánh', value: branchName(d.branchId) },
              { label: 'Người tạo', value: d.createdByName },
              d.waitDays !== null &&
                d.state !== 'COMPLETED' &&
                d.state !== 'CANCELLED' && {
                  label: 'Đã chờ',
                  value: `${d.waitDays} ngày`,
                },
              { label: 'Cập nhật lúc', value: dt(d.updatedAt) },
              { label: 'Ghi chú', value: d.note, wide: true },
            ]}
          />
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL đặt</th>
                <th className="k-num">Đã giao</th>
                <th className="k-num">Đơn giá</th>
                <th className="k-num">Giảm giá</th>
                <th className="k-num">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.code}</td>
                  <td>
                    {l.name} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                    {l.promotionId && <Badge tone="success">KM</Badge>}
                  </td>
                  <td className="k-num">{formatQty(l.qty)}</td>
                  <td className="k-num">{formatQty(l.deliveredQty)}</td>
                  <td className="k-num">{formatMoney(l.unitPrice)}</td>
                  <td className="k-num">{formatMoney(l.lineDiscount)}</td>
                  <td className="k-num">{formatMoney(toD(l.lineAmount).minus(l.lineDiscount).toString())}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="k-table k-table--plain" style={{ maxWidth: 380, marginLeft: 'auto' }}>
            <tbody>
              <tr>
                <td>Tổng tiền hàng</td>
                <td className="k-num">
                  {formatMoney(toD(d.totalGoods).minus(d.lineDiscountTotal).toString())}
                </td>
              </tr>
              <tr>
                <td>Giảm giá phiếu</td>
                <td className="k-num">{formatMoney(d.discount)}</td>
              </tr>
              <tr>
                <td>
                  <b>Khách cần trả</b>
                </td>
                <td className="k-num">
                  <b>{formatMoney(d.total)}</b>
                </td>
              </tr>
              <tr>
                <td>Tiền cọc {d.depositMethod && `(${METHOD[d.depositMethod] ?? d.depositMethod})`}</td>
                <td className="k-num">{formatMoney(d.deposit)}</td>
              </tr>
              <tr>
                <td>Cọc đã trừ vào hóa đơn</td>
                <td className="k-num">{formatMoney(d.depositUsed)}</td>
              </tr>
              {left.gt(0) && (
                <tr>
                  <td>Cọc còn lại</td>
                  <td className="k-num">{formatMoney(left.toString())}</td>
                </tr>
              )}
            </tbody>
          </table>
          <h4>Hóa đơn đã lập</h4>
          <table className="k-table">
            <tbody>
              {d.invoices.map((x) => (
                <tr key={x.id}>
                  <td>{x.code}</td>
                  <td>{formatDateTime(x.txnTime)}</td>
                  <td>{x.status === 'CANCELLED' ? <Badge tone="danger">Đã hủy</Badge> : 'Hoàn thành'}</td>
                  <td className="k-num">{formatMoney(x.total)}</td>
                  <td className="k-num">{toD(x.deposit).gt(0) && `trừ cọc ${formatMoney(x.deposit)}`}</td>
                </tr>
              ))}
              {!d.invoices.length && (
                <tr>
                  <td className="k-muted">
                    Chưa có hóa đơn — lập hóa đơn ở máy bán: nút Đặt hàng → chọn phiếu {d.code} (tiền cọc tự
                    trừ)
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            <PrintButton docType="DH" data={(shop) => orderPrintData(shop, d)} />
            {d.status === 'OPEN' && !delivered && s.can('sales.order.update') && (
              <Button variant="ghost" onClick={() => setEdit(true)}>
                Sửa
              </Button>
            )}
            {d.status === 'OPEN' && delivered && s.can('sales.order.update') && (
              <Button variant="ghost" onClick={() => setFinish(true)}>
                Kết thúc
              </Button>
            )}
            {d.status === 'OPEN' && !delivered && s.can('sales.order.cancel') && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu đặt
              </Button>
            )}
          </div>
          {edit && (
            <OrderEditor
              order={d}
              onClose={() => setEdit(false)}
              onSaved={() => {
                setEdit(false)
                onChanged()
                void load().catch(setErr)
              }}
            />
          )}
          <ConfirmDialog
            open={finish}
            title={`Kết thúc phiếu đặt ${d.code}?`}
            message={
              left.gt(0)
                ? `Còn ${formatMoney(left.toString())} tiền cọc chưa trừ — lập hóa đơn để trừ hết cọc trước.`
                : 'Hàng chưa giao sẽ không giao nữa.'
            }
            confirmText="Kết thúc"
            onClose={() => setFinish(false)}
            onConfirm={async () => {
              setFinish(false)
              try {
                setD(await api.post<OrderDetailDto>(`/api/v1/sales/orders/${d.id}/finish`, {}))
                toast.success('Đã kết thúc phiếu đặt')
                onChanged()
              } catch (e) {
                setErr(e)
              }
            }}
          />
          <ConfirmDialog
            open={cancel}
            title={`Hủy phiếu đặt ${d.code}?`}
            message={
              toD(d.deposit).gt(0)
                ? `Tiền cọc ${formatMoney(d.deposit)} sẽ được trả lại khách (lập phiếu chi đảo hôm nay).`
                : undefined
            }
            danger
            requireReason
            confirmText="Hủy phiếu đặt"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              try {
                await api.command(`/api/v1/sales/orders/${d.id}/cancel`, { reason }, key)
                toast.success('Đã hủy phiếu đặt')
                onChanged()
                await load()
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

const ORDER_STATES: [string, string][] = [
  ['OPEN_ONLY', 'Phiếu tạm'],
  ['DELIVERING', 'Đang giao'],
  ['COMPLETED', 'Hoàn thành'],
  ['CANCELLED', 'Đã hủy'],
]

export function OrdersPage() {
  const s = useSession()
  // H10: mở từ chi tiết khách (?q=<mã phiếu>) → tìm đúng mã, mọi trạng thái.
  const fromLink = new URLSearchParams(window.location.search).get('q')
  // H11 (KV-063): chọn nhiều trạng thái; mặc định Phiếu tạm + Đang giao.
  const [statuses, setStatuses] = useState<string[]>(() => (fromLink ? [] : ['OPEN_ONLY', 'DELIVERING']))
  const status = statuses.join(',')
  const [q, setQ] = useState(() => fromLink ?? '')
  // Lọc nhiều điều kiện như KiotViet: thời gian (trống = mọi lúc), người tạo, người nhận đặt, kênh bán, phương thức cọc.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [soldBy, setSoldBy] = useState<string[]>([])
  const [channelIds, setChannelIds] = useState<string[]>([])
  const [methods, setMethods] = useState<string[]>([])
  const sellers = useSellerOptions()
  const channels = useChannelOptions()
  const extra = {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
    ...(soldBy.length ? { soldBy: soldBy.join(',') } : {}),
    ...(channelIds.length ? { saleChannelId: channelIds.join(',') } : {}),
    ...(methods.length ? { method: methods.join(',') } : {}),
  }
  const extraKey = JSON.stringify(extra)
  const [rows, setRows] = useState<OrderSummaryDto[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const reload = async () => {
    setLoading(true)
    setErr(null)
    try {
      setRows(
        await api.get<OrderSummaryDto[]>('/api/v1/sales/orders', {
          ...(status ? { status } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
          ...extra,
        }),
      )
    } catch (e) {
      setErr(e)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    const t = setTimeout(() => void reload(), 250)
    return () => clearTimeout(t)
  }, [status, q, extraKey, s.branchId])
  return (
    <div className="k-page">
      <PageHeader
        title="Đặt hàng"
        actions={s.can('sales.order.create') && <Button onClick={() => setCreating(true)}>+ Đặt hàng</Button>}
      />
      <ErrorBanner error={err} />
      <DataTable<OrderSummaryDto>
        id="orders"
        exportName="dat-hang"
        loading={loading}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => setOpen(r.id)}
        toolbar={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <details className="k-branch-multi" data-testid="order-statuses">
              <summary className="k-select" aria-label="Trạng thái">
                {statuses.length === 0 || statuses.length === ORDER_STATES.length
                  ? 'Mọi trạng thái'
                  : ORDER_STATES.filter(([k]) => statuses.includes(k))
                      .map(([, v]) => v)
                      .join(', ')}
              </summary>
              <div className="k-branch-multi__list">
                {ORDER_STATES.map(([k, v]) => (
                  <Checkbox
                    key={k}
                    label={v}
                    checked={statuses.includes(k)}
                    onChange={(on) => setStatuses((x) => (on ? [...x, k] : x.filter((y) => y !== k)))}
                  />
                ))}
              </div>
            </details>
            <TextField
              aria-label="Tìm phiếu đặt"
              placeholder="Mã phiếu, tên / SĐT khách"
              value={q}
              onChange={setQ}
            />
            <DateInput
              aria-label="Đặt từ ngày"
              title="Đặt từ ngày (trống = mọi lúc)"
              value={from}
              max={to || undefined}
              onChange={(v) => setFrom(v)}
            />
            <span className="k-muted">→</span>
            <DateInput
              aria-label="Đặt đến ngày"
              title="Đặt đến ngày"
              value={to}
              min={from || undefined}
              onChange={(v) => setTo(v)}
            />
            {sellers.length > 0 && (
              <>
                <MultiSelect label="Người tạo" options={sellers} value={createdBy} onChange={setCreatedBy} />
                <MultiSelect label="Người nhận đặt" options={sellers} value={soldBy} onChange={setSoldBy} />
              </>
            )}
            {channels.length > 0 && (
              <MultiSelect label="Kênh bán" options={channels} value={channelIds} onChange={setChannelIds} />
            )}
            <MultiSelect
              label="Thanh toán cọc"
              options={DEPOSIT_METHODS.map((k) => ({ value: k, label: METHOD[k] ?? k }))}
              value={methods}
              onChange={setMethods}
            />
          </div>
        }
        columns={[
          { key: 'code', title: 'Mã đặt hàng' },
          { key: 'txnTime', title: 'Thời gian', render: (r) => formatDateTime(r.txnTime) },
          {
            key: 'customerName',
            title: 'Khách hàng',
            render: (r) => r.customerName ?? 'Khách lẻ',
          },
          {
            key: 'expectedAt',
            title: 'Ngày giao',
            render: (r) => formatDate(r.expectedAt),
          },
          { key: 'total', title: 'Khách cần trả', align: 'right', render: (r) => formatMoney(r.total) },
          { key: 'deposit', title: 'Tiền cọc', align: 'right', render: (r) => formatMoney(r.deposit) },
          { key: 'state', title: 'Trạng thái', render: (r) => <StateBadge s={r.state} /> },
          {
            key: 'waitDays',
            title: 'Số ngày chờ',
            align: 'right',
            render: (r) => (r.waitDays === null ? '' : String(r.waitDays)),
          },
          { key: 'phone', title: 'Điện thoại', hidden: true, render: (r) => r.phone ?? '' },
          { key: 'invoiceCodes', title: 'Mã hóa đơn', render: (r) => r.invoiceCodes ?? '' },
          { key: 'createdByName', title: 'Người tạo', hidden: true },
          { key: 'note', title: 'Ghi chú', hidden: true },
        ]}
        empty="Chưa có phiếu đặt hàng"
      />
      {open && <OrderDetailModal id={open} onClose={() => setOpen(null)} onChanged={() => void reload()} />}
      {creating && (
        <OrderEditor
          order={null}
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false)
            void reload()
            setOpen(id)
          }}
        />
      )}
    </div>
  )
}
