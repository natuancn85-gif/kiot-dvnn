/**
 * Chuyển hàng (S15, 03 B5, QĐ-04): danh sách chiều đi / đến (?open=<id> mở chi tiết), ô tổng quan chờ nhận / có báo lệch /
 * quá hạn; chi tiết: Gửi (phiếu tạm), **Nhận hàng** (nhận đúng SL trên phiếu — không có ô sửa SL, không có ô sửa giá),
 * **Báo lệch** (ghi chú bắt buộc), gỡ / đóng báo lệch (ghi cách xử lý + chứng từ liên quan), Hủy (khi Đang chuyển), Sao chép;
 * lập / sửa phiếu: kho chuyển (chi nhánh đang chọn) → chi nhánh + kho nhận. Giá chuyển = giá vốn bên chuyển lúc gửi (chỉ xem).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { Page, PostResultDto, ProductLookupDto, WarehouseDto } from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import {
  MultiSelect,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  PageHeader,
  QtyInput,
  SearchSuggest,
  SelectField,
  StatusBadge,
  Tabs,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  transferPrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { SerialBox } from '../../lib/SerialBox'
import { dt, InfoGrid } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { useBranchSetting } from '../../lib/use-branch-setting'
import { UserMultiSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'

const API = '/api/v1/inventory/transfers'

interface TransferListItem {
  id: string
  code: string
  status: string
  direction: 'out' | 'in'
  txnTime: string
  sentAt: string | null
  receivedAt: string | null
  fromBranchName: string
  fromWarehouseName: string
  toBranchName: string
  toWarehouseName: string
  totalQty: string
  totalValue?: string
  hasDiscrepancy: boolean
  overdue: boolean
  note: string | null
  /** H11 (KV-062) — chỉ có ở danh sách. */
  receivedQty?: string
  itemCount?: number
  createdByName?: string | null
  sentByName?: string | null
  receivedByName?: string | null
}
interface Discrepancy {
  id: string
  status: string
  note: string
  images: string[]
  reportedAt: string
  reportedByName: string | null
  resolvedAt: string | null
  resolvedByName: string | null
  resolutionNote: string | null
  relatedDoc: { type: string; id: string; code: string } | null
}
interface TransferDetail extends TransferListItem {
  updatedAt: string
  fromBranchId: string
  fromWarehouseId: string
  toBranchId: string
  toWarehouseId: string
  createdByName: string | null
  sentByName: string | null
  receivedByName: string | null
  noteReceive: string | null
  relatedDoc: { type: string; id: string; code: string } | null
  cancelReason: string | null
  lines: {
    id: string
    productId: string
    productCode: string
    productName: string
    unitName: string
    qty: string
    note: string | null
    isSerialTracked?: boolean
    serials?: string[] | null
    transferPrice?: string
    value?: string
  }[]
  discrepancies: Discrepancy[]
}
interface Target {
  branchId: string
  branchName: string
  warehouses: { id: string; name: string; isDefault: boolean }[]
}

const statusBadge = (x: { status: string; hasDiscrepancy: boolean; overdue: boolean }) => (
  <>
    <StatusBadge status={x.status} /> {x.hasDiscrepancy && <Badge tone="danger">Có báo lệch</Badge>}{' '}
    {x.overdue && <Badge tone="warning">Quá hạn</Badge>}
  </>
)

function Detail({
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
  const [d, setD] = useState<TransferDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [cancel, setCancel] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [reportNote, setReportNote] = useState('')
  const [resolving, setResolving] = useState<Discrepancy | null>(null)
  const [resolveNote, setResolveNote] = useState('')
  const [resolveDoc, setResolveDoc] = useState('')
  const key = useMemo(() => crypto.randomUUID(), [id, d?.status])
  const load = async () => id && setD(await api.get<TransferDetail>(`${API}/${id}`))
  useEffect(() => {
    setD(null)
    setErr(null)
    void load().catch(setErr)
  }, [id])
  if (!id) return null
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setErr(null)
    try {
      await fn()
      toast.success(ok)
      onChanged()
      await load()
    } catch (e) {
      setErr(e)
    }
  }
  const showCost = s.can('cost.view')
  const open = d?.discrepancies.find((x) => x.status === 'OPEN')
  return (
    <Modal open wide title={d ? `Chuyển hàng ${d.code}` : 'Chuyển hàng'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Ngày tạo phiếu', value: formatDateTime(d.txnTime) },
              { label: 'Trạng thái', value: statusBadge(d) },
              { label: 'Từ chi nhánh', value: `${d.fromBranchName} (${d.fromWarehouseName})` },
              { label: 'Tới chi nhánh', value: `${d.toBranchName} (${d.toWarehouseName})` },
              { label: 'Ngày gửi', value: d.sentAt ? formatDateTime(d.sentAt) : 'Chưa gửi' },
              { label: 'Người gửi', value: d.sentByName },
              { label: 'Ngày nhận', value: dt(d.receivedAt) },
              { label: 'Người nhận', value: d.receivedByName },
              { label: 'Người tạo', value: d.createdByName },
              { label: 'Tổng số lượng', value: formatQty(d.totalQty) },
              { label: 'Chứng từ liên quan', value: d.relatedDoc?.code },
              { label: 'Cập nhật lúc', value: dt(d.updatedAt) },
              { label: 'Ghi chú chuyển', value: d.note, wide: true },
              { label: 'Ghi chú nhận', value: d.noteReceive, wide: true },
              !!d.cancelReason && { label: 'Lý do hủy', value: d.cancelReason, wide: true },
            ]}
          />
          <table className="k-table" aria-label="Hàng chuyển">
            <thead>
              <tr>
                <th>Mã hàng</th>
                <th>Tên hàng</th>
                <th className="k-num">SL chuyển</th>
                {showCost && <th className="k-num">Giá chuyển</th>}
                {showCost && <th className="k-num">Thành tiền</th>}
                <th>Ghi chú</th>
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
                  {showCost && (
                    <td className="k-num">{d.sentAt ? formatMoney(l.transferPrice ?? '') : ''}</td>
                  )}
                  {showCost && <td className="k-num">{d.sentAt ? formatMoney(l.value ?? '') : ''}</td>}
                  <td>{l.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ textAlign: 'right' }}>
            Tổng SL <b>{formatQty(d.totalQty)}</b>
            {showCost && d.sentAt && (
              <>
                {' '}
                · Tổng giá trị <b>{formatMoney(d.totalValue ?? '')}</b>
              </>
            )}
          </p>
          {d.discrepancies.length > 0 && (
            <div aria-label="Báo lệch">
              <b>Báo lệch</b>
              {d.discrepancies.map((x) => (
                <div key={x.id} className="k-card" style={{ margin: '6px 0' }}>
                  <Badge tone={x.status === 'OPEN' ? 'danger' : 'success'}>
                    {x.status === 'OPEN' ? 'Đang mở' : 'Đã xử lý'}
                  </Badge>{' '}
                  {formatDateTime(x.reportedAt)} · {x.reportedByName}: {x.note}
                  {x.images.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer" style={{ marginLeft: 8 }}>
                      ảnh
                    </a>
                  ))}
                  {x.resolutionNote && (
                    <div className="k-muted">
                      Xử lý: {x.resolutionNote}
                      {x.relatedDoc && ` (${x.relatedDoc.code})`}
                      {x.resolvedByName && ` — ${x.resolvedByName}`}
                    </div>
                  )}
                  {x.status === 'OPEN' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setResolving(x)
                        setResolveNote('')
                        setResolveDoc('')
                      }}
                    >
                      Gỡ / đóng báo lệch
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          {d.status === 'IN_TRANSIT' && d.hasDiscrepancy && d.direction === 'out' && (
            <p className="k-muted">
              Cách xử lý (theo quy trình công ty): Hủy phiếu (hàng về lại) rồi lập phiếu đúng số thực gửi với
              "chứng từ liên quan" = {d.code}; hoặc bên nhận gỡ báo lệch, nhận hàng rồi xuất hủy phần mất (lý
              do "Thiếu khi chuyển hàng").
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <PrintButton docType="CH" data={(shop) => transferPrintData(shop, d)} />
            {d.direction === 'out' && s.can('inventory.transfer.create') && (
              <Button
                onClick={() =>
                  void act(async () => {
                    const r = await api.command<PostResultDto>(`${API}/${d.id}/copy`, {})
                    nav(`/transfers/${r.docId}/edit`)
                  }, 'Đã sao chép')
                }
              >
                Sao chép
              </Button>
            )}
            {d.status === 'DRAFT' && s.can('inventory.transfer.update') && (
              <Button onClick={() => nav(`/transfers/${d.id}/edit`)}>Sửa phiếu tạm</Button>
            )}
            {d.status === 'DRAFT' && s.can('inventory.transfer.create') && (
              <Button
                variant="primary"
                onClick={() => void act(() => api.command(`${API}/${d.id}/complete`, {}, key), 'Đã gửi hàng')}
              >
                Gửi hàng
              </Button>
            )}
            {(d.status === 'DRAFT' || d.status === 'IN_TRANSIT') &&
              d.direction === 'out' &&
              s.can('inventory.transfer.cancel') && (
                <Button variant="danger" onClick={() => setCancel(true)}>
                  Hủy phiếu
                </Button>
              )}
            {d.status === 'IN_TRANSIT' &&
              d.direction === 'in' &&
              s.can('inventory.transfer.receive') &&
              !open && (
                <>
                  <Button
                    onClick={() => {
                      setReporting(true)
                      setReportNote('')
                    }}
                  >
                    Báo lệch
                  </Button>
                  <Button
                    variant="success"
                    onClick={() =>
                      void act(() => api.command(`${API}/${d.id}/receive`, {}, key), 'Đã nhận hàng')
                    }
                  >
                    Nhận hàng
                  </Button>
                </>
              )}
          </div>
          <ConfirmDialog
            open={cancel}
            danger
            requireReason
            title={`Hủy ${d.code}`}
            message={
              d.status === 'DRAFT'
                ? 'Hủy phiếu tạm (chưa ghi sổ).'
                : 'Hàng nhập lại kho chuyển đúng giá trị đã xuất, ghi tại lúc hủy. Báo lệch đang mở tự đóng.'
            }
            confirmText="Hủy phiếu"
            onClose={() => setCancel(false)}
            onConfirm={async (reason) => {
              setCancel(false)
              await act(() => api.command(`${API}/${d.id}/cancel`, { reason }, key), 'Đã hủy phiếu')
            }}
          />
          <Modal
            open={reporting}
            title={`Báo lệch ${d.code}`}
            onClose={() => setReporting(false)}
            footer={
              <>
                <Button onClick={() => setReporting(false)}>Bỏ qua</Button>
                <Button
                  variant="danger"
                  disabled={!reportNote.trim()}
                  onClick={async () => {
                    setReporting(false)
                    await act(
                      () => api.post(`${API}/${d.id}/discrepancies`, { note: reportNote.trim() }),
                      'Đã báo lệch — bên chuyển đã được thông báo',
                    )
                  }}
                >
                  Gửi báo lệch
                </Button>
              </>
            }
          >
            <p>Phiếu vẫn Đang chuyển (chưa nhận). Ghi rõ thiếu / thừa / hỏng hàng gì.</p>
            <TextField label="Ghi chú (bắt buộc)" value={reportNote} onChange={setReportNote} />
          </Modal>
          <Modal
            open={!!resolving}
            title="Gỡ / đóng báo lệch"
            onClose={() => setResolving(null)}
            footer={
              <>
                <Button onClick={() => setResolving(null)}>Bỏ qua</Button>
                <Button
                  variant="primary"
                  disabled={!resolveNote.trim()}
                  onClick={async () => {
                    const x = resolving!
                    setResolving(null)
                    await act(
                      () =>
                        api.post(`${API}/${d.id}/discrepancies/${x.id}/resolve`, {
                          resolutionNote: resolveNote.trim(),
                          relatedDocCode: resolveDoc.trim() || null,
                        }),
                      'Đã đóng báo lệch',
                    )
                  }}
                >
                  Lưu
                </Button>
              </>
            }
          >
            <TextField label="Cách xử lý (bắt buộc)" value={resolveNote} onChange={setResolveNote} />
            <TextField
              label="Chứng từ xử lý (nếu có)"
              placeholder="vd. CH000013, XH000004"
              value={resolveDoc}
              onChange={setResolveDoc}
            />
          </Modal>
        </>
      )}
    </Modal>
  )
}

type Dir = 'all' | 'out' | 'in'

export function TransfersPage() {
  const s = useSession()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [dir, setDir] = useState<Dir>('all')
  // Lọc nhiều điều kiện: trạng thái đánh dấu nhiều (như KiotViet); trống = mọi trạng thái.
  const [status, setStatus] = useState<string[]>([])
  const [q, setQ] = useState(params.get('q') ?? '')
  const [pending, setPending] = useState<{ incoming: number; discrepancy: number; overdue: number } | null>(
    null,
  )
  const open = params.get('open')
  // H11 (KV-062): lọc tình trạng nhận (khớp / có lệch), người tạo, ngày theo ngày chuyển / ngày nhận.
  const [match, setMatch] = useState('')
  const [createdBy, setCreatedBy] = useState<string[]>([])
  const [dateBy, setDateBy] = useState<'sent' | 'received'>('sent')
  const users = useBranchUsers()
  const page = usePage<TransferListItem>(
    (cursor) =>
      api.get<Page<TransferListItem>>(API, {
        direction: dir,
        from: q ? undefined : range.from,
        to: q ? undefined : range.to,
        status: status.join(',') || undefined,
        q,
        ...(match ? { discrepancy: match } : {}),
        ...(createdBy.length ? { createdBy: createdBy.join(',') } : {}),
        ...(dateBy === 'received' ? { dateBy } : {}),
        cursor,
      }),
    [range.from, range.to, dir, status.join(','), q, match, createdBy.join(','), dateBy, s.branchId],
  )
  useEffect(() => {
    void api
      .get<{ incoming: number; discrepancy: number; overdue: number }>(`${API}/pending`)
      .then(setPending)
      .catch(() => {})
  }, [s.branchId, page.rows.length])
  const showCost = s.can('cost.view')
  return (
    <div className="k-page">
      <PageHeader
        title="Chuyển hàng"
        actions={
          s.can('inventory.transfer.create') && (
            <Button variant="primary" onClick={() => nav('/transfers/new')}>
              + Chuyển hàng
            </Button>
          )
        }
      />
      {pending && (pending.incoming > 0 || pending.discrepancy > 0) && (
        <p aria-label="Tổng quan chuyển hàng">
          <Badge tone="info">Chờ nhận: {pending.incoming}</Badge>{' '}
          {pending.discrepancy > 0 && <Badge tone="danger">Có báo lệch: {pending.discrepancy}</Badge>}{' '}
          {pending.overdue > 0 && <Badge tone="warning">Quá hạn: {pending.overdue}</Badge>}
        </p>
      )}
      <Tabs<Dir>
        value={dir}
        onChange={setDir}
        tabs={[
          { key: 'all', label: 'Tất cả' },
          { key: 'out', label: 'Chuyển đi' },
          { key: 'in', label: 'Chuyển đến' },
        ]}
      />
      <div style={{ margin: '12px 0', display: 'flex', gap: 12, alignItems: 'flex-end' }}>
        <select
          className="k-select"
          aria-label="Lọc ngày theo"
          value={dateBy}
          onChange={(e) => setDateBy(e.target.value as 'sent' | 'received')}
        >
          <option value="sent">Theo ngày chuyển</option>
          <option value="received">Theo ngày nhận</option>
        </select>
        <DateRangePicker value={range} onChange={setRange} />
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="transfers"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setParams({ open: x.id })}
        exportName="chuyen-hang"
        toolbar={
          <>
            <input
              className="k-input"
              style={{ width: 240 }}
              placeholder="Tìm mã phiếu, mã / tên hàng"
              aria-label="Tìm phiếu chuyển"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <MultiSelect
              label="Trạng thái"
              options={[
                { value: 'DRAFT', label: 'Phiếu tạm' },
                { value: 'IN_TRANSIT', label: 'Đang chuyển' },
                { value: 'RECEIVED', label: 'Đã nhận' },
                { value: 'CANCELLED', label: 'Đã hủy' },
              ]}
              value={status}
              onChange={setStatus}
            />
            <select
              className="k-select"
              aria-label="Tình trạng nhận hàng"
              value={match}
              onChange={(e) => setMatch(e.target.value)}
            >
              <option value="">Tình trạng nhận: tất cả</option>
              <option value="false">Khớp</option>
              <option value="true">Không khớp (có báo lệch)</option>
            </select>
            <UserMultiSelect label="Người tạo" users={users} value={createdBy} onChange={setCreatedBy} />
          </>
        }
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 130 },
          {
            key: 'txnTime',
            title: 'Ngày chuyển',
            width: 150,
            render: (x) => formatDateTime(x.sentAt ?? x.txnTime),
            exportValue: (x) => x.sentAt ?? x.txnTime,
          },
          {
            key: 'from',
            title: 'Từ',
            render: (x) => `${x.fromBranchName} · ${x.fromWarehouseName}`,
            exportValue: (x) => x.fromBranchName,
          },
          {
            key: 'to',
            title: 'Đến',
            render: (x) => `${x.toBranchName} · ${x.toWarehouseName}`,
            exportValue: (x) => x.toBranchName,
          },
          {
            key: 'receivedAt',
            title: 'Ngày nhận',
            width: 150,
            render: (x) => (x.receivedAt ? formatDateTime(x.receivedAt) : ''),
          },
          {
            key: 'itemCount',
            title: 'Số mặt hàng',
            align: 'right',
            width: 100,
            hidden: true,
            render: (x) => x.itemCount ?? '',
          },
          {
            key: 'totalQty',
            title: 'SL chuyển',
            align: 'right',
            width: 90,
            render: (x) => formatQty(x.totalQty),
          },
          {
            key: 'receivedQty',
            title: 'SL nhận',
            align: 'right',
            width: 90,
            render: (x) => formatQty(x.receivedQty ?? '0'),
          },
          {
            key: 'createdByName',
            title: 'Người tạo',
            width: 120,
            hidden: true,
            render: (x) => x.createdByName ?? '',
          },
          {
            key: 'receivedByName',
            title: 'Người nhận',
            width: 120,
            hidden: true,
            render: (x) => x.receivedByName ?? '',
          },
          ...(showCost
            ? [
                {
                  key: 'totalValue',
                  title: 'Giá trị',
                  align: 'right' as const,
                  width: 120,
                  render: (x: TransferListItem) => (x.sentAt ? formatMoney(x.totalValue ?? '') : ''),
                },
              ]
            : []),
          {
            key: 'status',
            title: 'Trạng thái',
            width: 200,
            render: (x) => statusBadge(x),
            exportValue: (x) => x.status,
          },
        ]}
      />
      <Detail id={open} onClose={() => setParams({})} onChanged={() => void page.reload()} />
    </div>
  )
}

interface ELine {
  key: string
  productId: string
  code: string
  name: string
  unitName: string
  qty: string
  note: string
  /** CR-035: Serial/IMEI. */
  serialTracked?: boolean
  conv?: string
  serials?: string[]
}

export function TransferEditorPage() {
  const { id } = useParams()
  const s = useSession()
  const nav = useNavigate()
  const toast = useToast()
  const serialOn = useBranchSetting<boolean>('serial_tracking_enabled') === true
  const [mine, setMine] = useState<WarehouseDto[]>([])
  const [targets, setTargets] = useState<Target[]>([])
  const [fromWh, setFromWh] = useState('')
  const [toBranch, setToBranch] = useState('')
  const [toWh, setToWh] = useState('')
  const [related, setRelated] = useState('')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<ELine[]>([])
  const [err, setErr] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const key = useMemo(() => crypto.randomUUID(), [])
  /** S21: updatedAt lúc mở phiếu tạm — máy chủ báo khi người khác vừa lưu phiếu (VERSION_CONFLICT). */
  const verRef = useRef<string | null>(null)
  useEffect(() => {
    void api.get<{ items: WarehouseDto[] }>('/api/v1/platform/warehouses').then((r) => {
      const ws = r.items.filter((w) => w.branchId === s.branchId && w.status === 'ACTIVE')
      setMine(ws)
      setFromWh((x) => x || (ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? ''))
    })
    void api
      .get<{ items: Target[] }>(`${API}/targets`)
      .then((r) => setTargets(r.items))
      .catch(setErr)
  }, [s.branchId])
  useEffect(() => {
    if (!id) return
    void api
      .get<TransferDetail>(`${API}/${id}`)
      .then((d) => {
        verRef.current = d.updatedAt
        setFromWh(d.fromWarehouseId)
        setToBranch(d.toBranchId)
        setToWh(d.toWarehouseId)
        setRelated(d.relatedDoc?.code ?? '')
        setNote(d.note ?? '')
        setLines(
          d.lines.map((l) => ({
            key: l.id,
            productId: l.productId,
            code: l.productCode,
            name: l.productName,
            unitName: l.unitName,
            qty: l.qty,
            note: l.note ?? '',
            serialTracked: l.isSerialTracked,
            serials: l.serials ?? undefined,
          })),
        )
      })
      .catch(setErr)
  }, [id])
  const toWarehouses = (targets.find((t) => t.branchId === toBranch)?.warehouses ?? []).filter(
    (w) => w.id !== fromWh,
  )
  const body = () => ({
    fromWarehouseId: fromWh,
    toWarehouseId: toWh,
    relatedDocCode: related.trim() || null,
    note: note || null,
    lines: lines
      .filter((l) => toD(l.qty || '0').gt(0))
      .map((l) => ({
        productId: l.productId,
        qty: l.qty,
        note: l.note || null,
        ...(l.serials?.length ? { serials: l.serials } : {}),
      })),
  })
  const save = async (sendNow: boolean) => {
    setBusy(true)
    setErr(null)
    try {
      let r: PostResultDto
      if (id) {
        const u = await api.put<PostResultDto>(`${API}/${id}`, body(), {
          headers: verRef.current ? { 'If-Match': verRef.current } : {},
        })
        verRef.current = u.updatedAt ?? verRef.current
        r = sendNow
          ? await api.command<PostResultDto>(`${API}/${id}/complete`, {}, key)
          : await api.get<PostResultDto>(`${API}/${id}`)
      } else r = await api.command<PostResultDto>(API, { action: sendNow ? 'send' : 'draft', ...body() }, key)
      toast.success(sendNow ? `Đã gửi hàng ${r.code}` : `Đã lưu tạm ${r.code}`)
      nav(`/transfers?open=${r.docId ?? id}`)
    } catch (e) {
      setErr(e)
    } finally {
      setBusy(false)
    }
  }
  const ok = fromWh && toWh && lines.some((l) => toD(l.qty || '0').gt(0))
  return (
    <div className="k-page">
      <PageHeader
        title={id ? 'Sửa phiếu tạm — Chuyển hàng' : 'Chuyển hàng'}
        actions={<Button onClick={() => nav('/transfers')}>Quay lại</Button>}
      />
      <ErrorBanner error={err} />
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <div style={{ width: 200 }}>
          <SelectField
            label="Kho chuyển"
            value={fromWh}
            onChange={setFromWh}
            options={mine.map((w) => ({ value: w.id, label: w.name }))}
          />
        </div>
        <div style={{ width: 220 }}>
          <SelectField
            label="Chi nhánh nhận"
            value={toBranch}
            placeholder="Chọn chi nhánh nhận"
            onChange={(v) => {
              setToBranch(v)
              const ws = (targets.find((t) => t.branchId === v)?.warehouses ?? []).filter(
                (w) => w.id !== fromWh,
              )
              setToWh(ws.find((w) => w.isDefault)?.id ?? ws[0]?.id ?? '')
            }}
            options={targets.map((t) => ({ value: t.branchId, label: t.branchName }))}
          />
        </div>
        <div style={{ width: 200 }}>
          <SelectField
            label="Kho nhận"
            value={toWh}
            placeholder="Chọn kho nhận"
            onChange={setToWh}
            options={toWarehouses.map((w) => ({ value: w.id, label: w.name }))}
          />
        </div>
        <div style={{ width: 180 }}>
          <TextField
            label="Chứng từ liên quan"
            placeholder="vd. CH000012"
            value={related}
            onChange={setRelated}
          />
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <TextField label="Ghi chú chuyển" value={note} onChange={setNote} />
        </div>
      </div>
      <div style={{ width: 360, marginBottom: 12 }}>
        <SearchSuggest<ProductLookupDto>
          ariaLabel="Tìm hàng chuyển"
          placeholder="Quét mã vạch / tìm mã, tên hàng"
          autoFocus
          load={(q) =>
            api
              .get<{ items: ProductLookupDto[] }>('/api/v1/catalog/lookup', { q })
              .then((r) => r.items.filter((p) => p.type === 'GOODS'))
          }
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
                  key: crypto.randomUUID(),
                  productId: p.id,
                  code: p.code,
                  name: p.fullName,
                  unitName: p.unitName,
                  qty: '1',
                  note: '',
                  serialTracked: p.isSerialTracked,
                  conv: p.conversionValue,
                },
              ]
            })
          }
          itemKey={(p) => p.id}
          renderItem={(p) => (
            <span>
              <b>{p.code}</b> {p.fullName}
            </span>
          )}
        />
      </div>
      <table className="k-table" aria-label="Dòng hàng chuyển">
        <thead>
          <tr>
            <th>Mã hàng</th>
            <th>Tên hàng</th>
            <th>ĐVT</th>
            <th className="k-num">SL chuyển</th>
            <th>Ghi chú</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key}>
              <td>{l.code}</td>
              <td>
                {l.name}
                {serialOn && l.serialTracked && (
                  <SerialBox
                    label={`Serial/IMEI ${l.code}`}
                    serials={l.serials ?? []}
                    onChange={(next) =>
                      setLines((x) =>
                        x.map((y, j) =>
                          j === i
                            ? {
                                ...y,
                                serials: next,
                                ...(next.length && toD(y.conv || '0').eq(1)
                                  ? { qty: String(next.length) }
                                  : {}),
                              }
                            : y,
                        ),
                      )
                    }
                  />
                )}
              </td>
              <td>{l.unitName}</td>
              <td className="k-num">
                <QtyInput
                  aria-label={`SL chuyển ${l.code}`}
                  value={l.qty}
                  onChange={(v) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: v } : y)))}
                  style={{ width: 90 }}
                />
              </td>
              <td>
                <input
                  className="k-input"
                  aria-label={`Ghi chú ${l.code}`}
                  value={l.note}
                  onChange={(e) =>
                    setLines((x) => x.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))
                  }
                />
              </td>
              <td>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setLines((x) => x.filter((_, j) => j !== i))}
                >
                  ✕
                </Button>
              </td>
            </tr>
          ))}
          {!lines.length && (
            <tr>
              <td colSpan={6} className="k-muted">
                Quét hoặc tìm hàng để thêm dòng
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="k-muted">
        Giá chuyển = giá vốn chi nhánh chuyển lúc gửi (không nhập tay). Bên nhận nhận đúng SL trên phiếu.
      </p>
      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
        {/* CR-044 (thử 100 lần — màn hình 6): nút mờ thì nói rõ còn thiếu gì. */}
        {!ok && (
          <span className="k-muted" data-testid="transfer-hint">
            {!fromWh
              ? 'Chọn kho chuyển'
              : !toWh
                ? 'Chọn chi nhánh / kho nhận'
                : 'Thêm hàng và nhập SL chuyển'}
          </span>
        )}
        <Button disabled={!ok || busy} onClick={() => void save(false)}>
          Lưu tạm
        </Button>
        <Button variant="success" disabled={!ok || busy} onClick={() => void save(true)}>
          Gửi hàng
        </Button>
      </div>
    </div>
  )
}
