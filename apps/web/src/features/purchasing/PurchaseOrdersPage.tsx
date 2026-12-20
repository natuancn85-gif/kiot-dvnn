/**
 * Đặt hàng nhập (CR-065): danh sách phiếu đặt hàng gửi NCC, lập / sửa phiếu, xác nhận, kết thúc, hủy, và "Tạo phiếu nhập" từ
 * phiếu đặt (mở màn hình nhập hàng có sẵn NCC + số còn chưa nhập). Phiếu đặt không ghi sổ — tồn và công nợ chỉ đổi ở phiếu nhập.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Page, SupplierDto } from '@kiot/api-client'
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DateInput,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Field,
  Modal,
  MultiSelect,
  PageHeader,
  PriceInput,
  QtyInput,
  SearchSuggest,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  useToast,
} from '@kiot/ui'
import { businessDate, lineAmountOf, sum, toD } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { dt, InfoGrid } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { type LookupWithHint, loadProducts, loadSuppliers } from './ReceiptEditorPage'

type Status = 'DRAFT' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED'
type ReceiveState = 'NONE' | 'PARTIAL' | 'FULL'
interface OrderRow {
  id: string
  code: string
  status: Status
  txnTime: string
  expectedDate: string | null
  supplierName: string | null
  totalGoods: string
  orderedQty: string
  receivedQty: string
  receiveState: ReceiveState
  createdByName: string | null
  note: string | null
}
export interface PurchaseOrderDto extends Omit<OrderRow, 'supplierName'> {
  supplier: { id: string; code: string; name: string } | null
  cancelledAt: string | null
  cancelledByName: string | null
  cancelReason: string | null
  priceHidden?: boolean
  lines: {
    productId: string
    productCode: string
    productName: string
    unitName: string | null
    qty: string
    receivedQty: string
    unitPrice: string
    lineAmount: string
    note: string | null
  }[]
  receipts: { id: string; code: string; status: string; txnTime: string }[]
}

const STATUS_TEXT: Record<Status, string> = {
  DRAFT: 'Phiếu tạm',
  CONFIRMED: 'Đã xác nhận NCC',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
}
const STATUS_TONE = {
  DRAFT: 'warning',
  CONFIRMED: 'info',
  COMPLETED: 'success',
  CANCELLED: 'danger',
} as const
const RECEIVE_TEXT: Record<ReceiveState, string> = {
  NONE: 'Chưa nhập',
  PARTIAL: 'Nhập một phần',
  FULL: 'Đã nhập đủ',
}
const day = (v: string | null) => (v ? v.split('-').reverse().join('/') : '')
const PO = '/api/v1/purchasing/purchase-orders'

interface Line {
  key: string
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  unitPrice: string
  note: string
}

/** Lập / sửa phiếu đặt hàng nhập. */
function OrderEditor({
  order,
  open,
  onClose,
  onSaved,
}: {
  order: PurchaseOrderDto | null
  open: boolean
  onClose: () => void
  onSaved: (o: PurchaseOrderDto) => void
}) {
  const toast = useToast()
  const [supplier, setSupplier] = useState<{ id: string; code: string; name: string } | null>(null)
  const [expectedDate, setExpectedDate] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(crypto.randomUUID())
  useEffect(() => {
    if (!open) return
    keyRef.current = crypto.randomUUID()
    setErr(null)
    setSupplier(order?.supplier ?? null)
    setExpectedDate(order?.expectedDate ?? '')
    setNote(order?.note ?? '')
    setLines(
      (order?.lines ?? []).map((l) => ({
        key: crypto.randomUUID(),
        productId: l.productId,
        code: l.productCode,
        name: l.productName,
        unitName: l.unitName ?? '',
        qty: l.qty,
        unitPrice: l.unitPrice === '0' ? '' : l.unitPrice,
        note: l.note ?? '',
      })),
    )
  }, [open, order])
  const setLine = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const addProduct = (p: LookupWithHint) =>
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id)
      if (i >= 0)
        return ls.map((l, j) =>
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
        ...ls,
        {
          key: crypto.randomUUID(),
          productId: p.id,
          code: p.code,
          name: p.fullName,
          unitName: p.unitName,
          qty: '1',
          unitPrice: p.lastPrice ?? '',
          note: '',
        },
      ]
    })
  // Chỉ để xem — thành tiền thật do máy chủ tính lúc lưu (cùng hàm `lineAmountOf`).
  const amount = (l: Line) => (l.qty ? lineAmountOf(l.qty, l.unitPrice || '0') : toD(0))
  const total = useMemo(() => sum(lines.map(amount)).toString(), [lines])
  const save = async (action: 'draft' | 'confirm') => {
    setBusy(true)
    setErr(null)
    const body = {
      supplierId: supplier?.id ?? null,
      expectedDate: expectedDate || null,
      note: note.trim() || null,
      lines: lines
        .filter((l) => l.qty)
        .map((l) => ({
          productId: l.productId,
          qty: l.qty,
          unitPrice: l.unitPrice || '0',
          ...(l.note.trim() ? { note: l.note.trim() } : {}),
        })),
    }
    try {
      const o = order
        ? await api.put<PurchaseOrderDto>(`${PO}/${order.id}`, body)
        : await api.command<PurchaseOrderDto>(PO, { ...body, action }, keyRef.current)
      toast.success(`Đã lưu ${o.code}`)
      onSaved(o)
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
      title={order ? `Sửa ${order.code}` : 'Đặt hàng nhập'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          {order ? (
            <Button variant="primary" disabled={busy || !lines.length} onClick={() => void save('draft')}>
              Lưu
            </Button>
          ) : (
            <>
              <Button disabled={busy || !lines.length} onClick={() => void save('draft')}>
                Lưu tạm
              </Button>
              <Button variant="primary" disabled={busy || !lines.length} onClick={() => void save('confirm')}>
                Đã xác nhận NCC
              </Button>
            </>
          )}
        </>
      }
    >
      <ErrorBanner error={err} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: '0.75rem' }}>
        <Field label="Nhà cung cấp">
          {supplier ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <b style={{ flex: 1 }}>
                {supplier.code} — {supplier.name}
              </b>
              <button
                className="k-btn k-btn--ghost k-btn--sm"
                aria-label="Bỏ NCC"
                onClick={() => setSupplier(null)}
              >
                ✕
              </button>
            </div>
          ) : (
            <SearchSuggest<SupplierDto>
              ariaLabel="Tìm nhà cung cấp"
              placeholder="Tìm NCC theo tên, mã, SĐT"
              load={loadSuppliers}
              onPick={(x) => setSupplier({ id: x.id, code: x.code, name: x.name })}
              itemKey={(x) => x.id}
              renderItem={(x) => (
                <span>
                  <b>{x.code}</b> {x.name}
                </span>
              )}
            />
          )}
        </Field>
        <Field label="Ngày dự kiến nhập">
          <DateInput value={expectedDate} onChange={setExpectedDate} title="Ngày dự kiến nhập" />
        </Field>
      </div>
      <Field label="Tìm hàng (mã, tên, mã vạch)">
        <SearchSuggest<LookupWithHint>
          ariaLabel="Tìm hàng đặt"
          placeholder="Gõ hoặc quét mã vạch…"
          load={loadProducts}
          onPick={addProduct}
          itemKey={(p) => p.id}
          renderItem={(p) => (
            <span>
              <b>{p.code}</b> {p.fullName} <span className="k-muted">({p.unitName})</span>
              {p.onHand !== undefined && (
                <span className="k-muted" style={{ display: 'block', fontSize: '0.857rem' }}>
                  Tồn: {formatQty(p.onHand)}
                  {p.lastPrice != null && ` · Giá nhập gần nhất: ${formatMoney(p.lastPrice)}`}
                </span>
              )}
            </span>
          )}
        />
      </Field>
      <div style={{ overflowX: 'auto' }}>
        <table className="k-table" aria-label="Dòng hàng đặt">
          <thead>
            <tr>
              <th>#</th>
              <th>Mã hàng</th>
              <th>Tên hàng</th>
              <th>ĐVT</th>
              <th className="k-num">SL đặt</th>
              <th className="k-num">Giá nhập</th>
              <th className="k-num">Thành tiền</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.key}>
                <td>{i + 1}</td>
                <td>{l.code}</td>
                <td>
                  {l.name}
                  <input
                    className="k-input k-input--note"
                    placeholder="Ghi chú…"
                    aria-label={`Ghi chú ${l.code}`}
                    value={l.note}
                    maxLength={500}
                    onChange={(e) => setLine(l.key, { note: e.target.value })}
                  />
                </td>
                <td>{l.unitName}</td>
                <td className="k-num" style={{ width: '7rem' }}>
                  <QtyInput
                    style={{ width: '100%' }}
                    aria-label={`SL đặt ${l.code}`}
                    value={l.qty}
                    onChange={(v) => setLine(l.key, { qty: v })}
                  />
                </td>
                <td className="k-num" style={{ width: '8.5rem' }}>
                  <PriceInput
                    style={{ width: '100%' }}
                    aria-label={`Giá nhập ${l.code}`}
                    value={l.unitPrice}
                    onChange={(v) => setLine(l.key, { unitPrice: v })}
                  />
                </td>
                <td className="k-num">{formatMoney(amount(l).toString())}</td>
                <td>
                  <button
                    className="k-btn k-btn--ghost k-btn--sm"
                    aria-label={`Bỏ ${l.code}`}
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {!lines.length && (
              <tr>
                <td colSpan={8} className="k-muted" style={{ textAlign: 'center', padding: '1.5rem' }}>
                  Chưa có hàng — tìm hoặc quét mã vạch ở ô trên
                </td>
              </tr>
            )}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={6} className="k-num">
                  <b>Tổng tiền hàng</b>
                </td>
                <td className="k-num">
                  <b>{formatMoney(total)}</b>
                </td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <TextField label="Ghi chú" value={note} onChange={setNote} />
    </Modal>
  )
}

function OrderDetail({
  id,
  onClose,
  onChanged,
  onEdit,
}: {
  id: string | null
  onClose: () => void
  onChanged: () => void
  onEdit: (o: PurchaseOrderDto) => void
}) {
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [o, setO] = useState<PurchaseOrderDto | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const load = async () => {
    if (!id) return
    try {
      setO(await api.get<PurchaseOrderDto>(`${PO}/${id}`))
      setErr(null)
    } catch (e) {
      setErr(e)
    }
  }
  useEffect(() => {
    setO(null)
    void load()
  }, [id])
  const act = async (path: 'confirm' | 'complete' | 'cancel', body: unknown, done: string) => {
    try {
      setO(await api.post<PurchaseOrderDto>(`${PO}/${id}/${path}`, body))
      toast.success(done)
      onChanged()
    } catch (e) {
      setErr(e)
    }
  }
  const open = o?.status === 'DRAFT' || o?.status === 'CONFIRMED'
  return (
    <Modal
      open={!!id}
      wide
      title={o ? `Phiếu đặt hàng nhập ${o.code}` : 'Phiếu đặt hàng nhập'}
      onClose={onClose}
    >
      <ErrorBanner error={err} />
      {o && (
        <>
          <InfoGrid
            items={[
              {
                label: 'Trạng thái',
                value: <Badge tone={STATUS_TONE[o.status]}>{STATUS_TEXT[o.status]}</Badge>,
              },
              { label: 'Tình trạng nhập', value: RECEIVE_TEXT[o.receiveState] },
              { label: 'Nhà cung cấp', value: o.supplier ? `${o.supplier.code} — ${o.supplier.name}` : null },
              { label: 'Ngày đặt', value: dt(o.txnTime) },
              { label: 'Dự kiến nhập', value: day(o.expectedDate) },
              { label: 'Người tạo', value: o.createdByName },
              { label: 'Ghi chú', value: o.note, wide: true },
              o.status === 'CANCELLED' && {
                label: 'Hủy',
                value: `${dt(o.cancelledAt) ?? ''} · ${o.cancelledByName ?? ''} · ${o.cancelReason ?? ''}`,
                wide: true,
              },
            ]}
          />
          {o.priceHidden && (
            <p className="k-muted">Bạn không có quyền xem giá nhập nên các số tiền được ẩn.</p>
          )}
          <table className="k-table" aria-label="Dòng hàng đặt">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th>ĐVT</th>
                <th className="k-num">SL đặt</th>
                <th className="k-num">Đã nhập</th>
                <th className="k-num">Còn lại</th>
                <th className="k-num">Giá nhập</th>
                <th className="k-num">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {o.lines.map((l, i) => {
                const left = toD(l.qty).minus(toD(l.receivedQty))
                return (
                  <tr key={i}>
                    <td>{l.productCode}</td>
                    <td>
                      {l.productName}
                      {l.note && <div className="k-muted">{l.note}</div>}
                    </td>
                    <td>{l.unitName}</td>
                    <td className="k-num">{formatQty(l.qty)}</td>
                    <td className="k-num">{formatQty(l.receivedQty)}</td>
                    <td className="k-num">{formatQty(left.isNegative() ? '0' : left.toString())}</td>
                    <td className="k-num">{formatMoney(l.unitPrice)}</td>
                    <td className="k-num">{formatMoney(l.lineAmount)}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>
                  <b>Tổng</b>
                </td>
                <td className="k-num">
                  <b>{formatQty(o.orderedQty)}</b>
                </td>
                <td colSpan={3} />
                <td className="k-num">
                  <b>{formatMoney(o.totalGoods)}</b>
                </td>
              </tr>
            </tfoot>
          </table>
          {o.receipts.length > 0 && (
            <p>
              Phiếu nhập của phiếu đặt này:{' '}
              {o.receipts.map((r) => (
                <button
                  key={r.id}
                  className="k-btn k-btn--ghost k-btn--sm"
                  onClick={() => nav(`/purchase-receipts?q=${encodeURIComponent(r.code)}`)}
                >
                  {r.code}
                  {r.status === 'CANCELLED' ? ' (đã hủy)' : r.status === 'DRAFT' ? ' (tạm)' : ''}
                </button>
              ))}
            </p>
          )}
          <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {open && s.can('purchasing.order.cancel') && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu
              </Button>
            )}
            {open && s.can('purchasing.order.update') && <Button onClick={() => onEdit(o)}>Sửa</Button>}
            {o.status === 'DRAFT' && s.can('purchasing.order.update') && (
              <Button onClick={() => void act('confirm', {}, 'Đã xác nhận với NCC')}>Đã xác nhận NCC</Button>
            )}
            {o.status === 'CONFIRMED' && s.can('purchasing.order.update') && (
              <Button onClick={() => void act('complete', {}, 'Đã kết thúc phiếu đặt')}>Kết thúc</Button>
            )}
            {open && s.can('purchasing.receipt.create') && (
              <Button variant="primary" onClick={() => nav(`/purchase-receipts/new?dhn=${o.id}`)}>
                Tạo phiếu nhập
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${o.code}`}
            message="Phiếu đặt không ghi sổ — hủy chỉ đổi trạng thái. Phiếu đã có phiếu nhập thì không hủy được, hãy bấm Kết thúc."
            confirmText="Hủy phiếu"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              await act('cancel', { reason }, 'Đã hủy phiếu đặt')
            }}
          />
        </>
      )}
    </Modal>
  )
}

export function PurchaseOrdersPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>(() => ({
    from: new URLSearchParams(window.location.search).get('q') ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  }))
  const [status, setStatus] = useState<string[]>(['DRAFT', 'CONFIRMED'])
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [open, setOpen] = useState<string | null>(null)
  const [editor, setEditor] = useState<{ order: PurchaseOrderDto | null } | null>(null)
  const page = usePage<OrderRow>(
    (cursor) =>
      api.get<Page<OrderRow>>(PO, {
        from: range.from,
        to: range.to,
        status: status.join(',') || undefined,
        q,
        cursor,
      }),
    [range.from, range.to, status.join(','), q, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Đặt hàng nhập"
        actions={
          s.can('purchasing.order.create') && (
            <Button variant="primary" onClick={() => setEditor({ order: null })}>
              + Đặt hàng nhập
            </Button>
          )
        }
      />
      <div className="k-filters">
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="purchase-orders"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="dat-hang-nhap"
        empty="Chưa có phiếu đặt hàng nhập trong kỳ"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: '20rem' }}
              placeholder="Tìm mã phiếu, NCC, mã / tên hàng"
              aria-label="Tìm phiếu đặt hàng nhập"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={(Object.keys(STATUS_TEXT) as Status[]).map((k) => ({
                value: k,
                label: STATUS_TEXT[k],
              }))}
              value={status}
              onChange={setStatus}
            />
          </>
        }
        total={page.total}
        sums={page.sums && { totalGoods: formatMoney(page.sums.totalGoods ?? '0') }}
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 130 },
          {
            key: 'txnTime',
            title: 'Ngày đặt',
            width: 150,
            render: (x) => formatDateTime(x.txnTime),
            exportValue: (x) => x.txnTime,
          },
          { key: 'supplierName', title: 'Nhà cung cấp', render: (x) => x.supplierName ?? '—' },
          { key: 'expectedDate', title: 'Dự kiến nhập', width: 120, render: (x) => day(x.expectedDate) },
          {
            key: 'orderedQty',
            title: 'SL đặt',
            align: 'right',
            width: 90,
            render: (x) => formatQty(x.orderedQty),
          },
          {
            key: 'receivedQty',
            title: 'Đã nhập',
            align: 'right',
            width: 90,
            render: (x) => formatQty(x.receivedQty),
          },
          {
            key: 'totalGoods',
            title: 'Tổng tiền hàng',
            align: 'right',
            width: 130,
            render: (x) => formatMoney(x.totalGoods),
          },
          {
            key: 'receiveState',
            title: 'Tình trạng nhập',
            width: 130,
            render: (x) => RECEIVE_TEXT[x.receiveState],
            exportValue: (x) => RECEIVE_TEXT[x.receiveState],
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 150,
            render: (x) => <Badge tone={STATUS_TONE[x.status]}>{STATUS_TEXT[x.status]}</Badge>,
            exportValue: (x) => STATUS_TEXT[x.status],
          },
          { key: 'createdByName', title: 'Người tạo', width: 140, hidden: true },
        ]}
      />
      <OrderDetail
        id={editor ? null : open}
        onClose={() => setOpen(null)}
        onChanged={() => void page.reload()}
        onEdit={(o) => setEditor({ order: o })}
      />
      <OrderEditor
        open={!!editor}
        order={editor?.order ?? null}
        onClose={() => setEditor(null)}
        onSaved={(o) => {
          setEditor(null)
          setOpen(o.id)
          void page.reload()
        }}
      />
    </div>
  )
}
