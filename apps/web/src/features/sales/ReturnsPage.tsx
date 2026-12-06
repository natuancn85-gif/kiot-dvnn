/**
 * Trả hàng (S13, 04 C3): danh sách phiếu trả; chi tiết; hủy (QĐ-11 = B); lập phiếu trả theo hóa đơn / trả nhanh
 * (tiền hoàn theo đơn giá thực thu, lần cuối dồn số dư — máy chủ tính, màn hình chỉ hiện).
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import type { FundDto, Page, PostResultDto, ProductLookupDto } from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import {
  MultiSelect,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  MoneyInput,
  PageHeader,
  PriceInput,
  QtyInput,
  SearchSuggest,
  formatDateTime,
  formatMoney,
  formatQty,
  returnPrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { InfoGrid, useBranchName } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { useChannelOptions } from '../../lib/filter-options'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import {
  type InvoiceListItem,
  METHOD,
  RETURN_TYPE,
  type ReturnDetail,
  type ReturnListItem,
  type ReturnQuote,
  type Returnable,
} from './types'
import { ChangeTimeButton } from '../platform/ChangeTimeButton'
import { DOC_CANCEL } from '../../lib/doc-cancel'

function ReturnDetailModal({
  id,
  onClose,
  onChanged,
}: {
  id: string | null
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const toast = useToast()
  const branchName = useBranchName()
  const [d, setD] = useState<ReturnDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [withVoucher, setWithVoucher] = useState(true)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () => id && setD(await api.get<ReturnDetail>(`/api/v1/sales/returns/${id}`))
  useEffect(() => {
    setD(null)
    setErr(null)
    void load().catch(setErr)
  }, [id])
  if (!id) return null
  return (
    <Modal open wide title={d ? `Phiếu trả ${d.code}` : 'Phiếu trả'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Thời gian', value: formatDateTime(d.txnTime) },
              {
                label: 'Trạng thái',
                value: (
                  <Badge tone={d.status === 'COMPLETED' ? 'success' : 'danger'}>
                    {d.status === 'COMPLETED' ? 'Đã trả' : 'Đã hủy'}
                  </Badge>
                ),
              },
              { label: 'Loại trả', value: RETURN_TYPE[d.type] ?? d.type },
              {
                label: 'Khách hàng',
                value: d.customer ? `${d.customer.code} — ${d.customer.name}` : 'Khách lẻ',
              },
              { label: 'Hóa đơn gốc', value: d.invoice?.code },
              { label: 'Hóa đơn đổi', value: d.exchangeInvoice?.code },
              { label: 'Chi nhánh', value: branchName(d.branchId) },
              { label: 'Người nhận trả', value: d.receivedByName },
              { label: 'Người tạo', value: d.createdByName },
              { label: 'Ghi chú', value: d.note, wide: true },
              !!d.cancelReason && {
                label: 'Lý do hủy',
                value: `${d.cancelReason}${d.cancelledAt ? ` — ${formatDateTime(d.cancelledAt)}` : ''}`,
                wide: true,
              },
            ]}
          />
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL trả</th>
                <th className="k-num">Giá trả</th>
                <th className="k-num">Tiền hoàn</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.productCode}</td>
                  <td>
                    {l.productName} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                    {l.serials?.length ? (
                      <div className="k-muted" data-serials style={{ fontSize: 12 }}>
                        Serial/IMEI: {l.serials.join(', ')}
                      </div>
                    ) : null}
                  </td>
                  <td className="k-num">{formatQty(l.qty)}</td>
                  <td className="k-num">{formatMoney(l.unitPrice)}</td>
                  <td className="k-num">{formatMoney(l.refundGross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="k-table k-table--plain" style={{ maxWidth: 380, marginLeft: 'auto' }}>
            <tbody>
              <tr>
                <td>Tiền hàng trả</td>
                <td className="k-num">{formatMoney(d.totals.totalReturn)}</td>
              </tr>
              <tr>
                <td>Phí trả hàng</td>
                <td className="k-num">{formatMoney(d.totals.returnFee)}</td>
              </tr>
              {d.totals.discount !== '0' && (
                <tr>
                  <td>Giảm giá phiếu trả</td>
                  <td className="k-num">{formatMoney(d.totals.discount)}</td>
                </tr>
              )}
              {d.totals.surchargeRefund !== '0' && (
                <tr>
                  <td>Hoàn thu khác</td>
                  <td className="k-num">{formatMoney(d.totals.surchargeRefund)}</td>
                </tr>
              )}
              <tr>
                <td>Đã hoàn khách</td>
                <td className="k-num">{formatMoney(d.totals.refundAmount)}</td>
              </tr>
              {d.totals.debtChange !== '0' && (
                <tr>
                  <td>Ghi có cho khách</td>
                  <td className="k-num">{formatMoney(toD(d.totals.debtChange).neg().toString())}</td>
                </tr>
              )}
            </tbody>
          </table>
          <table className="k-table">
            <tbody>
              {d.vouchers.map((v) => (
                <tr key={v.id}>
                  <td>{v.code}</td>
                  <td>{METHOD[v.method] ?? v.method}</td>
                  <td>{formatDateTime(v.txnTime)}</td>
                  <td className="k-num">{formatMoney(v.isReversal ? `-${v.amount}` : v.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            {s.can('sales.return.reprint') && (
              <PrintButton docType="TH" data={(shop) => returnPrintData(shop, d)} />
            )}
            {d.status === 'COMPLETED' && (
              <ChangeTimeButton
                docType="TH"
                docId={d.id}
                code={d.code}
                txnTime={d.txnTime}
                onChanged={() => {
                  onChanged()
                  void load().catch(setErr)
                }}
              />
            )}
            {d.status === 'COMPLETED' && s.can('sales.return.cancel') && s.can(DOC_CANCEL) && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu trả
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${d.code}`}
            message="Ghi đảo tại lúc hủy: hàng trả bị trừ lại khỏi kho (chặn nếu tồn không đủ), đảo công nợ."
            extra={
              d.customer && d.vouchers.length ? (
                <Checkbox
                  label="Hủy kèm phiếu chi hoàn tiền"
                  checked={withVoucher}
                  onChange={setWithVoucher}
                />
              ) : undefined
            }
            confirmText="Hủy phiếu"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              try {
                await api.command(
                  `/api/v1/sales/returns/${d.id}/cancel`,
                  { reason, cancelLinkedVouchers: d.customer ? withVoucher : true },
                  key,
                )
                toast.success('Đã hủy phiếu trả')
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

export function ReturnsPage() {
  const s = useSession()
  const nav = useNavigate()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>(() => ({
    from: new URLSearchParams(window.location.search).get('q') ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  }))
  // Mở từ thẻ kho (S14): ?q=<mã chứng từ>.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [open, setOpen] = useState<string | null>(null)
  // H10 (KV-060): lọc trạng thái, loại trả, người tạo, người nhận trả.
  const [status, setStatus] = useState<string[]>([])
  const [type, setType] = useState<string[]>([])
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [receivedBy, setReceivedBy] = useState<string[]>([])
  const users = useBranchUsers()
  const channels = useChannelOptions()
  const [channelIds, setChannelIds] = useState<string[]>([])
  const page = usePage<ReturnListItem>(
    (cursor) =>
      api.get<Page<ReturnListItem>>('/api/v1/sales/returns', {
        from: range.from,
        to: range.to,
        q,
        ...(status.length ? { status: status.join(',') } : {}),
        ...(type.length ? { type: type.join(',') } : {}),
        ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
        ...(receivedBy.length ? { receivedBy: receivedBy.join(',') } : {}),
        ...(channelIds.length ? { saleChannelId: channelIds.join(',') } : {}),
        cursor,
      }),
    [
      range.from,
      range.to,
      q,
      status.join(','),
      type.join(','),
      createdBy.join(','),
      receivedBy.join(','),
      channelIds.join(','),
      s.branchId,
    ],
  )
  return (
    <div className="k-page">
      <PageHeader
        title="Trả hàng"
        actions={
          s.can('sales.return.create') && (
            <Button variant="primary" onClick={() => nav('/returns/new')}>
              + Trả hàng
            </Button>
          )
        }
      />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="returns"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="tra-hang"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
              placeholder="Tìm mã phiếu, mã hóa đơn, khách"
              aria-label="Tìm phiếu trả"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'COMPLETED', label: 'Đã trả' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <MultiSelect
              label="Loại trả hàng"
              options={Object.entries(RETURN_TYPE).map(([k, v]) => ({ value: k, label: v }))}
              value={type}
              onChange={setType}
            />
            <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
            <UserMultiSelect
              label="Người nhận trả"
              users={users}
              value={receivedBy}
              onChange={setReceivedBy}
            />
            {channels.length > 0 && (
              <MultiSelect label="Kênh bán" options={channels} value={channelIds} onChange={setChannelIds} />
            )}
          </>
        }
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 130 },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (x) => formatDateTime(x.txnTime),
            exportValue: (x) => x.txnTime,
          },
          { key: 'type', title: 'Loại', width: 110, render: (x) => RETURN_TYPE[x.type] ?? x.type },
          {
            key: 'invoice',
            title: 'Hóa đơn',
            width: 130,
            render: (x) => x.invoice?.code ?? '',
            exportValue: (x) => x.invoice?.code ?? '',
          },
          {
            key: 'customer',
            title: 'Khách',
            render: (x) => x.customer?.name ?? 'Khách lẻ',
            exportValue: (x) => x.customer?.name ?? '',
          },
          {
            key: 'createdByName',
            title: 'Người tạo',
            width: 130,
            hidden: true,
            render: (x) => x.createdByName ?? '',
          },
          {
            key: 'receivedByName',
            title: 'Người nhận trả',
            width: 130,
            hidden: true,
            render: (x) => x.receivedByName ?? '',
          },
          {
            key: 'totalReturn',
            title: 'Tiền hàng trả',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.totalReturn),
          },
          {
            key: 'discount',
            title: 'Giảm giá',
            align: 'right',
            width: 100,
            hidden: true,
            render: (x) => formatMoney(x.discount ?? '0'),
          },
          {
            key: 'returnFee',
            title: 'Phí trả hàng',
            align: 'right',
            width: 110,
            render: (x) => formatMoney(x.returnFee ?? '0'),
          },
          {
            key: 'payable',
            title: 'Cần trả khách',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.payable ?? x.totalReturn),
          },
          {
            key: 'refundAmount',
            title: 'Đã trả khách',
            align: 'right',
            width: 110,
            render: (x) => formatMoney(x.refundAmount),
          },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 100,
            render: (x) => (
              <Badge tone={x.status === 'COMPLETED' ? 'success' : 'danger'}>
                {x.status === 'COMPLETED' ? 'Đã trả' : 'Đã hủy'}
              </Badge>
            ),
            exportValue: (x) => x.status,
          },
        ]}
      />
      <ReturnDetailModal id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
    </div>
  )
}

interface QuickLine {
  key: string
  product: ProductLookupDto
  qty: string
  price: string
}

/** Lập phiếu trả: chọn hóa đơn (hoặc trả nhanh), nhập SL trả, phí / giảm trừ, tiền hoàn. */
export function ReturnEditorPage() {
  const nav = useNavigate()
  const toast = useToast()
  const s = useSession()
  const [params] = useSearchParams()
  const [invoiceId, setInvoiceId] = useState<string | null>(params.get('invoiceId'))
  const [data, setData] = useState<Returnable | null>(null)
  const [qtys, setQtys] = useState<Record<string, string>>({})
  const [quick, setQuick] = useState<QuickLine[]>([])
  const [fee, setFee] = useState('')
  const [sur, setSur] = useState<Record<string, boolean>>({})
  const [funds, setFunds] = useState<FundDto[]>([])
  const [method, setMethod] = useState<'CASH' | 'BANK_TRANSFER'>('CASH')
  const [fundId, setFundId] = useState('')
  const [refund, setRefund] = useState('')
  const [quote, setQuote] = useState<ReturnQuote | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [invoiceId])
  useEffect(() => {
    void api
      .get<{ items: FundDto[] }>('/api/v1/cashbook/funds')
      .then((r) => setFunds(r.items))
      .catch(() => {})
  }, [s.branchId])
  useEffect(() => {
    setData(null)
    setQtys({})
    if (invoiceId)
      void api.get<Returnable>(`/api/v1/sales/invoices/${invoiceId}/returnable`).then(setData).catch(setErr)
  }, [invoiceId])
  const body = useMemo(() => {
    const lines = data
      ? data.lines
          .filter((l) => toD(qtys[l.invoiceLineId] || '0').gt(0))
          .map((l) => ({ invoiceLineId: l.invoiceLineId, qty: qtys[l.invoiceLineId]! }))
      : quick
          .filter((l) => toD(l.qty || '0').gt(0))
          .map((l) => ({ productId: l.product.id, qty: l.qty, unitPrice: l.price || null }))
    return {
      invoiceId: data?.invoice.id ?? null,
      lines,
      returnFee: fee || null,
      surcharges: data
        ? data.surcharges
            .filter((x) => x.refundable && sur[x.surchargeTypeId])
            .map((x) => ({ surchargeTypeId: x.surchargeTypeId, amount: x.amount }))
        : [],
    }
  }, [data, qtys, quick, fee, sur])
  useEffect(() => {
    setQuote(null)
    if (!body.lines.length) return
    const t = setTimeout(() => {
      api.post<ReturnQuote>('/api/v1/sales/returns/quote', body).then(setQuote).catch(setErr)
    }, 250)
    return () => clearTimeout(t)
  }, [body])
  const payable = quote?.totals.payable ?? '0'
  // CR-057: khách còn nợ → tiền trả hàng trừ nợ trước; mặc định chỉ chi ra phần được chi.
  const maxCash = quote?.maxCashRefund ?? payable
  const customer = data?.invoice.customer ?? null
  const submit = async () => {
    setBusy(true)
    setErr(null)
    try {
      const amount = refund === '' ? maxCash : refund
      const r = await api.command<PostResultDto>(
        '/api/v1/sales/returns',
        {
          ...body,
          refunds: toD(amount).gt(0) ? [{ method, amount, ...(method !== 'CASH' ? { fundId } : {}) }] : [],
        },
        key,
      )
      toast.success(`Đã lập phiếu trả ${r.code}`)
      nav('/returns')
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="k-page">
      <PageHeader title="Trả hàng" actions={<Button onClick={() => nav('/returns')}>Quay lại</Button>} />
      <ErrorBanner error={err} />
      {!data && (
        <div style={{ display: 'flex', gap: 16, marginBottom: 12, alignItems: 'flex-end' }}>
          <div style={{ width: 360 }}>
            <SearchSuggest<InvoiceListItem>
              ariaLabel="Tìm hóa đơn cần trả"
              placeholder="Mã hóa đơn, tên / SĐT khách"
              load={(q) =>
                api
                  .get<Page<InvoiceListItem>>('/api/v1/sales/invoices', {
                    q,
                    status: 'COMPLETED',
                    from: '2000-01-01',
                    limit: 20,
                  })
                  .then((r) => r.items)
              }
              onPick={(x) => setInvoiceId(x.id)}
              itemKey={(x) => x.id}
              renderItem={(x) => (
                <span>
                  <b>{x.code}</b> {formatDateTime(x.txnTime)} · {x.customer?.name ?? 'Khách lẻ'} ·{' '}
                  {formatMoney(x.total)}
                </span>
              )}
            />
          </div>
          <span className="k-muted">hoặc trả nhanh không cần hóa đơn — thêm hàng:</span>
          <div style={{ width: 320 }}>
            <SearchSuggest<ProductLookupDto>
              ariaLabel="Tìm hàng trả nhanh"
              placeholder="Mã / tên / mã vạch"
              load={(q) =>
                api
                  .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
                  .then((r) => r.items.filter((p) => p.type === 'GOODS'))
              }
              onPick={(p) =>
                setQuick((x) => [
                  ...x,
                  { key: crypto.randomUUID(), product: p, qty: '1', price: p.basePrice },
                ])
              }
              itemKey={(p) => p.id}
              renderItem={(p) => (
                <span>
                  <b>{p.code}</b> {p.fullName}
                </span>
              )}
            />
          </div>
        </div>
      )}
      {data && (
        <p>
          Hóa đơn <b>{data.invoice.code}</b> · {formatDateTime(data.invoice.txnTime)} ·{' '}
          {customer?.name ?? 'Khách lẻ'}{' '}
          <Button size="sm" onClick={() => setInvoiceId(null)}>
            Chọn hóa đơn khác
          </Button>
        </p>
      )}
      {data?.warnings.map((w) => (
        <div key={w.code} className="k-alert k-alert--info">
          {w.message}
        </div>
      ))}
      <table className="k-table">
        <thead>
          <tr>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            {data && <th className="k-num">Đã mua</th>}
            {data && <th className="k-num">Còn trả được</th>}
            <th className="k-num">SL trả</th>
            {!data && <th className="k-num">Giá trả</th>}
            <th className="k-num">Tiền hoàn</th>
          </tr>
        </thead>
        <tbody>
          {data?.lines.map((l) => {
            const ql = quote?.lines.find((x) => x.invoiceLineId === l.invoiceLineId)
            return (
              <tr key={l.invoiceLineId}>
                <td>{l.code}</td>
                <td>
                  {l.name} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                </td>
                <td className="k-num">{formatQty(l.qty)}</td>
                <td className="k-num">{formatQty(l.remaining)}</td>
                <td className="k-num">
                  <QtyInput
                    aria-label={`SL trả ${l.code}`}
                    value={qtys[l.invoiceLineId] ?? ''}
                    disabled={l.remaining === '0'}
                    onChange={(v) => setQtys((x) => ({ ...x, [l.invoiceLineId]: v }))}
                    style={{ width: 90 }}
                  />
                </td>
                <td className="k-num">{ql ? formatMoney(ql.refundGross) : ''}</td>
              </tr>
            )
          })}
          {!data &&
            quick.map((l, i) => (
              <tr key={l.key}>
                <td>{l.product.code}</td>
                <td>{l.product.fullName}</td>
                <td className="k-num">
                  <QtyInput
                    aria-label={`SL trả ${l.product.code}`}
                    value={l.qty}
                    onChange={(v) => setQuick((x) => x.map((y, j) => (j === i ? { ...y, qty: v } : y)))}
                    style={{ width: 90 }}
                  />
                </td>
                <td className="k-num">
                  <PriceInput
                    aria-label={`Giá trả ${l.product.code}`}
                    value={l.price}
                    onChange={(v) => setQuick((x) => x.map((y, j) => (j === i ? { ...y, price: v } : y)))}
                    style={{ width: 110 }}
                  />
                </td>
                <td className="k-num">{formatMoney(quote?.lines[i]?.refundGross ?? '')}</td>
              </tr>
            ))}
        </tbody>
      </table>
      {data?.surcharges
        .filter((x) => x.refundable)
        .map((x) => (
          <Checkbox
            key={x.surchargeTypeId}
            label={`Hoàn ${x.name} (${formatMoney(x.amount)})`}
            checked={!!sur[x.surchargeTypeId]}
            onChange={(v) => setSur((y) => ({ ...y, [x.surchargeTypeId]: v }))}
          />
        ))}
      <div style={{ maxWidth: 420, marginLeft: 'auto', display: 'grid', gap: 8 }}>
        <div className="k-row-between">
          <span>Tiền hàng trả</span>
          <b>{formatMoney(quote?.totals.totalReturn ?? '0')}</b>
        </div>
        <div className="k-row-between">
          <span>Phí trả hàng</span>
          <MoneyInput aria-label="Phí trả hàng" value={fee} onChange={setFee} style={{ width: 140 }} />
        </div>
        <div className="k-row-between">
          <span>
            <b>Cần trả khách</b>
          </span>
          <b data-testid="refund-payable">{formatMoney(payable)}</b>
        </div>
        <div className="k-row-between">
          <select
            className="k-select"
            aria-label="Hoàn bằng"
            value={method}
            onChange={(e) => setMethod(e.target.value as 'CASH')}
          >
            <option value="CASH">Tiền mặt</option>
            <option value="BANK_TRANSFER">Chuyển khoản</option>
          </select>
          {method !== 'CASH' && (
            <select
              className="k-select"
              aria-label="Tài khoản"
              value={fundId}
              onChange={(e) => setFundId(e.target.value)}
            >
              <option value="">— tài khoản —</option>
              {funds
                .filter((f) => f.type !== 'CASH')
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
          )}
          <MoneyInput
            aria-label="Tiền hoàn khách"
            value={refund}
            placeholder={formatMoney(maxCash)}
            onChange={setRefund}
            style={{ width: 140 }}
          />
        </div>
        {quote?.warnings?.map((w) => (
          <div key={w.code} className="k-muted" role="alert">
            ⚠ {w.message}
          </div>
        ))}
        {customer && toD(maxCash).lt(payable) && (
          <div className="k-muted">
            Khách đang còn nợ — tiền trả hàng trừ nợ trước, chi ra tối đa {formatMoney(maxCash)}.
          </div>
        )}
        {customer && refund !== '' && toD(refund).lt(payable) && (
          <div className="k-muted">
            Phần chưa hoàn {formatMoney(toD(payable).minus(refund).toString())} ghi có cho khách.
          </div>
        )}
        <Button
          variant="primary"
          disabled={busy || !body.lines.length || !quote}
          onClick={() => void submit()}
        >
          Trả hàng
        </Button>
      </div>
    </div>
  )
}
