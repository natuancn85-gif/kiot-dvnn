/** Danh sách phiếu nhập (S09): lọc thời gian / trạng thái / tìm; chi tiết, hủy có lý do, mở phiếu, sao chép, in. */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import type {
  Page,
  PostResultDto,
  PurchaseReceiptDto,
  PurchaseReceiptListItemDto,
  ReceiptVersionsDto,
} from '@kiot/api-client'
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
  StatusBadge,
  Tabs,
  formatDateTime,
  formatMoney,
  formatQty,
  purchasePrintData,
  useToast,
} from '@kiot/ui'
import { businessDate } from '@kiot/domain-core'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'
import { CostTypesDialog } from './CostTypesDialog'
import { ChangeTimeButton } from '../platform/ChangeTimeButton'

const STATUS_TEXT: Record<string, string> = {
  DRAFT: 'Phiếu tạm',
  COMPLETED: 'Đã nhập hàng',
  CANCELLED: 'Đã hủy',
}

function ReceiptDetail({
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
  const [r, setR] = useState<PurchaseReceiptDto | null>(null)
  const [tab, setTab] = useState<'lines' | 'payments' | 'versions'>('lines')
  const [versions, setVersions] = useState<ReceiptVersionsDto | null>(null)
  const [cancel, setCancel] = useState(false)
  const [withVoucher, setWithVoucher] = useState(true)
  const [err, setErr] = useState<unknown>(null)
  const key = useMemo(() => crypto.randomUUID(), [cancel, id])
  const load = async () =>
    id && setR(await api.get<PurchaseReceiptDto>(`/api/v1/purchasing/purchase-receipts/${id}`))
  useEffect(() => {
    setErr(null)
    setR(null)
    setTab('lines')
    setVersions(null)
    void load().catch(setErr)
  }, [id])
  useEffect(() => {
    if (tab === 'versions' && id)
      void api
        .get<ReceiptVersionsDto>(`/api/v1/purchasing/purchase-receipts/${id}/versions`)
        .then(setVersions)
        .catch(setErr)
  }, [tab, id])
  if (!id) return null
  const showCost = s.can('cost.view')
  return (
    <Modal
      open
      wide
      title={r ? `${r.code}${r.versionNo > 1 ? ` (phiên bản ${r.versionNo})` : ''}` : 'Phiếu nhập'}
      onClose={onClose}
    >
      <ErrorBanner error={err} />
      {r && (
        <>
          <table className="k-table">
            <tbody>
              <tr>
                <th>Thời gian</th>
                <td>{formatDateTime(r.txnTime)}</td>
                <th>Trạng thái</th>
                <td>
                  <Badge
                    tone={r.status === 'COMPLETED' ? 'success' : r.status === 'DRAFT' ? 'warning' : 'danger'}
                  >
                    {STATUS_TEXT[r.status]}
                  </Badge>
                </td>
              </tr>
              <tr>
                <th>Nhà cung cấp</th>
                <td>{r.supplier ? `${r.supplier.code} — ${r.supplier.name}` : '—'}</td>
                <th>Kho nhập</th>
                <td>{r.warehouseName}</td>
              </tr>
              <tr>
                <th>Người tạo</th>
                <td>{r.createdByName}</td>
                <th>Người nhập</th>
                <td>{r.receivedByName}</td>
              </tr>
              <tr>
                <th>Số hóa đơn đầu vào</th>
                <td>{r.supplierInvoiceNo}</td>
                <th>Ghi chú</th>
                <td>{r.note}</td>
              </tr>
              {r.cancelReason && (
                <tr>
                  <th>Lý do hủy</th>
                  <td colSpan={3}>
                    {r.cancelReason} — {r.cancelledByName} {r.cancelledAt && formatDateTime(r.cancelledAt)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'lines', label: 'Hàng hóa' },
              { key: 'payments', label: 'Lịch sử thanh toán' },
              { key: 'versions', label: 'Phiên bản' },
            ]}
          />
          {tab === 'lines' && (
            <>
              <table className="k-table">
                <thead>
                  <tr>
                    <th>Mã hàng</th>
                    <th>Tên hàng</th>
                    <th className="k-num">SL</th>
                    <th className="k-num">Đơn giá</th>
                    <th className="k-num">Giảm giá</th>
                    <th className="k-num">Thành tiền</th>
                    {showCost && <th className="k-num">Giá nhập / ĐV cơ bản</th>}
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.productCode}</td>
                      <td>
                        {l.productName} <span className="k-muted">({l.unitName})</span>
                        {l.serials?.length ? (
                          <div className="k-muted" data-serials style={{ fontSize: 12 }}>
                            Serial/IMEI: {l.serials.join(', ')}
                          </div>
                        ) : null}
                        {l.note && (
                          <div className="k-muted" style={{ fontSize: 12, fontStyle: 'italic' }}>
                            {l.note}
                          </div>
                        )}
                      </td>
                      <td className="k-num">{formatQty(l.qty)}</td>
                      <td className="k-num">{formatMoney(l.unitPrice)}</td>
                      <td className="k-num">{formatMoney(l.lineDiscount)}</td>
                      <td className="k-num">{formatMoney(l.lineAmount)}</td>
                      {showCost && <td className="k-num">{formatMoney(l.unitCostIn ?? '')}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="k-table k-table--plain" style={{ maxWidth: 380, marginLeft: 'auto' }}>
                <tbody>
                  <tr>
                    <td>Tổng tiền hàng</td>
                    <td className="k-num">{formatMoney(r.totals.totalGoods)}</td>
                  </tr>
                  <tr>
                    <td>Giảm giá</td>
                    <td className="k-num">{formatMoney(r.totals.discount)}</td>
                  </tr>
                  {r.costs.map((c) => (
                    <tr key={c.costTypeId}>
                      <td>
                        {c.name} {!c.isSupplierExpense && <span className="k-muted">(bên khác)</span>}
                      </td>
                      <td className="k-num">{formatMoney(c.value)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <b>Cần trả NCC</b>
                    </td>
                    <td className="k-num">
                      <b>{formatMoney(r.totals.totalPayable)}</b>
                    </td>
                  </tr>
                  <tr>
                    <td>Đã trả NCC</td>
                    <td className="k-num">{formatMoney(r.totals.paid)}</td>
                  </tr>
                  <tr>
                    <td>Tính vào công nợ</td>
                    <td className="k-num">{formatMoney(r.totals.debt)}</td>
                  </tr>
                </tbody>
              </table>
            </>
          )}
          {tab === 'payments' && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Thời gian</th>
                  <th className="k-num">Số tiền</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {r.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{p.code}</td>
                    <td>{formatDateTime(p.txnTime)}</td>
                    <td className="k-num">{formatMoney(p.isReversal ? `-${p.amount}` : p.amount)}</td>
                    <td>
                      {p.isReversal ? (
                        <Badge tone="danger">Phiếu đảo</Badge>
                      ) : (
                        <StatusBadge status={p.status} />
                      )}
                    </td>
                  </tr>
                ))}
                {!r.payments.length && (
                  <tr>
                    <td colSpan={4} className="k-muted">
                      Chưa trả tiền khi nhập — trả nợ ở màn hình Nhà cung cấp.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {tab === 'versions' && versions && (
            <table className="k-table">
              <thead>
                <tr>
                  <th>Phiên bản</th>
                  <th>Ghi lúc</th>
                  <th>Thay bằng bản mới lúc</th>
                  <th>Người sửa</th>
                  <th className="k-num">Cần trả NCC</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <b>{versions.current}</b> (hiện tại)
                  </td>
                  <td>{formatDateTime(r.txnTime)}</td>
                  <td />
                  <td />
                  <td className="k-num">{formatMoney(r.totals.totalPayable)}</td>
                </tr>
                {versions.items.map((v) => (
                  <tr key={v.versionNo}>
                    <td>{v.versionNo}</td>
                    <td>{formatDateTime(v.txnTime)}</td>
                    <td>{formatDateTime(v.replacedAt)}</td>
                    <td>{v.replacedByName}</td>
                    <td className="k-num">{formatMoney(v.totalPayable)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div
            style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12, flexWrap: 'wrap' }}
          >
            {r.status === 'COMPLETED' && (
              <ChangeTimeButton
                docType="PN"
                docId={r.id}
                code={r.code}
                txnTime={r.txnTime}
                onChanged={() => {
                  onChanged()
                  void load().catch(setErr)
                }}
              />
            )}
            {r.status !== 'CANCELLED' && s.can('purchasing.receipt.cancel') && (
              <Button variant="danger" onClick={() => setCancel(true)}>
                Hủy phiếu
              </Button>
            )}
            {s.can('purchasing.receipt.create') && (
              <Button
                onClick={async () => {
                  try {
                    const c = await api.command<PostResultDto>(
                      `/api/v1/purchasing/purchase-receipts/${r.id}/copy`,
                      {},
                    )
                    toast.success(`Đã sao chép thành phiếu tạm ${c.code}`)
                    nav(`/purchase-receipts/${c.docId}/edit`)
                  } catch (e) {
                    setErr(e)
                  }
                }}
              >
                Sao chép
              </Button>
            )}
            {r.status !== 'DRAFT' && <PrintButton docType="PN" data={(shop) => purchasePrintData(shop, r)} />}
            {r.status === 'COMPLETED' && s.can('purchasing.return.create') && (
              <Button onClick={() => nav(`/purchase-returns/new?receiptId=${r.id}`)}>Trả hàng nhập</Button>
            )}
            {r.status === 'DRAFT' && s.can('purchasing.receipt.create') && (
              <Button variant="primary" onClick={() => nav(`/purchase-receipts/${r.id}/edit`)}>
                Sửa / hoàn thành
              </Button>
            )}
            {r.status === 'COMPLETED' && s.can('purchasing.receipt.update') && (
              <Button variant="primary" onClick={() => nav(`/purchase-receipts/${r.id}/edit`)}>
                Mở phiếu
              </Button>
            )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${r.code}`}
            message={
              r.status === 'DRAFT'
                ? 'Phiếu tạm chưa ghi sổ — chỉ đổi trạng thái.'
                : 'Ghi đảo tại thời điểm hủy (ngày nhập giữ nguyên). Không hủy được nếu tồn hiện tại không đủ — dùng Trả hàng nhập.'
            }
            extra={
              r.status === 'COMPLETED' && r.payments.some((p) => !p.isReversal) ? (
                <Checkbox
                  label="Hủy kèm phiếu chi đã trả NCC"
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
                  `/api/v1/purchasing/purchase-receipts/${r.id}/cancel`,
                  { reason, cancelLinkedVouchers: withVoucher },
                  key,
                )
                toast.success('Đã hủy phiếu')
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

export function PurchaseReceiptsPage() {
  const s = useSession()
  const nav = useNavigate()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>(() => ({
    from: new URLSearchParams(window.location.search).get('q') ? '2020-01-01' : today.slice(0, 8) + '01',
    to: today,
  }))
  const [status, setStatus] = useState('DRAFT,COMPLETED')
  // Mở từ thẻ kho (S14): ?q=<mã chứng từ>.
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') ?? '')
  const [open, setOpen] = useState<string | null>(null)
  const [costTypes, setCostTypes] = useState(false)
  // Vòng 6 (KV-034): lọc người tạo, người nhập, số hóa đơn đầu vào.
  const [createdBy, setCreatedBy] = useState('')
  const [receivedBy, setReceivedBy] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [users, setUsers] = useState<{ id: string; displayName: string }[]>([])
  useEffect(() => {
    void api
      .get<{ items: { id: string; displayName: string }[] }>('/api/v1/inventory/branch-users')
      .then((r) => setUsers(r.items))
      .catch(() => setUsers([]))
  }, [s.branchId])
  const page = usePage<PurchaseReceiptListItemDto>(
    (cursor) =>
      api.get<Page<PurchaseReceiptListItemDto>>('/api/v1/purchasing/purchase-receipts', {
        from: range.from,
        to: range.to,
        status,
        q,
        ...(createdBy ? { createdBy } : {}),
        ...(receivedBy ? { receivedBy } : {}),
        ...(invoiceNo.trim() ? { supplierInvoiceNo: invoiceNo.trim() } : {}),
        cursor,
      }),
    [range.from, range.to, status, q, createdBy, receivedBy, invoiceNo, s.branchId],
  )
  const sums = page.sums
  return (
    <div className="k-page">
      <PageHeader
        title="Phiếu nhập hàng"
        actions={
          <>
            {s.can('purchasing.cost_type.manage') && (
              <Button onClick={() => setCostTypes(true)}>Chi phí nhập</Button>
            )}
            {s.can('purchasing.receipt.create') && (
              <Button variant="primary" onClick={() => nav('/purchase-receipts/new')}>
                + Nhập hàng
              </Button>
            )}
          </>
        }
      />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="purchase-receipts"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="phieu-nhap"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 280 }}
              placeholder="Tìm mã phiếu, NCC, mã / tên hàng"
              aria-label="Tìm phiếu nhập"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="DRAFT,COMPLETED">Phiếu tạm + đã nhập</option>
              <option value="DRAFT">Phiếu tạm</option>
              <option value="COMPLETED">Đã nhập hàng</option>
              <option value="CANCELLED">Đã hủy</option>
              <option value="DRAFT,COMPLETED,CANCELLED">Tất cả</option>
            </select>
            <select
              className="k-select"
              aria-label="Người tạo"
              value={createdBy}
              onChange={(e) => setCreatedBy(e.target.value)}
            >
              <option value="">Người tạo: tất cả</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
            <select
              className="k-select"
              aria-label="Người nhập"
              value={receivedBy}
              onChange={(e) => setReceivedBy(e.target.value)}
            >
              <option value="">Người nhập: tất cả</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
            <input
              className="k-input"
              style={{ width: 170 }}
              placeholder="Số hóa đơn đầu vào"
              aria-label="Số hóa đơn đầu vào"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
            />
          </>
        }
        total={page.total}
        sums={
          sums && {
            totalPayable: formatMoney(sums.totalPayable ?? '0'),
            paid: formatMoney(sums.paid ?? '0'),
          }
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
          {
            key: 'supplier',
            title: 'Nhà cung cấp',
            render: (x) => x.supplier?.name ?? '—',
            exportValue: (x) => x.supplier?.name ?? '',
          },
          {
            key: 'supplierInvoiceNo',
            title: 'Số HĐ đầu vào',
            width: 130,
            render: (x) => x.supplierInvoiceNo ?? '',
          },
          { key: 'warehouseName', title: 'Kho', width: 140 },
          {
            key: 'totalPayable',
            title: 'Cần trả NCC',
            align: 'right',
            width: 130,
            render: (x) => formatMoney(x.totalPayable),
          },
          { key: 'paid', title: 'Đã trả', align: 'right', width: 120, render: (x) => formatMoney(x.paid) },
          {
            key: 'status',
            title: 'Trạng thái',
            width: 130,
            render: (x) => (
              <Badge
                tone={x.status === 'COMPLETED' ? 'success' : x.status === 'DRAFT' ? 'warning' : 'danger'}
              >
                {STATUS_TEXT[x.status]}
              </Badge>
            ),
            exportValue: (x) => STATUS_TEXT[x.status] ?? x.status,
          },
        ]}
      />
      <ReceiptDetail id={open} onClose={() => setOpen(null)} onChanged={() => void page.reload()} />
      <CostTypesDialog open={costTypes} onClose={() => setCostTypes(false)} />
    </div>
  )
}
