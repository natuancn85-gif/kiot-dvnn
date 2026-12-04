/**
 * Bán offline (S19): "Bán âm kho khi đồng bộ" (Mới → Đã bù tồn → Đã xử lý), "Hóa đơn offline cần xem"
 * (giá đổi, sửa giá không quyền, vượt hạn mức nợ, nghi sai giờ máy, gộp khách tạm…) và "Hóa đơn offline lỗi"
 * (dữ liệu hỏng — máy chủ không ghi sổ, quản lý xử lý tay).
 */
import { useState } from 'react'
import type { Page } from '@kiot/api-client'
import {
  Badge,
  Button,
  DataTable,
  ErrorBanner,
  Modal,
  PageHeader,
  TextField,
  formatDateTime,
  formatMoney,
  formatQty,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { useSession } from '../../lib/session'
import { usePage } from '../../lib/use-page'

interface NegativeAlert {
  id: string
  code: string
  status: 'NEW' | 'RECOVERED' | 'RESOLVED'
  invoiceId: string
  invoiceCode: string
  warehouseName: string
  productCode: string
  productName: string
  qtySold: string
  onhandBefore: string
  onhandAfter: string
  onHandNow: string
  soldAt: string
  syncedAt: string
  cashierName: string
  deviceCode: string | null
  resolvedAt: string | null
  resolvedByName: string | null
  resolutionNote: string | null
}
interface OfflineIssue {
  id: string
  kind: 'ERROR' | 'REVIEW' | 'CLOCK_SUSPECT' | 'CUSTOMER_MERGED'
  status: 'OPEN' | 'RESOLVED'
  reasons: string[]
  invoiceId: string | null
  code: string | null
  deviceCode: string
  soldAt: string | null
  txnTime: string | null
  payable: string | null
  cashierName: string | null
  createdAt: string
  resolvedAt: string | null
  resolvedByName: string | null
  note: string | null
}

const NEG_STATUS = {
  NEW: <Badge tone="danger">Mới</Badge>,
  RECOVERED: <Badge tone="warning">Đã bù tồn</Badge>,
  RESOLVED: <Badge tone="success">Đã xử lý</Badge>,
} as const
const KIND: Record<OfflineIssue['kind'], string> = {
  ERROR: 'Lỗi',
  REVIEW: 'Cần xem',
  CLOCK_SUSPECT: 'Nghi sai giờ máy',
  CUSTOMER_MERGED: 'Gộp khách tạm',
}

function ResolveDialog({
  open,
  title,
  onClose,
  onSave,
}: {
  open: boolean
  title: string
  onClose: () => void
  onSave: (note: string) => Promise<void>
}) {
  const [note, setNote] = useState('')
  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Bỏ qua</Button>
          <Button
            variant="primary"
            disabled={!note.trim()}
            onClick={async () => {
              await onSave(note.trim())
              setNote('')
            }}
          >
            Lưu
          </Button>
        </>
      }
    >
      <TextField
        label="Cách xử lý (bắt buộc)"
        placeholder="vd. đã kiểm lại kệ, nhập bổ sung PN000123"
        value={note}
        onChange={setNote}
        autoFocus
      />
    </Modal>
  )
}

export function NegativeAlertsPage() {
  const s = useSession()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [resolving, setResolving] = useState<NegativeAlert | null>(null)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const page = usePage<NegativeAlert>(
    async (cursor) => {
      const r = await api.get<Page<NegativeAlert> & { counts: Record<string, number> }>(
        '/api/v1/inventory/negative-alerts',
        { status, cursor },
      )
      setCounts(r.counts)
      return r
    },
    [status, s.branchId],
  )
  const canResolve = s.can('inventory.negative_alert.resolve')
  return (
    <div className="k-page">
      <PageHeader title="Bán âm kho khi đồng bộ" />
      <ErrorBanner error={page.error} />
      <DataTable
        id="negative-alerts"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        exportName="ban-am-kho"
        toolbar={
          <select
            className="k-select"
            aria-label="Trạng thái"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Mọi trạng thái</option>
            <option value="NEW">Mới ({counts.NEW ?? 0})</option>
            <option value="RECOVERED">Đã bù tồn ({counts.RECOVERED ?? 0})</option>
            <option value="RESOLVED">Đã xử lý ({counts.RESOLVED ?? 0})</option>
          </select>
        }
        columns={[
          { key: 'code', title: 'Mã', width: 100 },
          { key: 'status', title: 'Trạng thái', width: 110, render: (x) => NEG_STATUS[x.status] },
          { key: 'invoiceCode', title: 'Hóa đơn', width: 160 },
          { key: 'productName', title: 'Hàng', render: (x) => `${x.productCode} — ${x.productName}` },
          { key: 'warehouseName', title: 'Kho', width: 120 },
          { key: 'qtySold', title: 'SL bán', align: 'right', width: 80, render: (x) => formatQty(x.qtySold) },
          {
            key: 'onhandAfter',
            title: 'Tồn trước → sau',
            align: 'right',
            width: 130,
            render: (x) => `${formatQty(x.onhandBefore)} → ${formatQty(x.onhandAfter)}`,
          },
          {
            key: 'onHandNow',
            title: 'Tồn hiện tại',
            align: 'right',
            width: 100,
            render: (x) => formatQty(x.onHandNow),
          },
          { key: 'soldAt', title: 'Giờ bán', width: 140, render: (x) => formatDateTime(x.soldAt) },
          { key: 'syncedAt', title: 'Giờ đồng bộ', width: 140, render: (x) => formatDateTime(x.syncedAt) },
          { key: 'cashierName', title: 'Thu ngân', width: 120 },
          {
            key: 'resolutionNote',
            title: 'Xử lý',
            render: (x) =>
              x.status === 'RESOLVED' ? (
                `${x.resolutionNote ?? ''}${x.resolvedByName ? ` (${x.resolvedByName})` : ''}`
              ) : canResolve ? (
                <Button size="sm" onClick={() => setResolving(x)}>
                  Xác nhận đã xử lý
                </Button>
              ) : null,
          },
        ]}
      />
      <p className="k-muted">
        Hóa đơn bán lúc mất mạng luôn được nhận (kể cả làm tồn âm). Có nhập / chuyển / kiểm kho làm tồn ≥ 0 →
        "Đã bù tồn". Quản lý kiểm lại rồi ghi cách xử lý → "Đã xử lý".
      </p>
      <ResolveDialog
        open={!!resolving}
        title={`Xử lý ${resolving?.code ?? ''}`}
        onClose={() => setResolving(null)}
        onSave={async (note) => {
          const x = resolving!
          setResolving(null)
          try {
            await api.post(`/api/v1/inventory/negative-alerts/${x.id}/resolve`, { note })
            toast.success('Đã xử lý cảnh báo')
            await page.reload()
          } catch (e) {
            toast.error(e)
          }
        }}
      />
    </div>
  )
}

export function OfflineIssuesPage({ errors }: { errors?: boolean }) {
  const s = useSession()
  const toast = useToast()
  const [kind, setKind] = useState(errors ? 'ERROR' : '')
  const [status, setStatus] = useState('OPEN')
  const [resolving, setResolving] = useState<OfflineIssue | null>(null)
  const page = usePage<OfflineIssue>(
    async (cursor) => {
      const r = await api.get<Page<OfflineIssue>>('/api/v1/sync/offline-issues', { kind, status, cursor })
      // Trang "cần xem" không lẫn hóa đơn lỗi.
      return errors || kind ? r : { ...r, items: r.items.filter((x) => x.kind !== 'ERROR') }
    },
    [kind, status, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader title={errors ? 'Hóa đơn offline lỗi' : 'Hóa đơn offline cần xem'} />
      <ErrorBanner error={page.error} />
      <DataTable
        id={errors ? 'offline-errors' : 'offline-review'}
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        exportName={errors ? 'hoa-don-offline-loi' : 'hoa-don-offline-can-xem'}
        toolbar={
          <>
            {!errors && (
              <select
                className="k-select"
                aria-label="Loại"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">Mọi loại</option>
                <option value="REVIEW">Cần xem</option>
                <option value="CLOCK_SUSPECT">Nghi sai giờ máy</option>
                <option value="CUSTOMER_MERGED">Gộp khách tạm</option>
              </select>
            )}
            <select
              className="k-select"
              aria-label="Trạng thái"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="OPEN">Chưa xử lý</option>
              <option value="RESOLVED">Đã xử lý</option>
              <option value="">Tất cả</option>
            </select>
          </>
        }
        columns={[
          { key: 'code', title: 'Hóa đơn', width: 170 },
          ...(errors
            ? []
            : [{ key: 'kind', title: 'Loại', width: 130, render: (x: OfflineIssue) => KIND[x.kind] }]),
          { key: 'reasons', title: 'Lý do', render: (x) => x.reasons.join(' · ') },
          { key: 'cashierName', title: 'Người bán', width: 140 },
          // CR-040: quản lý theo tài khoản — mã máy chỉ để tra cứu kỹ thuật (ẩn mặc định).
          { key: 'deviceCode', title: 'Mã máy', width: 70, hidden: true },
          {
            key: 'soldAt',
            title: 'Giờ trên máy',
            width: 140,
            render: (x) => (x.soldAt ? formatDateTime(x.soldAt) : ''),
          },
          ...(errors
            ? []
            : [
                {
                  key: 'txnTime',
                  title: 'Giờ ghi sổ',
                  width: 140,
                  render: (x: OfflineIssue) => (x.txnTime ? formatDateTime(x.txnTime) : ''),
                },
              ]),
          {
            key: 'payable',
            title: 'Khách trả',
            align: 'right',
            width: 110,
            render: (x) => formatMoney(x.payable),
          },
          {
            key: 'note',
            title: 'Xử lý',
            render: (x) =>
              x.status === 'RESOLVED' ? (
                `${x.note ?? ''}${x.resolvedByName ? ` (${x.resolvedByName})` : ''}`
              ) : (
                <Button size="sm" onClick={() => setResolving(x)}>
                  Đã xem / xử lý
                </Button>
              ),
          },
        ]}
      />
      <p className="k-muted">
        {errors
          ? 'Hóa đơn máy bán gửi lên nhưng dữ liệu hỏng — máy chủ không ghi sổ. Kiểm tra với thu ngân, lập lại hóa đơn nếu cần.'
          : 'Hóa đơn offline đã ghi sổ đúng số tiền khách trả trên máy; danh sách này để quản lý xem lại (giá đổi, sửa giá, giờ máy…). Giờ sai → đổi thời gian hóa đơn ở trang Hóa đơn.'}
      </p>
      <ResolveDialog
        open={!!resolving}
        title={`Xử lý ${resolving?.code ?? ''}`}
        onClose={() => setResolving(null)}
        onSave={async (note) => {
          const x = resolving!
          setResolving(null)
          try {
            await api.post(`/api/v1/sync/offline-issues/${x.id}/resolve`, { note })
            toast.success('Đã đánh dấu xử lý')
            await page.reload()
          } catch (e) {
            toast.error(e)
          }
        }}
      />
    </div>
  )
}
