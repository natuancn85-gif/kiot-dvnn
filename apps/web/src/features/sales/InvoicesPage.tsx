/**
 * Hóa đơn (S13, 04 C2): danh sách lọc thời gian / trạng thái / tìm; chi tiết (dòng, thu khác, phiếu thu, bản sửa),
 * Hủy (QĐ-11 = B, có lý do, hủy kèm / giữ phiếu thu), Trả hàng, In lại (mẫu in của chi nhánh — S16).
 * Vòng 5 (đối chiếu KiotViet): lọc người bán / người tạo / kênh bán / phương thức / trả hàng, mặc định Tháng này, dòng tổng,
 * cột Mã trả hàng; chi tiết sửa người bán / kênh bán / ghi chú rồi Lưu; Sửa hóa đơn / Sao chép mở giỏ ở máy bán.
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
  MultiSelect,
  PageHeader,
  formatDateTime,
  formatMoney,
  formatQty,
  downloadText,
  errorText,
  invoicePrintData,
  multiParam,
  toCsv,
  useToast,
} from '@kiot/ui'
import { BranchPicker } from '../../lib/BranchPicker'
import { api } from '../../lib/api'
import { openPos, usePosUrl } from '../../lib/pos-link'
import { PrintButton } from '../../lib/print'
import { InfoGrid, useBranchName } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { usePriceBookOptions } from '../../lib/filter-options'
import { INVOICE_STATUS, type InvoiceDetail, type InvoiceListItem, METHOD } from './types'
import { ChangeTimeButton } from '../platform/ChangeTimeButton'
import { DOC_CANCEL } from '../../lib/doc-cancel'

type Opt = { id: string; name: string }
/** Danh sách người bán + kênh bán của chi nhánh (cho bộ lọc và ô sửa trong chi tiết). */
function useLookups(branchId: string | null) {
  const [sellers, setSellers] = useState<Opt[]>([])
  const [channels, setChannels] = useState<Opt[]>([])
  useEffect(() => {
    void api
      .get<Opt[]>('/api/v1/sales/sellers')
      .then(setSellers)
      .catch(() => setSellers([]))
    void api
      .get<Opt[]>('/api/v1/sales/sale-channels')
      .then(setChannels)
      .catch(() => setChannels([]))
  }, [branchId])
  return { sellers, channels }
}

/** KV-027: người bán / kênh bán / ghi chú sửa ngay trong chi tiết (không đổi tiền, không ghi sổ lại). */
function InfoEditor({ d, onSaved }: { d: InvoiceDetail; onSaved: (x: InvoiceDetail) => void }) {
  const s = useSession()
  const toast = useToast()
  const { sellers, channels } = useLookups(s.branchId)
  const [soldBy, setSoldBy] = useState(d.soldBy)
  const [channel, setChannel] = useState(d.saleChannelId ?? '')
  const [note, setNote] = useState(d.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<unknown>(null)
  useEffect(() => {
    setSoldBy(d.soldBy)
    setChannel(d.saleChannelId ?? '')
    setNote(d.note ?? '')
  }, [d])
  const canEdit = d.status === 'COMPLETED' && s.can('sales.invoice.update_info')
  const canSeller = canEdit && s.can('sales.seller.change')
  const dirty = soldBy !== d.soldBy || channel !== (d.saleChannelId ?? '') || note !== (d.note ?? '')
  const sellerOpts = sellers.some((x) => x.id === d.soldBy)
    ? sellers
    : [{ id: d.soldBy, name: d.soldByName ?? '—' }, ...sellers]
  const channelOpts =
    d.saleChannelId && !channels.some((x) => x.id === d.saleChannelId)
      ? [{ id: d.saleChannelId, name: d.saleChannelName ?? '—' }, ...channels]
      : channels
  return (
    <div className="k-inv-info">
      <ErrorBanner error={err} />
      <label>
        <span>Người bán</span>
        <select
          className="k-select"
          aria-label="Người bán"
          value={soldBy}
          disabled={!canSeller}
          onChange={(e) => setSoldBy(e.target.value)}
        >
          {sellerOpts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Kênh bán</span>
        <select
          className="k-select"
          aria-label="Kênh bán"
          value={channel}
          disabled={!canEdit}
          onChange={(e) => setChannel(e.target.value)}
        >
          <option value="">— Không chọn —</option>
          {channelOpts.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label className="k-inv-info__note">
        <span>Ghi chú</span>
        <textarea
          className="k-input"
          aria-label="Ghi chú hóa đơn"
          rows={2}
          value={note}
          disabled={!canEdit}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {canEdit && (
        <Button
          disabled={!dirty || busy}
          onClick={async () => {
            setBusy(true)
            setErr(null)
            try {
              const x = await api.put<InvoiceDetail>(`/api/v1/sales/invoices/${d.id}/info`, {
                ...(soldBy !== d.soldBy ? { soldBy } : {}),
                saleChannelId: channel || null,
                note: note.trim() || null,
              })
              toast.success('Đã lưu thông tin hóa đơn')
              onSaved(x)
            } catch (e) {
              setErr(e)
            } finally {
              setBusy(false)
            }
          }}
        >
          Lưu
        </Button>
      )}
    </div>
  )
}

const SOURCE: Record<string, string> = {
  pos: 'Máy bán hàng',
  web: 'Trang quản lý',
  offline: 'Máy bán (lúc mất mạng)',
  api: 'Kết nối ngoài',
  import: 'Nhập từ file',
}
const E_INVOICE: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PROCESSING: 'Đang phát hành',
  ISSUED: 'Đã phát hành',
  SENT: 'Đã gửi cơ quan thuế',
  ACCEPTED: 'Đã được cấp mã',
  REJECTED: 'Bị từ chối',
  ERROR: 'Lỗi phát hành',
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
  const posUrl = usePosUrl()
  const branchName = useBranchName()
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
  const liveReturns = d ? d.returns.filter((r) => r.status !== 'CANCELLED').length : 0
  return (
    <Modal open wide title={d ? `Hóa đơn ${d.code}` : 'Hóa đơn'} onClose={onClose}>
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
                    {INVOICE_STATUS[d.status] ?? d.status}
                  </Badge>
                ),
              },
              {
                label: 'Khách hàng',
                value: d.customer ? `${d.customer.code} — ${d.customer.name}` : 'Khách lẻ',
              },
              { label: 'Điện thoại', value: d.customer?.phone },
              { label: 'Chi nhánh', value: branchName(d.branchId) },
              { label: 'Nguồn', value: SOURCE[d.source] ?? d.source },
              { label: 'Người bán', value: d.soldByName },
              { label: 'Người tạo', value: d.cashierName },
              { label: 'Kênh bán', value: d.saleChannelName },
              d.taxMode !== 'NONE' && {
                label: 'Thuế GTGT',
                value: d.taxMode === 'INCLUSIVE' ? 'Giá đã gồm thuế' : 'Cộng thêm thuế',
              },
              d.promotions.length > 0 && {
                label: 'Khuyến mại',
                value: d.promotions.map((x) => `${x.code} — ${x.name}`).join(', '),
                wide: true,
              },
              d.pointsEarned !== '0' && { label: 'Điểm cộng', value: formatQty(d.pointsEarned) },
              d.pointsUsed !== '0' && { label: 'Điểm đã dùng', value: formatQty(d.pointsUsed) },
              d.eInvoiceStatus !== 'NONE' && {
                label: 'Hóa đơn điện tử',
                value: E_INVOICE[d.eInvoiceStatus] ?? d.eInvoiceStatus,
              },
              d.returns.length > 0 && {
                label: 'Trả hàng',
                value: d.returns
                  .map((r) => (r.status === 'CANCELLED' ? `${r.code} (đã hủy)` : r.code))
                  .join(', '),
                wide: true,
              },
              (d.replaces || d.replacedBy) && {
                label: 'Sửa',
                value: (
                  <>
                    {d.replaces && <>Sửa từ {d.replaces.code}. </>}
                    {d.replacedBy && <>Được thay bằng {d.replacedBy.code}.</>}
                  </>
                ),
                wide: true,
              },
              !!d.cancelReason && {
                label: 'Lý do hủy',
                value: `${d.cancelReason}${d.cancelledAt ? ` — ${formatDateTime(d.cancelledAt)}` : ''}`,
                wide: true,
              },
            ]}
          />
          <InfoEditor
            d={d}
            onSaved={(x) => {
              setD(x)
              onChanged()
            }}
          />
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
                    {l.productName} {l.unitName && <span className="k-muted">({l.unitName})</span>}
                    {l.serials?.length ? (
                      <div className="k-muted" data-serials style={{ fontSize: 12 }}>
                        Serial/IMEI: {l.serials.join(', ')}
                      </div>
                    ) : null}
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
              {d.totals.lineDiscountTotal !== '0' && (
                <tr>
                  <td>Giảm giá trên dòng</td>
                  <td className="k-num">{formatMoney(d.totals.lineDiscountTotal)}</td>
                </tr>
              )}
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
              {d.totals.cashRounding !== '0' && (
                <tr>
                  <td>Làm tròn tiền mặt</td>
                  <td className="k-num">{formatMoney(d.totals.cashRounding)}</td>
                </tr>
              )}
              {d.totals.customerGiven && (
                <tr>
                  <td>Khách đưa / tiền thừa</td>
                  <td className="k-num">
                    {formatMoney(d.totals.customerGiven)} / {formatMoney(d.totals.change)}
                  </td>
                </tr>
              )}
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
            {d.status === 'COMPLETED' && (
              <ChangeTimeButton
                docType="HD"
                docId={d.id}
                code={d.code}
                txnTime={d.txnTime}
                onChanged={() => {
                  onChanged()
                  void load().catch(setErr)
                }}
              />
            )}
            {d.status === 'COMPLETED' && s.can('sales.invoice.cancel') && s.can(DOC_CANCEL) && (
              <Button
                variant="danger"
                disabled={issued}
                title={issued ? 'Đã phát hành HĐĐT — không hủy được' : undefined}
                onClick={() => setCancel(true)}
              >
                Hủy hóa đơn
              </Button>
            )}
            {d.status === 'COMPLETED' && s.can('sales.invoice.update') && s.can(DOC_CANCEL) && (
              <Button
                disabled={issued || liveReturns > 0}
                title={
                  issued
                    ? 'Đã phát hành HĐĐT — không sửa được'
                    : liveReturns > 0
                      ? 'Hóa đơn đã có phiếu trả hàng — hủy phiếu trả trước khi sửa'
                      : 'Mở hóa đơn ở màn hình bán hàng để sửa hàng / tiền (lưu thành mã .01)'
                }
                onClick={() => void openPos(posUrl, s.branchId!, { sua: d.id })}
              >
                Sửa hóa đơn
              </Button>
            )}
            {s.can('sales.invoice.copy') && (
              <Button
                title="Mở giỏ hàng mới ở màn hình bán hàng với cùng khách và hàng (giá theo bảng giá hiện tại)"
                onClick={() => void openPos(posUrl, s.branchId!, { chep: d.id })}
              >
                Sao chép
              </Button>
            )}
            {d.status === 'COMPLETED' && s.can('sales.return.create') && (
              <Button onClick={() => nav(`/returns/new?invoiceId=${d.id}`)}>Trả hàng</Button>
            )}
            {s.can('sales.invoice.reprint') && (
              <PrintButton
                docType="HD"
                label="In lại"
                data={(shop) => invoicePrintData(shop, d, { reprint: true })}
              />
            )}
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

interface InvoiceLineExport {
  invoiceCode: string
  txnTime: string
  status: string
  branchName: string
  customerCode: string | null
  customerName: string
  productCode: string
  productName: string
  unitName: string | null
  qty: string
  unitPrice: string
  lineAmount: string
  discount: string
  netAmount: string
  grossAmount: string
  note: string | null
}

export function InvoicesPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const fromLink = new URLSearchParams(window.location.search).get('q')
  // KV-026: mặc định Tháng này như KiotViet (trước: Hôm nay).
  const [range, setRange] = useState<DateRange>(() => ({
    from: fromLink ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  }))
  // Lọc nhiều điều kiện (như KiotViet): trạng thái đánh dấu nhiều; trống = mọi trạng thái.
  const [status, setStatus] = useState<string[]>(() => (fromLink ? [] : ['COMPLETED']))
  // Mở từ thẻ kho (S14): ?q=<mã chứng từ>.
  const [q, setQ] = useState(() => fromLink ?? '')
  const [returned, setReturned] = useState('')
  const [f, setF] = useState<
    Record<'soldBy' | 'createdBy' | 'saleChannelId' | 'method' | 'priceBookId', string[]>
  >({
    soldBy: [],
    createdBy: [],
    saleChannelId: [],
    method: [],
    priceBookId: [],
  })
  const setFilter = (k: keyof typeof f, v: string[]) => setF((x) => ({ ...x, [k]: v }))
  const { sellers, channels } = useLookups(s.branchId)
  const books = usePriceBookOptions()
  // Vòng 7 (KV-026): chọn nhiều chi nhánh; trống = chi nhánh đang làm.
  const [branchIds, setBranchIds] = useState<string[]>([])
  const multi = branchIds.length > 0 && !(branchIds.length === 1 && branchIds[0] === s.branchId)
  const [open, setOpen] = useState<string | null>(null)
  const toastX = useToast()
  // KV-043: "File chi tiết" — mỗi dòng hàng 1 dòng (nút "Xuất file" của bảng vẫn là file tổng quan).
  const exportLines = async () => {
    try {
      const ids = page.rows.slice(0, 500).map((x) => x.id)
      const r = await api.get<{ items: InvoiceLineExport[] }>('/api/v1/sales/invoices/export-lines', {
        ids: ids.join(','),
        ...(branchIds.length ? { branchIds: branchIds.join(',') } : {}),
      })
      downloadText(
        'hoa-don-chi-tiet.csv',
        toCsv<InvoiceLineExport>(
          [
            { key: 'invoiceCode', title: 'Mã hóa đơn' },
            { key: 'txnTime', title: 'Thời gian', exportValue: (x) => formatDateTime(x.txnTime) },
            { key: 'branchName', title: 'Chi nhánh' },
            { key: 'customerCode', title: 'Mã khách' },
            { key: 'customerName', title: 'Khách hàng' },
            { key: 'productCode', title: 'Mã hàng' },
            { key: 'productName', title: 'Tên hàng' },
            { key: 'unitName', title: 'ĐVT' },
            { key: 'qty', title: 'Số lượng' },
            { key: 'unitPrice', title: 'Đơn giá' },
            { key: 'lineAmount', title: 'Thành tiền' },
            { key: 'discount', title: 'Giảm giá' },
            { key: 'netAmount', title: 'Tiền sau giảm' },
            { key: 'grossAmount', title: 'Tiền hàng (gồm thuế)' },
            {
              key: 'status',
              title: 'Trạng thái',
              exportValue: (x) => (x.status === 'CANCELLED' ? 'Đã hủy' : 'Hoàn thành'),
            },
            { key: 'note', title: 'Ghi chú' },
          ],
          r.items,
        ),
      )
      if (page.rows.length > 500) toastX.error('Chỉ xuất 500 hóa đơn đầu — lọc hẹp hơn để xuất phần còn lại')
    } catch (e) {
      toastX.error(errorText(e))
    }
  }
  const page = usePage<InvoiceListItem>(
    (cursor) =>
      api.get<Page<InvoiceListItem>>('/api/v1/sales/invoices', {
        from: range.from,
        to: range.to,
        status: multiParam(status),
        q,
        ...(returned ? { returned } : {}),
        ...Object.fromEntries(Object.entries(f).flatMap(([k, v]) => (v.length ? [[k, v.join(',')]] : []))),
        ...(branchIds.length ? { branchIds: branchIds.join(',') } : {}),
        cursor,
      }),
    [range.from, range.to, status.join(','), returned, f, q, s.branchId, branchIds.join(',')],
  )
  const sums = page.sums
  return (
    <div className="k-page">
      <PageHeader
        title="Hóa đơn"
        actions={
          s.can('sales.invoice.export') && (
            <Button
              disabled={!page.rows.length}
              title="Mỗi dòng hàng 1 dòng (mã hàng, SL, giá, giảm giá) cho các hóa đơn đang hiện"
              onClick={() => void exportLines()}
            >
              Xuất file chi tiết
            </Button>
          )
        }
      />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
        <BranchPicker value={branchIds} onChange={setBranchIds} testId="invoice-branches" />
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
        exportName={s.can('sales.invoice.export') ? 'hoa-don' : undefined}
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
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'COMPLETED', label: 'Hoàn thành' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <select
              className="k-select"
              aria-label="Trả hàng"
              value={returned}
              onChange={(e) => setReturned(e.target.value)}
            >
              <option value="">Trả hàng: tất cả</option>
              <option value="no">Không trả hàng</option>
              <option value="yes">Có trả hàng</option>
            </select>
            <MultiSelect
              label="Thanh toán"
              options={Object.entries(METHOD).map(([k, v]) => ({ value: k, label: v }))}
              value={f.method}
              onChange={(v) => setFilter('method', v)}
            />
            {sellers.length > 0 && (
              <>
                <MultiSelect
                  label="Người bán"
                  options={sellers.map((x) => ({ value: x.id, label: x.name }))}
                  value={f.soldBy}
                  onChange={(v) => setFilter('soldBy', v)}
                />
                <MultiSelect
                  label="Người tạo"
                  options={sellers.map((x) => ({ value: x.id, label: x.name }))}
                  value={f.createdBy}
                  onChange={(v) => setFilter('createdBy', v)}
                />
              </>
            )}
            {books.length > 1 && (
              <MultiSelect
                label="Bảng giá"
                options={books}
                value={f.priceBookId}
                onChange={(v) => setFilter('priceBookId', v)}
              />
            )}
            {channels.length > 0 && (
              <MultiSelect
                label="Kênh bán"
                options={channels.map((x) => ({ value: x.id, label: x.name }))}
                value={f.saleChannelId}
                onChange={(v) => setFilter('saleChannelId', v)}
              />
            )}
          </>
        }
        total={page.total}
        sums={
          sums && {
            totalGoods: formatMoney(sums.totalGoods ?? '0'),
            discount: formatMoney(sums.discount ?? '0'),
            total: formatMoney(sums.total ?? '0'),
            paid: formatMoney(sums.paid ?? '0'),
            debt: formatMoney(sums.debt ?? '0'),
          }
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
          { key: 'returnCodes', title: 'Mã trả hàng', width: 120, render: (x) => x.returnCodes ?? '' },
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
          ...(multi ? [{ key: 'branchName', title: 'Chi nhánh', width: 140 }] : []),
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
