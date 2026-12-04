/**
 * Phiếu bàn giao ca (S16): danh sách ca của chi nhánh (thu ngân chỉ thấy ca của mình), chi tiết thu / chi theo phương
 * thức, tiền mặt dự kiến – thực tế – chênh lệch, chứng từ bị hủy sau khi đóng ca; in lại phiếu; quản lý xác nhận chênh lệch.
 * Mở / kết ca làm trên máy bán hàng.
 */
import { useEffect, useState } from 'react'
import type { Page } from '@kiot/api-client'
import { businessDate, toD } from '@kiot/domain-core'
import {
  Badge,
  Button,
  DataTable,
  DateRangePicker,
  type DateRange,
  ErrorBanner,
  Modal,
  PageHeader,
  SelectField,
  formatDateTime,
  formatMoney,
  shiftPrintData,
  useToast,
} from '@kiot/ui'
import { api } from '../../lib/api'
import { PrintButton } from '../../lib/print'
import { dt, InfoGrid } from '../../lib/InfoGrid'
import { useSession } from '../../lib/session'
import { UserSelect, useBranchUsers } from '../../lib/use-branch-users'
import { usePage } from '../../lib/use-page'
import { METHOD, SHIFT_KIND, type ShiftDetail, type ShiftListItem } from './types'

const diffBadge = (diff: string | null) => {
  if (diff === null) return null
  const d = toD(diff)
  if (d.isZero()) return <Badge tone="success">Khớp</Badge>
  return <Badge tone={d.lt(0) ? 'danger' : 'warning'}>{d.lt(0) ? 'Thiếu' : 'Thừa'}</Badge>
}

function ShiftDetailModal({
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
  const [d, setD] = useState<ShiftDetail | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const load = () => api.get<ShiftDetail>(`/api/v1/sales/shifts/${id}/summary`).then(setD).catch(setErr)
  useEffect(() => {
    setD(null)
    void load()
  }, [id])
  const overThreshold = d?.difference != null && toD(d.difference).abs().gt(d.diffThreshold)
  return (
    <Modal open wide title={d ? `Phiếu bàn giao ca ${d.code}` : 'Phiếu bàn giao ca'} onClose={onClose}>
      <ErrorBanner error={err} />
      {d && (
        <>
          <InfoGrid
            items={[
              { label: 'Nhân viên', value: d.userName },
              {
                label: 'Trạng thái',
                value: d.status === 'OPEN' ? <Badge tone="info">Đang mở</Badge> : <Badge>Đã kết ca</Badge>,
              },
              { label: 'Mở ca', value: formatDateTime(d.openedAt) },
              { label: 'Kết ca', value: dt(d.closedAt) },
              { label: 'Chi nhánh', value: d.branchName },
              {
                label: 'Xác nhận',
                value: d.confirmedByName ? (
                  <Badge tone="success">Đã xác nhận: {d.confirmedByName}</Badge>
                ) : null,
              },
              { label: 'Ghi chú', value: d.note, wide: true },
            ]}
          />
          <div className="k-grid2">
            <table className="k-table k-table--plain">
              <tbody>
                <tr>
                  <td>Tiền mặt đầu ca</td>
                  <td className="k-num">{formatMoney(d.openingCash)}</td>
                </tr>
                <tr>
                  <td>+ Thu tiền mặt trong ca</td>
                  <td className="k-num">{formatMoney(d.cashIn)}</td>
                </tr>
                <tr>
                  <td>− Chi tiền mặt trong ca</td>
                  <td className="k-num">{formatMoney(d.cashOut)}</td>
                </tr>
                <tr style={{ fontWeight: 700 }}>
                  <td>Tiền mặt dự kiến cuối ca</td>
                  <td className="k-num">{formatMoney(d.expectedCash)}</td>
                </tr>
                <tr>
                  <td>Tiền mặt thực tế (đếm)</td>
                  <td className="k-num">{d.actualCash === null ? '—' : formatMoney(d.actualCash)}</td>
                </tr>
                <tr style={{ fontWeight: 700 }}>
                  <td>Chênh lệch {diffBadge(d.difference)}</td>
                  <td className="k-num">{d.difference === null ? '—' : formatMoney(d.difference)}</td>
                </tr>
                {d.differenceReason && (
                  <tr>
                    <td>Lý do chênh lệch</td>
                    <td>{d.differenceReason}</td>
                  </tr>
                )}
              </tbody>
            </table>
            <table className="k-table k-table--plain">
              <tbody>
                <tr>
                  <td>Số hóa đơn</td>
                  <td className="k-num">{d.invoiceCount}</td>
                </tr>
                <tr>
                  <td>Tổng tiền hóa đơn</td>
                  <td className="k-num">{formatMoney(d.invoiceTotal)}</td>
                </tr>
                <tr>
                  <td>Khách nợ</td>
                  <td className="k-num">{formatMoney(d.invoiceDebt)}</td>
                </tr>
                <tr>
                  <td>Số phiếu trả hàng</td>
                  <td className="k-num">{d.returnCount}</td>
                </tr>
                <tr>
                  <td>Tiền hàng trả</td>
                  <td className="k-num">{formatMoney(d.returnTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <h4>Thu / chi theo phương thức</h4>
          <table className="k-table">
            <thead>
              <tr>
                <th>Loại</th>
                <th>Phương thức</th>
                <th className="k-num">Số tiền</th>
              </tr>
            </thead>
            <tbody>
              {d.totals.map((t) => (
                <tr key={`${t.kind}-${t.method}`}>
                  <td>{SHIFT_KIND[t.kind] ?? t.kind}</td>
                  <td>{METHOD[t.method] ?? t.method}</td>
                  <td className="k-num">{formatMoney(t.amount)}</td>
                </tr>
              ))}
              {!d.totals.length && (
                <tr>
                  <td colSpan={3} className="k-muted">
                    Chưa có thu / chi trong ca
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {d.cashCounts.length > 0 && (
            <p className="k-muted">
              Kiểm đếm:{' '}
              {d.cashCounts.map((c) => `${formatMoney(String(c.denomination))} × ${c.count}`).join(' · ')}
            </p>
          )}
          {d.note && <p>Ghi chú: {d.note}</p>}
          {d.cancelledAfterClose.length > 0 && (
            <p style={{ color: 'var(--k-danger, #c62828)' }}>
              Có chứng từ bị hủy sau khi đóng ca: {d.cancelledAfterClose.map((x) => x.code).join(', ')}. Số
              liệu ca này giữ nguyên; phần hủy tính vào ca / ngày hủy.
            </p>
          )}
          {d.arrivedAfterClose.length > 0 && (
            <p className="k-muted">
              Hóa đơn offline về sau khi đóng ca (không cộng vào số đã chốt):{' '}
              {d.arrivedAfterClose.map((x) => x.code).join(', ')}
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <PrintButton docType="KC" data={(shop) => shiftPrintData(shop, d)} />
            {d.status === 'CLOSED' &&
              !d.confirmedBy &&
              s.can('sales.shift.view_others') &&
              d.userId !== s.me?.user.id && (
                <Button
                  variant="primary"
                  onClick={async () => {
                    try {
                      await api.post(`/api/v1/sales/shifts/${d.id}/confirm`)
                      toast.success('Đã xác nhận phiếu bàn giao ca')
                      await load()
                      onChanged()
                    } catch (e) {
                      setErr(e)
                    }
                  }}
                >
                  {overThreshold ? 'Xác nhận chênh lệch' : 'Xác nhận'}
                </Button>
              )}
          </div>
        </>
      )}
    </Modal>
  )
}

export function ShiftsPage() {
  const s = useSession()
  const today = businessDate(new Date())
  const [range, setRange] = useState<DateRange>({ from: today.slice(0, 8) + '01', to: today })
  const [status, setStatus] = useState('')
  // Lọc theo nhân viên (chỉ hiện khi có quyền xem ca của người khác — máy chủ tự giới hạn ca của mình).
  const [userId, setUserId] = useState('')
  const users = useBranchUsers()
  const [open, setOpen] = useState<string | null>(null)
  const page = usePage<ShiftListItem>(
    (cursor) =>
      api.get<Page<ShiftListItem>>('/api/v1/sales/shifts', {
        from: range.from,
        to: range.to,
        status: status || undefined,
        userId: userId || undefined,
        cursor,
      }),
    [range.from, range.to, status, userId, s.branchId],
  )
  return (
    <div className="k-page">
      <PageHeader title="Phiếu bàn giao ca" />
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginBottom: 12 }}>
        <DateRangePicker value={range} onChange={setRange} />
        <SelectField
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Tất cả' },
            { value: 'OPEN', label: 'Đang mở' },
            { value: 'CLOSED', label: 'Đã kết ca' },
          ]}
        />
        {s.can('sales.shift.view_others') && users.length > 1 && (
          <UserSelect label="Nhân viên" users={users} value={userId} onChange={setUserId} />
        )}
      </div>
      <ErrorBanner error={page.error} />
      <DataTable
        id="shifts"
        rows={page.rows}
        rowKey={(x) => x.id}
        loading={page.loading}
        hasMore={page.hasMore}
        onLoadMore={page.loadMore}
        onRowClick={(x) => setOpen(x.id)}
        exportName="ban-giao-ca"
        columns={[
          { key: 'code', title: 'Mã phiếu', width: 120 },
          { key: 'userName', title: 'Nhân viên' },
          {
            key: 'openedAt',
            title: 'Mở ca',
            width: 150,
            render: (x) => formatDateTime(x.openedAt),
            exportValue: (x) => x.openedAt,
          },
          {
            key: 'closedAt',
            title: 'Kết ca',
            width: 150,
            render: (x) => (x.closedAt ? formatDateTime(x.closedAt) : <Badge tone="info">Đang mở</Badge>),
            exportValue: (x) => x.closedAt ?? '',
          },
          {
            key: 'openingCash',
            title: 'Đầu ca',
            align: 'right',
            render: (x) => formatMoney(x.openingCash),
            exportValue: (x) => x.openingCash,
          },
          {
            key: 'expectedCash',
            title: 'Dự kiến',
            align: 'right',
            render: (x) => formatMoney(x.expectedCash ?? ''),
            exportValue: (x) => x.expectedCash ?? '',
          },
          {
            key: 'actualCash',
            title: 'Thực tế',
            align: 'right',
            render: (x) => formatMoney(x.actualCash ?? ''),
            exportValue: (x) => x.actualCash ?? '',
          },
          {
            key: 'difference',
            title: 'Chênh lệch',
            align: 'right',
            render: (x) => (
              <>
                {formatMoney(x.difference ?? '')} {diffBadge(x.difference)}
              </>
            ),
            exportValue: (x) => x.difference ?? '',
          },
          {
            key: 'confirmed',
            title: 'Xác nhận',
            width: 90,
            render: (x) => (x.confirmed ? '✓' : ''),
            exportValue: (x) => (x.confirmed ? 'x' : ''),
          },
        ]}
      />
      {open && <ShiftDetailModal id={open} onClose={() => setOpen(null)} onChanged={page.reload} />}
    </div>
  )
}
