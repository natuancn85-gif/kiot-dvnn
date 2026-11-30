/**
 * Hóa đơn (S13, 04 C2): danh sách lọc thời gian / trạng thái / tìm; chi tiết (dòng, thu khác, phiếu thu, bản sửa),
 * Hủy (QĐ-11 = B, có lý do, hủy kèm / giữ phiếu thu), Trả hàng, In lại.
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import type { Page } from '@kiot/api-client'
import { businessDate } from '@kiot/domain-core'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  PageHeader,
  formatDateTime,
  formatMoney,
  formatQty,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { INVOICE_STATUS, type InvoiceDetail, type InvoiceListItem, METHOD } from './types'

function printInvoice(d: InvoiceDetail) {
  const w = window.open('', '_blank', 'width=420,height=800')
  if (!w) return
  const esc = (x: string | null | undefined) =>
    String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.code)}</title>
  <style>body{font:12px Arial;width:74mm;margin:0 auto}td{padding:1px 0}.r{text-align:right}table{width:100%}</style></head><body>
  <h3 style="text-align:center">HÓA ĐƠN BÁN HÀNG (IN LẠI)</h3><div>Số: ${esc(d.code)} — ${esc(formatDateTime(d.txnTime))}</div>
  <div>Khách: ${esc(d.customer?.name ?? 'Khách lẻ')}</div><hr><table>
  ${d.lines.map((l) => `<tr><td>${esc(l.productName)}<br>${formatQty(l.qty)} × ${formatMoney(l.unitPrice)}</td><td class="r">${formatMoney(l.grossAmount)}</td></tr>`).join('')}
  </table><hr><table><tr><td><b>Khách cần trả</b></td><td class="r"><b>${formatMoney(d.totals.total)}</b></td></tr>
  <tr><td>Đã trả</td><td class="r">${formatMoney(d.totals.paid)}</td></tr></table><script>window.print()</script></body></html>`)
  w.document.close()
}

function InvoiceDetailModal({
  id,
  onClose,
  onChanged,
}: {
  id: string | null
  onClose: () => void
  onChanged: () => void
}) {
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const [d, setD] = useState<InvoiceDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [withVoucher, setWithVoucher] = useState(true)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () => id && setD(await api.get<InvoiceDetail>(`/api/v1/sales/invoices/${id}`))
  useEffect(() => {
    setD(null)
    setErr(null)
    void load().catch(setErr)
  }, [id])
  if (!id) return null
  const issued = !!d && !['NONE', 'DRAFT', 'ERROR'].includes(d.eInvoiceStatus)
  return (
    <Modal open wide title={d ? `Hóa đơn ${d.code}` : 'Hóa đơn'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <table className="k-table">
            <tbody>
              <tr>
                <th>Thời gian</th>
                <td>{formatDateTime(d.txnTime)}</td>
                <th>Trạng thái</th>
                <td>
                  <Badge tone={d.status === 'COMPLETED' ? 'success' : 'danger'}>
                    {INVOICE_STATUS[d.status] ?? d.status}
                  </Badge>
                </td>
              </tr>
              <tr>
                <th>Khách hàng</th>
                <td>{d.customer ? `${d.customer.code} — ${d.customer.name}` : 'Khách lẻ'}</td>
                <th>Người bán</th>
                <td>{d.soldByName}</td>
              </tr>
              {(d.replaces || d.replacedBy) && (
                <tr>
                  <th>Sửa</th>
                  <td colSpan={3}>
                    {d.replaces && <>Sửa từ {d.replaces.code}. </>}
                    {d.replacedBy && <>Được thay bằng {d.replacedBy.code}.</>}
                  </td>
                </tr>
              )}
              {d.cancelReason && (
                <tr>
                  <th>Lý do hủy</th>
                  <td colSpan={3}>
                    {d.cancelReason} {d.cancelledAt && `— ${formatDateTime(d.cancelledAt)}`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <table className="k-table">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL</th>
                <th className="k-num">Đã trả</th>
                <th className="k-num">Đơn giá</th>
                <th className="k-num">Giảm giá</th>
                <th className="k-num">Thành tiền</th>
                {s.can('cost.view') && <th className="k-num">Giá vốn</th>}
              </tr>
            </thead>
            <tbody>
              {d.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.productCode}</td>
                  <td>
                    {l.productName} <span className="k-muted">({l.unitName})</span>
                    {l.components.length > 0 && (
                      <div className="k-muted">
                        {l.components.map((c) => `${c.name} × ${formatQty(c.qtyBase)}`).join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="k-num">{formatQty(l.qty)}</td>
                  <td className="k-num">{l.qtyReturned !== '0' ? formatQty(l.qtyReturned) : ''}</td>
                  <td className="k-num">{formatMoney(l.unitPrice)}</td>
                  <td className="k-num">{formatMoney(l.lineDiscount)}</td>
                  <td className="k-num">{formatMoney(l.grossAmount)}</td>
                  {s.can('cost.view') && <td className="k-num">{formatMoney(l.unitCost ?? '')}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="k-table k-table--plain" style={{ maxWidth: 380, marginLeft: 'auto' }}>
            <tbody>
              <tr>
                <td>Tổng tiền hàng</td>
                <td className="k-num">{formatMoney(d.totals.totalGoods)}</td>
              </tr>
              <tr>
                <td>Giảm giá hóa đơn</td>
                <td className="k-num">{formatMoney(d.totals.discount)}</td>
              </tr>
              {d.surcharges.map((x) => (
                <tr key={x.name}>
                  <td>{x.name}</td>
                  <td className="k-num">{formatMoney(x.amount)}</td>
                </tr>
              ))}
              {d.taxMode !== 'NONE' && (
                <tr>
                  <td>Thuế GTGT{d.taxMode === 'INCLUSIVE' ? ' (đã gồm)' : ''}</td>
                  <td className="k-num">{formatMoney(d.totals.vatTotal)}</td>
                </tr>
              )}
              <tr>
                <td>
                  <b>Khách cần trả</b>
                </td>
                <td className="k-num">
                  <b>{formatMoney(d.totals.total)}</b>
                </td>
              </tr>
              <tr>
                <td>Khách đã trả</td>
                <td className="k-num">{formatMoney(d.totals.paid)}</td>
              </tr>
              <tr>
                <td>Còn nợ</td>
                <td className="k-num">{formatMoney(d.totals.debt)}</td>
              </tr>
            </tbody>
          </table>
          <h4>Phiếu thu</h4>
          <table className="k-table">
            <tbody>
              {d.vouchers.map((v) => (
                <tr key={v.id}>
                  <td>{v.code}</td>
                  <td>{METHOD[v.method] ?? v.method}</td>
                  <td>{formatDateTime(v.txnTime)}</td>
                  <td className="k-num">{formatMoney(v.isReversal ? `-${v.amount}` : v.amount)}</td>
                  <td>{v.isReversal && <Badge tone="danger">Phiếu đảo</Badge>}</td>
                </tr>
              ))}
              {!d.vouchers.length && (
                <tr>
                  <td className="k-muted">Không có phiếu thu</td>
                </tr>
              )}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
            {d.status === 'COMPLETED' && s.can('sales.invoice.cancel') && (
              <Button
                variant="danger"
                disabled={issued}
                title={issued ? 'Đã phát hành HĐĐT — không hủy được' : undefined}
                onClick={() => setCancel(true)}
              >
                Hủy hóa đơn
              </Button>
            )}
            {d.status === 'COMPLETED' && s.can('sales.return.create') && (
              <Button onClick={() => nav(`/returns/new?invoiceId=${d.id}`)}>Trả hàng</Button>
            )}
            <Button onClick={() => printInvoice(d)}>In lại</Button>
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${d.code}`}
            message="Ghi đảo tại thời điểm hủy — báo cáo ngày bán giữ nguyên, hôm nay ghi số âm (QĐ-11)."
            extra={
              d.customer && d.vouchers.some((v) => !v.isReversal) ? (
                <Checkbox
                  label="Hủy kèm phiếu thu (bỏ chọn: tiền thành khoản có của khách)"
                  checked={withVoucher}
                  onChange={setWithVoucher}
                />
              ) : undefined
            }
            confirmText="Hủy hóa đơn"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              try {
                await api.command(
                  `/api/v1/sales/invoices/${d.id}/cancel`,
                  { reason, cancelLinkedVouchers: d.customer ? withVoucher : true },
                  key,
                )
                toast.success('Đã hủy hóa đơn')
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

export function InvoicesPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>(() => ({
    from: new URLSearchParams(window.location.search).get('q') ? '2020-01-01' : today,
    to: today,
  }))
  const [status, setStatus] = useState(() =>
    new URLSearchParams(window.location.search).get('q') ? '' : 'COMPLETED',
  )
  // Mở từ thẻ kho (S14): ?q=<mã chứng từ>.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [open, setOpen] = useState<string | null>(null)
  const page = usePage<InvoiceListItem>(
    (cursor) =>
      api.get<Page<InvoiceListItem>>('/api/v1/sales/invoices', {
        from: range.from,
        to: range.to,
        status,
        q,
        cursor,
      }),
    [range.from, range.to, status, q, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader title="Hóa đơn" />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="invoices"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="hoa-don"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 260 }}
              placeholder="Tìm mã hóa đơn, khách, SĐT"
              aria-label="Tìm hóa đơn"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="COMPLETED">Hoàn thành</option>
              <option value="CANCELLED">Đã hủy</option>
              <option value="COMPLETED,CANCELLED">Tất cả</option>
            </select>
          </>
        }
        columns={[
          { key: 'code', title: 'Mã hóa đơn', width: 140 },
          {
            key: 'txnTime',
            title: 'Thời gian',
            width: 150,
            render: (x) => formatDateTime(x.txnTime),
            exportValue: (x) => x.txnTime,
          },
          {
            key: 'customer',
            title: 'Khách hàng',
            render: (x) => x.customer?.name ?? 'Khách lẻ',
            exportValue: (x) => x.customer?.name ?? 'Khách lẻ',
          },
          {
            key: 'totalGoods',
            title: 'Tổng tiền hàng',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.totalGoods),
          },
          {
            key: 'discount',
            title: 'Giảm giá',
            align: 'right',
            width: 100,
            render: (x) => formatMoney(x.discount),
          },
          {
            key: 'total',
            title: 'Khách cần trả',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.total),
          },
          {
            key: 'paid',
            title: 'Khách đã trả',
            align: 'right',
            width: 120,
            render: (x) => formatMoney(x.paid),
          },
          { key: 'debt', title: 'Còn nợ', align: 'right', width: 100, render: (x) => formatMoney(x.debt) },
          { key: 'soldByName', title: 'Người bán', width: 130 },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 110,
            render: (x) => (
              <Badge tone={x.status === 'COMPLETED' ? 'success' : 'danger'}>
                {INVOICE_STATUS[x.status] ?? x.status}
              </Badge>
            ),
            exportValue: (x) => INVOICE_STATUS[x.status] ?? x.status,
          },
        ]}
      />
      <InvoiceDetailModal id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
    </div>
  )
}
