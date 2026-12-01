/**
 * Hóa đơn offline trên máy (S19): chờ gửi / đã gửi / lỗi. Hóa đơn chưa đồng bộ chỉ xem và in lại
 * (trả hàng, hủy, sửa cần hóa đơn đã lên máy chủ — OFFLINE_DOC_NOT_SYNCED).
 */
import { useEffect, useState } from 'react'
import { Button, Modal, formatDateTime, formatMoney } from '@kiot/ui'
import { type QueuedInvoice, db } from './db'

const STATUS: Record<QueuedInvoice['status'], string> = {
  PENDING: 'Chờ gửi',
  SENDING: 'Đang gửi',
  SENT: 'Đã gửi',
  ERROR: 'Lỗi — đã báo quản lý',
}

export function OfflineQueueDialog({
  open,
  onClose,
  onPrint,
}: {
  open: boolean
  onClose: () => void
  onPrint: (id: string) => void
}) {
  const [rows, setRows] = useState<QueuedInvoice[]>([])
  useEffect(() => {
    if (open) void db.queue.orderBy('deviceSeq').reverse().limit(200).toArray().then(setRows)
  }, [open])
  const total = (q: QueuedInvoice) =>
    ((q.print as { totals?: { total?: string } } | undefined)?.totals?.total ?? '0') as string
  return (
    <Modal open={open} title="Hóa đơn offline trên máy" onClose={onClose}>
      <p className="k-muted p-small">
        Hóa đơn chưa gửi chỉ xem và in lại. Trả hàng / hủy / sửa làm được sau khi hóa đơn đã lên máy chủ.
      </p>
      <table className="k-table" aria-label="Hóa đơn offline">
        <thead>
          <tr>
            <th>Mã</th>
            <th>Giờ bán</th>
            <th style={{ textAlign: 'right' }}>Tổng</th>
            <th>Trạng thái</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((q) => (
            <tr key={q.id}>
              <td>{q.code}</td>
              <td>{formatDateTime(q.createdAt)}</td>
              <td style={{ textAlign: 'right' }}>{formatMoney(total(q))}</td>
              <td>
                {STATUS[q.status]}
                {q.status === 'ERROR' && q.lastError ? (
                  <div className="k-muted p-small">{q.lastError}</div>
                ) : null}
                {q.status === 'SENT' && q.warnings?.length ? (
                  <div className="k-muted p-small">{q.warnings.join(' · ')}</div>
                ) : null}
              </td>
              <td>
                <Button size="sm" onClick={() => onPrint(q.id)}>
                  In lại
                </Button>
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={5} className="k-muted">
                Chưa có hóa đơn offline.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
